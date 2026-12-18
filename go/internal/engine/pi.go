package engine

// =============================================================================
// [FLOW] PI POR RPC
// El motor es `pi --mode rpc`, arrancado por el lanzador de n_ein con su
// paquete: un proceso que recibe órdenes por su entrada y cuenta la sesión por
// su salida, una línea de JSON cada vez. Solo se usa el protocolo público de
// Pi. Su salida se lee siempre, aunque la interfaz vaya despacio, porque Pi se
// detiene si nadie la recoge.
// =============================================================================

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"n_ein/internal/tail"
	"n_ein/internal/termtext"
)

// Pi es el Engine real: un proceso hijo y sus tuberías.
type Pi struct {
	cmd    *exec.Cmd
	in     io.WriteCloser
	out    io.ReadCloser
	stderr *tail.Buffer
	tap    func(direction byte, line []byte)
	events chan Event
	exited chan struct{}
	// Plazos del cierre: cortesía tras cerrar la entrada y tras pedir el final con una señal.
	grace, patience time.Duration
	skipped         atomic.Int64

	writing sync.Mutex

	mu        sync.Mutex
	wake      *sync.Cond
	queue     []Event
	drained   bool
	next      int
	waiting   map[string]chan response
	questions map[string]bool
	aborting  bool
	closing   bool
	gone      bool
}

// StartPi lanza el motor; cmd no debe tener Stdin ni Stdout propios. El proceso arranca en su
// propio grupo, para poder cerrar también lo que deje en marcha.
func StartPi(cmd *exec.Cmd) (*Pi, error) {
	return start(cmd, nil)
}

// start admite un testigo que ve cada línea que cruza ('>' hacia Pi, '<' desde Pi): con él se
// graba la transcripción de los tests.
func start(cmd *exec.Cmd, tap func(direction byte, line []byte)) (*Pi, error) {
	in, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	p := &Pi{
		cmd: cmd, in: in, out: out, stderr: &tail.Buffer{Limit: 4096}, tap: tap,
		events: make(chan Event), exited: make(chan struct{}),
		grace: 10 * time.Second, patience: 5 * time.Second,
		waiting: map[string]chan response{}, questions: map[string]bool{},
	}
	p.wake = sync.NewCond(&p.mu)
	cmd.Stderr = p.stderr
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	// BLINDAJE -> Un nieto que herede la salida de errores no puede retener Wait para siempre.
	cmd.WaitDelay = 2 * time.Second
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	go p.read(bufio.NewReader(out))
	go p.deliver()
	return p, nil
}

func (p *Pi) Events() <-chan Event { return p.events }

// Skipped cuenta los registros de Pi que el motor no entendió: más que cero tras subir Pi
// pide revisar el protocolo.
func (p *Pi) Skipped() int { return int(p.skipped.Load()) }

func (p *Pi) Prompt(text string) (Disposition, error) {
	return p.prompt(map[string]any{"message": text})
}

func (p *Pi) Steer(text string) (Disposition, error) {
	// Es `prompt` y no `steer` para que un comando de extensión siga funcionando a mitad de turno.
	return p.prompt(map[string]any{"message": text, "streamingBehavior": "steer"})
}

func (p *Pi) prompt(fields map[string]any) (Disposition, error) {
	var data struct {
		Disposition Disposition `json:"disposition"`
	}
	if err := p.call("prompt", fields, &data); err != nil {
		return "", err
	}
	return data.Disposition, nil
}

func (p *Pi) Unqueue() ([]string, error) {
	var data struct {
		Steering []string `json:"steering"`
		FollowUp []string `json:"followUp"`
	}
	if err := p.call("clear_queue", nil, &data); err != nil {
		return nil, err
	}
	return cleanList(append(data.Steering, data.FollowUp...)), nil
}

func (p *Pi) Commands() ([]Command, error) {
	var data struct {
		Commands []struct {
			Name        string `json:"name"`
			Description string `json:"description"`
			Source      string `json:"source"`
		} `json:"commands"`
	}
	if err := p.call("get_commands", nil, &data); err != nil {
		return nil, err
	}
	list := make([]Command, 0, len(data.Commands))
	for _, c := range data.Commands {
		list = append(list, Command{Name: termtext.Clean(c.Name), Description: termtext.Clean(c.Description), Source: c.Source})
	}
	return list, nil
}

func (p *Pi) NewSession() (bool, error) {
	var data struct {
		Cancelled bool `json:"cancelled"`
	}
	if err := p.call("new_session", nil, &data); err != nil {
		return false, err
	}
	return !data.Cancelled, nil
}

func (p *Pi) SwitchSession(path string) (bool, error) {
	var data struct {
		Cancelled bool `json:"cancelled"`
	}
	if err := p.call("switch_session", map[string]any{"sessionPath": path}, &data); err != nil {
		return false, err
	}
	return !data.Cancelled, nil
}

func (p *Pi) Compact() error {
	return p.call("compact", nil, nil)
}

func (p *Pi) History() ([]Event, error) {
	var data struct {
		Messages []message `json:"messages"`
	}
	if err := p.call("get_messages", nil, &data); err != nil {
		return nil, err
	}
	var events []Event
	for _, m := range data.Messages {
		// Un mensaje que no se entiende no impide enseñar el resto.
		if told, err := m.events(true); err == nil {
			events = append(events, told...)
		}
	}
	return events, nil
}

func (p *Pi) Models() ([]ModelInfo, error) {
	var data struct {
		Models []struct {
			Provider  string                     `json:"provider"`
			ID        string                     `json:"id"`
			Name      string                     `json:"name"`
			Context   int                        `json:"contextWindow"`
			Reasoning bool                       `json:"reasoning"`
			Levels    map[string]json.RawMessage `json:"thinkingLevelMap"`
		} `json:"models"`
	}
	if err := p.call("get_available_models", nil, &data); err != nil {
		return nil, err
	}
	list := make([]ModelInfo, 0, len(data.Models))
	for _, m := range data.Models {
		list = append(list, ModelInfo{
			Provider: termtext.Clean(m.Provider), ID: termtext.Clean(m.ID), Name: termtext.Clean(m.Name),
			Context: m.Context, Levels: thinkingLevels(m.Reasoning, m.Levels),
		})
	}
	return list, nil
}

// thinkingLevels son los niveles que Pi acepta para un modelo, con su misma regla
// (getSupportedThinkingLevels): un nivel anulado en la tabla del modelo no existe, y xhigh y max
// solo existen si la tabla los declara.
func thinkingLevels(reasoning bool, table map[string]json.RawMessage) []string {
	if !reasoning {
		return []string{"off"}
	}
	var levels []string
	for _, level := range []string{"off", "minimal", "low", "medium", "high", "xhigh", "max"} {
		mapped, declared := table[level]
		if declared && string(mapped) == "null" {
			continue
		}
		if (level == "xhigh" || level == "max") && !declared {
			continue
		}
		levels = append(levels, level)
	}
	return levels
}

func (p *Pi) SetModel(model ModelInfo) error {
	return p.call("set_model", map[string]any{"provider": model.Provider, "modelId": model.ID}, nil)
}

func (p *Pi) ThinkingLevels() ([]string, error) {
	var data struct {
		Levels []string `json:"levels"`
	}
	if err := p.call("get_available_thinking_levels", nil, &data); err != nil {
		return nil, err
	}
	return cleanList(data.Levels), nil
}

func (p *Pi) SetThinking(level string) error {
	return p.call("set_thinking_level", map[string]any{"level": level}, nil)
}

func (p *Pi) Stats() (Stats, error) {
	var state struct {
		Model *struct {
			Provider string `json:"provider"`
			ID       string `json:"id"`
		} `json:"model"`
		Thinking string `json:"thinkingLevel"`
		Session  string `json:"sessionId"`
	}
	if err := p.call("get_state", nil, &state); err != nil {
		return Stats{}, err
	}
	var usage struct {
		Context *struct {
			Tokens  *int     `json:"tokens"`
			Window  int      `json:"contextWindow"`
			Percent *float64 `json:"percent"`
		} `json:"contextUsage"`
		Tokens struct {
			Output int `json:"output"`
		} `json:"tokens"`
	}
	if err := p.call("get_session_stats", nil, &usage); err != nil {
		return Stats{}, err
	}
	stats := Stats{Session: termtext.Clean(state.Session), Thinking: termtext.Clean(state.Thinking), ContextPercent: -1, Output: usage.Tokens.Output}
	if state.Model != nil {
		stats.Model = termtext.Clean(state.Model.Provider + "/" + state.Model.ID)
	}
	if context := usage.Context; context != nil {
		stats.ContextWindow = context.Window
		if context.Tokens != nil {
			stats.ContextTokens = *context.Tokens
		}
		if context.Percent != nil {
			stats.ContextPercent = *context.Percent
		}
	}
	return stats, nil
}

func (p *Pi) Abort() error {
	p.mu.Lock()
	p.aborting = true
	open := make([]string, 0, len(p.questions))
	for id := range p.questions {
		open = append(open, id)
	}
	clear(p.questions)
	p.mu.Unlock()
	defer p.settle()
	// BLINDAJE -> Pi no responde a abort mientras una extensión espere su pregunta.
	for _, id := range open {
		if err := p.send(reply(id, Cancel())); err != nil {
			return err
		}
	}
	return p.call("abort", nil, nil)
}

// settle cierra la ventana en la que las preguntas nuevas se rechazan solas: al responder Pi a
// abort o al asentarse el turno, lo que llegue antes.
func (p *Pi) settle() {
	p.mu.Lock()
	p.aborting = false
	p.mu.Unlock()
}

func (p *Pi) Answer(question string, answer Answer) error {
	p.mu.Lock()
	open := p.questions[question]
	delete(p.questions, question)
	p.mu.Unlock()
	if !open {
		return errors.New("esa pregunta ya no está abierta")
	}
	return p.send(reply(question, answer))
}

// Close pide a Pi un cierre ordenado cerrando su entrada, que es lo que le deja detener sus
// propios procesos; solo si no termina a tiempo se le envía la señal, y al final se mata el grupo.
func (p *Pi) Close() error {
	p.mu.Lock()
	already := p.closing
	p.closing = true
	p.mu.Unlock()
	if already {
		<-p.exited
		return nil
	}
	p.writing.Lock()
	_ = p.in.Close()
	p.writing.Unlock()
	group := -p.cmd.Process.Pid
	for _, step := range []struct {
		wait  time.Duration
		force func()
	}{
		{p.grace, func() { _ = syscall.Kill(group, syscall.SIGTERM) }},
		{p.patience, func() { _ = syscall.Kill(group, syscall.SIGKILL) }},
		// BLINDAJE -> Si algo ajeno al grupo retiene la salida, la lectura no acabaría nunca.
		{p.patience, func() { _ = p.out.Close() }},
	} {
		select {
		case <-p.exited:
			return nil
		case <-time.After(step.wait):
			step.force()
		}
	}
	<-p.exited
	return nil
}

func reply(question string, answer Answer) map[string]any {
	record := map[string]any{"type": "extension_ui_response", "id": question}
	switch answer.kind {
	case confirmed, declined:
		record["confirmed"] = answer.kind == confirmed
	case valued:
		record["value"] = answer.value
	default:
		record["cancelled"] = true
	}
	return record
}

func (p *Pi) send(record map[string]any) error {
	line, err := json.Marshal(record)
	if err != nil {
		return err
	}
	line = append(line, '\n')
	p.writing.Lock()
	defer p.writing.Unlock()
	if p.tap != nil {
		p.tap('>', line)
	}
	if _, err := p.in.Write(line); err != nil {
		return ErrClosed
	}
	return nil
}

// call envía una orden y espera su respuesta; Pi las responde por id, no por orden.
func (p *Pi) call(command string, fields map[string]any, data any) error {
	answer := make(chan response, 1)
	p.mu.Lock()
	if p.gone || p.closing {
		p.mu.Unlock()
		return ErrClosed
	}
	p.next++
	id := strconv.Itoa(p.next)
	p.waiting[id] = answer
	p.mu.Unlock()
	record := map[string]any{"id": id, "type": command}
	for key, value := range fields {
		record[key] = value
	}
	if err := p.send(record); err != nil {
		p.mu.Lock()
		delete(p.waiting, id)
		p.mu.Unlock()
		return err
	}
	var got response
	select {
	case got = <-answer:
	case <-p.exited:
		// La respuesta pudo llegar justo antes de la salida.
		select {
		case got = <-answer:
		default:
			return ErrClosed
		}
	}
	if !got.Success {
		return errors.New(termtext.Clean(got.Error))
	}
	if data == nil || len(got.Data) == 0 {
		return nil
	}
	return json.Unmarshal(got.Data, data)
}

func (p *Pi) read(out *bufio.Reader) {
	for {
		line, err := out.ReadBytes('\n')
		if len(bytes.TrimSpace(line)) > 0 {
			if p.tap != nil {
				p.tap('<', line)
			}
			p.handle(line)
		}
		if err != nil {
			break
		}
	}
	failure := p.cmd.Wait()
	p.mu.Lock()
	p.gone = true
	var cause error
	if !p.closing {
		// Cómo terminó y lo último que dejó dicho: una señal no escribe nada, y un aviso
		// antiguo en la salida de errores no explica por sí solo la caída.
		detail := strings.TrimSpace(p.stderr.String())
		switch {
		case failure != nil && detail != "":
			detail = failure.Error() + " · " + detail
		case failure != nil:
			detail = failure.Error()
		case detail == "":
			detail = "terminó sin avisar"
		}
		cause = errors.New(termtext.Clean(detail))
	}
	p.queue = append(p.queue, Exited{Err: cause})
	p.drained = true
	p.wake.Signal()
	p.mu.Unlock()
	close(p.exited)
}

func (p *Pi) handle(line []byte) {
	record := decode(line)
	if record.skipped {
		p.skipped.Add(1)
	}
	if record.response != nil {
		p.mu.Lock()
		answer := p.waiting[record.response.ID]
		delete(p.waiting, record.response.ID)
		p.mu.Unlock()
		if answer != nil {
			answer <- *record.response
		}
		return
	}
	if record.cancel != "" {
		_ = p.send(reply(record.cancel, Cancel()))
	}
	for _, event := range record.events {
		if question, asks := event.(Question); asks {
			p.mu.Lock()
			aborting := p.aborting
			if !aborting {
				p.questions[question.ID] = true
			}
			p.mu.Unlock()
			if aborting {
				_ = p.send(reply(question.ID, Cancel()))
				continue
			}
		}
		if _, settled := event.(Settled); settled {
			p.settle()
		}
		p.mu.Lock()
		p.queue = append(p.queue, event)
		p.wake.Signal()
		p.mu.Unlock()
	}
}

// deliver pasa los eventos a quien los lea sin frenar nunca la lectura de Pi.
func (p *Pi) deliver() {
	for {
		p.mu.Lock()
		for len(p.queue) == 0 && !p.drained {
			p.wake.Wait()
		}
		batch := p.queue
		p.queue = nil
		p.mu.Unlock()
		if len(batch) == 0 {
			close(p.events)
			return
		}
		for _, event := range batch {
			p.events <- event
		}
	}
}
