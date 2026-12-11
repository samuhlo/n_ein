package reviewer

// =============================================================================
// [FLOW] CLIENTE STDIO
// La TUI arranca `n-ein-previewer serve --stdio` y le pide la vista y las
// decisiones por líneas de JSON, de una en una y en orden. Cerrar su entrada
// lo termina. Lo que devuelve ya viene limpio de secuencias de control.
// =============================================================================

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"strings"
	"sync"

	"n_ein/internal/termtext"
)

// Client es lo que la TUI necesita del revisor; los tests lo sustituyen por un doble.
type Client interface {
	Find(project, chain string) (Found, error)
	View(session, run string) (View, error)
	Version(session string) (string, error)
	Rate(finding, verdict, reason string) (View, error)
	Select(finding string, selected bool) (View, error)
	Progress(run string) (Progress, error)
	Close() error
}

// Process es el Client real: un proceso hijo con su tubería.
type Process struct {
	cmd    *exec.Cmd
	in     io.WriteCloser
	out    *bufio.Reader
	stderr *tailBuffer
	mu     sync.Mutex
	next   int
	broken error
}

// Start lanza el servidor; cmd no debe tener Stdin ni Stdout propios.
func Start(cmd *exec.Cmd) (*Process, error) {
	in, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	stderr := &tailBuffer{limit: 4096}
	cmd.Stderr = stderr
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	return &Process{cmd: cmd, in: in, out: bufio.NewReader(out), stderr: stderr}, nil
}

type response struct {
	ID     int             `json:"id"`
	OK     bool            `json:"ok"`
	Result json.RawMessage `json:"result"`
	Error  string          `json:"error"`
}

func (p *Process) call(op string, fields map[string]any, result any) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.broken != nil {
		return p.broken
	}
	p.next++
	request := map[string]any{"id": p.next, "op": op}
	for key, value := range fields {
		request[key] = value
	}
	line, err := json.Marshal(request)
	if err != nil {
		return err
	}
	if _, err := p.in.Write(append(line, '\n')); err != nil {
		return p.fail(err)
	}
	data, err := p.out.ReadBytes('\n')
	if err != nil {
		return p.fail(err)
	}
	var answer response
	if err := json.Unmarshal(data, &answer); err != nil {
		return p.fail(fmt.Errorf("respuesta ilegible del revisor: %w", err))
	}
	if answer.ID != p.next {
		return p.fail(fmt.Errorf("respuesta %d a la petición %d", answer.ID, p.next))
	}
	if !answer.OK {
		return errors.New(answer.Error)
	}
	if result == nil {
		return nil
	}
	return json.Unmarshal(answer.Result, result)
}

// fail deja el cliente roto: tras una caída no se espera una respuesta que no llegará.
func (p *Process) fail(cause error) error {
	// BLINDAJE -> Un servidor que responde basura puede seguir vivo leyendo: sin cortarlo, Wait no vuelve.
	_ = p.in.Close()
	if p.cmd.Process != nil {
		_ = p.cmd.Process.Kill()
	}
	_ = p.cmd.Wait()
	detail := strings.TrimSpace(p.stderr.String())
	if detail == "" {
		detail = cause.Error()
	}
	p.broken = fmt.Errorf("el revisor se cerró: %s", detail)
	return p.broken
}

func (p *Process) view(op string, fields map[string]any) (View, error) {
	var view View
	if err := p.call(op, fields, &view); err != nil {
		return View{}, err
	}
	if view.Schema != Schema {
		return View{}, fmt.Errorf("la vista usa el esquema %d y esta TUI entiende el %d: actualiza n_ein", view.Schema, Schema)
	}
	clean(&view)
	return view, nil
}

func (p *Process) Find(project, chain string) (Found, error) {
	fields := map[string]any{"project": project}
	if chain != "" {
		fields["chain"] = chain
	}
	var found Found
	err := p.call("find", fields, &found)
	found.Name = termtext.Clean(found.Name)
	return found, err
}

func (p *Process) View(session, run string) (View, error) {
	fields := map[string]any{"session": session}
	if run != "" {
		fields["run"] = run
	}
	return p.view("view", fields)
}

func (p *Process) Version(session string) (string, error) {
	var answer struct {
		Version string `json:"version"`
	}
	err := p.call("version", map[string]any{"session": session}, &answer)
	return answer.Version, err
}

func (p *Process) Rate(finding, verdict, reason string) (View, error) {
	return p.view("rate", map[string]any{"finding": finding, "verdict": verdict, "reason": reason})
}

func (p *Process) Select(finding string, selected bool) (View, error) {
	return p.view("select", map[string]any{"finding": finding, "selected": selected})
}

func (p *Process) Progress(run string) (Progress, error) {
	var progress Progress
	err := p.call("progress", map[string]any{"run": run}, &progress)
	if progress.Activity != nil {
		*progress.Activity = termtext.Clean(*progress.Activity)
	}
	return progress, err
}

// Close cierra la entrada y espera: el servidor termina al leer el final.
func (p *Process) Close() error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.broken != nil {
		return nil
	}
	p.broken = errors.New("el revisor ya está cerrado")
	_ = p.in.Close()
	return p.cmd.Wait()
}

// tailBuffer guarda solo el final de stderr: basta para explicar una caída.
type tailBuffer struct {
	mu    sync.Mutex
	data  bytes.Buffer
	limit int
}

func (b *tailBuffer) Write(chunk []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.data.Write(chunk)
	if extra := b.data.Len() - b.limit; extra > 0 {
		b.data.Next(extra)
	}
	return len(chunk), nil
}

func (b *tailBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.data.String()
}
