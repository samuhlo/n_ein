package tui

// =============================================================================
// [UI] DEMO
// Una sesión guionizada, sin Pi ni inferencia: el motor es este fichero. Sirve
// para ver en la terminal de verdad, por SSH y en Herdr, cómo se mueve la
// interfaz, y para comprobar al salir si la terminal deja pasar el portapapeles
// y las notificaciones. Cualquier encargo reproduce el mismo turno.
// =============================================================================

import (
	"fmt"
	"os"
	"strings"
	"sync"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"
	"github.com/charmbracelet/x/term"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
)

// demoCopied es lo que la demo deja en el portapapeles al salir, para comprobarlo pegando.
const demoCopied = "n_ein demo"

type demoEngine struct {
	events chan engine.Event
	// pause espera lo que dura un paso del guion; los tests la sustituyen.
	pause   func(time.Duration)
	answers chan engine.Answer

	mu     sync.Mutex
	turns  int
	stop   chan struct{}
	done   chan struct{}
	closed bool
}

func newDemo(pause func(time.Duration)) *demoEngine {
	return &demoEngine{events: make(chan engine.Event, 64), pause: pause, answers: make(chan engine.Answer, 1)}
}

func (d *demoEngine) Events() <-chan engine.Event { return d.events }

// wait deja pasar ese tiempo; devuelve falso si el turno se interrumpió entretanto.
func (d *demoEngine) wait(stop <-chan struct{}, pause time.Duration) bool {
	passed := make(chan struct{})
	go func() { d.pause(pause); close(passed) }()
	select {
	case <-passed:
	case <-stop:
		return false
	}
	select {
	case <-stop:
		return false
	default:
		return true
	}
}

// say cuenta un evento; devuelve falso si el turno se interrumpió antes de poder contarlo.
func (d *demoEngine) say(stop <-chan struct{}, event engine.Event) bool {
	select {
	case d.events <- event:
		return true
	case <-stop:
		return false
	}
}

// stream entrega text por trozos de pocas palabras, con alguna ráfaga, como llega de un proveedor.
func (d *demoEngine) stream(stop <-chan struct{}, block int, text string, thinking bool) bool {
	words := strings.SplitAfter(text, " ")
	for at := 0; at < len(words); {
		size := 3
		if at%11 == 6 {
			size = 14
		}
		chunk := strings.Join(words[at:min(at+size, len(words))], "")
		at += size
		var event engine.Event = engine.TextDelta{Block: block, Text: chunk}
		if thinking {
			event = engine.ThinkingDelta{Block: block, Text: chunk}
		}
		if !d.say(stop, event) || !d.wait(stop, 70*time.Millisecond) {
			return false
		}
	}
	return true
}

const (
	demoThinking = "Miro cómo se compone el aviso de versión y dónde se recorta."
	demoAnswer   = "## // 001 Qué cambia\n\nEl aviso ya no se corta en 80 columnas: `wrapParts` lo parte por sus separadores y la segunda línea " +
		"va con la misma sangría. El menú **no se mueve**, porque el alto de la cabecera se reserva antes de pintar.\n\n" +
		"- el corte cae siempre en ` · `, nunca a media palabra\n- con una sola parte no hay segunda línea\n\n" +
		"```go\nfunc notice(parts []string, width int) []string {\n\t// Parte por los separadores, sin cortar una palabra.\n\treturn wrapParts(parts, \" · \", width-4)\n}\n```\n\n" +
		"| ancho | líneas | menú |\n|---|---|---|\n| 120 | 1 | fila 9 |\n| 80 | 2 | fila 9 |\n\n" +
		"## // 002 Cómo comprobarlo\n\n`go test ./cmd/n-ein -run TestHome` pasa con el caso de 80 columnas."
	demoDiff = " 41 func notice(parts []string, width int) []string {\n-42 \treturn []string{center(strings.Join(parts, \" · \"), width)}\n+42 \treturn wrapParts(parts, \" · \", width-4)\n 43 }"
)

type demoTool struct {
	name    string
	args    map[string]any
	output  string
	details map[string]any
	takes   time.Duration
}

var demoTools = []demoTool{
	{name: "read", args: map[string]any{"path": "go/cmd/n-ein/ui.go", "offset": 30.0, "limit": 60.0}, output: strings.Repeat("línea\n", 60), takes: 500 * time.Millisecond},
	{name: "read", args: map[string]any{"path": "go/cmd/n-ein/ui_test.go"}, output: strings.Repeat("línea\n", 140), takes: 400 * time.Millisecond},
	{name: "grep", args: map[string]any{"pattern": "wrapParts"}, output: "go/cmd/n-ein/ui.go:88:func wrapParts(parts []string, sep string, width int) []string {\ngo/cmd/n-ein/update.go:41:\thead := wrapParts(parts, \" · \", total)", takes: 300 * time.Millisecond},
	{name: "edit", args: map[string]any{"path": "go/cmd/n-ein/ui.go"}, output: "Successfully replaced text in go/cmd/n-ein/ui.go.", details: map[string]any{"diff": demoDiff}, takes: 600 * time.Millisecond},
	{name: "bash", args: map[string]any{"command": "go test ./cmd/n-ein -run TestHome"}, output: "ok  \tn_ein/cmd/n-ein\t0.412s", takes: 2200 * time.Millisecond},
}

// play reproduce un turno entero y lo asienta; si se interrumpe, lo asienta como interrumpido.
func (d *demoEngine) play(prompt string, stop, done chan struct{}) {
	defer close(done)
	finished := d.turn(prompt, stop)
	// El cierre del turno se cuenta siempre: quien interrumpe espera a verlo.
	d.events <- engine.Settled{Aborted: !finished}
}

func (d *demoEngine) turn(prompt string, stop <-chan struct{}) bool {
	steps := []func() bool{
		func() bool { return d.say(stop, engine.UserMessage{Text: prompt}) },
		func() bool {
			return d.say(stop, engine.Route{Model: "demo/guion", Thinking: "medium", Class: "ordinario"})
		},
		func() bool { return d.wait(stop, 900*time.Millisecond) },
		func() bool { return d.stream(stop, 0, demoThinking, true) },
		func() bool {
			return d.say(stop, engine.MessageDone{Stop: "toolUse", Blocks: []engine.Block{{Index: 0, Thinking: true, Text: demoThinking}}})
		},
	}
	for index, tool := range demoTools {
		id := fmt.Sprint("demo-", index)
		steps = append(steps,
			func() bool { return d.say(stop, engine.ToolStarted{ID: id, Name: tool.name, Args: tool.args}) },
			func() bool { return d.wait(stop, tool.takes) },
			func() bool {
				return d.say(stop, engine.ToolFinished{ID: id, Name: tool.name, Output: tool.output, Details: tool.details, Ran: true})
			},
			func() bool { return d.wait(stop, 250*time.Millisecond) },
		)
	}
	options := []string{"sí, con el caso de 80 columnas — añade el test que lo reproduce", "no, solo el arreglo", "enséñame antes el diff"}
	steps = append(steps,
		func() bool {
			return d.say(stop, engine.Question{ID: "demo-ask", Method: engine.AskSelect, Title: "¿Dejo también el test?", Options: options})
		},
		func() bool {
			select {
			case <-d.answers:
				return true
			case <-stop:
				return false
			}
		},
		func() bool { return d.wait(stop, 600*time.Millisecond) },
		func() bool { return d.stream(stop, 0, demoAnswer, false) },
		func() bool {
			return d.say(stop, engine.MessageDone{Stop: "stop", Blocks: []engine.Block{{Index: 0, Text: demoAnswer}}})
		},
	)
	for _, step := range steps {
		if !step() {
			return false
		}
	}
	return true
}

func (d *demoEngine) Prompt(text string) (engine.Disposition, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.closed {
		return "", engine.ErrClosed
	}
	d.turns++
	d.stop, d.done = make(chan struct{}), make(chan struct{})
	go d.play(text, d.stop, d.done)
	return engine.Started, nil
}

// halt interrumpe el turno en marcha, si lo hay, y espera a que se asiente.
func (d *demoEngine) halt() {
	d.mu.Lock()
	stop, done := d.stop, d.done
	d.stop = nil
	d.mu.Unlock()
	if stop == nil {
		return
	}
	close(stop)
	<-done
}

func (d *demoEngine) Abort() error {
	d.halt()
	return nil
}

func (d *demoEngine) Answer(_ string, answer engine.Answer) error {
	select {
	case d.answers <- answer:
	default:
	}
	return nil
}

func (d *demoEngine) Close() error {
	d.mu.Lock()
	if d.closed {
		d.mu.Unlock()
		return nil
	}
	d.closed = true
	d.mu.Unlock()
	d.halt()
	d.events <- engine.Exited{}
	close(d.events)
	return nil
}

// Stats hace crecer el contexto con cada encargo, para ver el medidor avanzar y avisar.
func (d *demoEngine) Stats() (engine.Stats, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	percent := min(96, float64(8+17*d.turns))
	return engine.Stats{Session: "demo", Model: "nein/auto", Thinking: "medium", ContextPercent: percent, ContextTokens: int(percent * 2720), ContextWindow: 272000}, nil
}

// Lo demás no hace nada en la demo: no hay cola, ni sesiones, ni modelos que cambiar.
func (d *demoEngine) Steer(string) (engine.Disposition, error) { return engine.Queued, nil }
func (d *demoEngine) Unqueue() ([]string, error)               { return nil, nil }
func (d *demoEngine) Commands() ([]engine.Command, error)      { return nil, nil }
func (d *demoEngine) NewSession() (bool, error)                { return true, nil }
func (d *demoEngine) SwitchSession(string) (bool, error)       { return true, nil }
func (d *demoEngine) Compact() error                           { return nil }
func (d *demoEngine) History() ([]engine.Event, error)         { return nil, nil }
func (d *demoEngine) Models() ([]engine.ModelInfo, error)      { return nil, nil }
func (d *demoEngine) SetModel(engine.ModelInfo) error          { return nil }
func (d *demoEngine) ThinkingLevels() ([]string, error)        { return nil, nil }
func (d *demoEngine) SetThinking(string) error                 { return nil }

// Demo abre la sesión guionizada en la terminal actual hasta que el usuario sale. Al salir
// envía un texto al portapapeles (OSC 52) y una notificación (OSC 9) y dice cómo comprobar si
// la terminal los dejó pasar: es lo que usarán copiar y avisar.
func Demo(options Options) error {
	options.NoMouse = os.Getenv("N_EIN_TUI_MOUSE") == "0"
	painter := brand.Painter{Color: brand.Enabled()}
	if _, err := tea.NewProgram(New(newDemo(time.Sleep), options, painter)).Run(); err != nil {
		return err
	}
	if term.IsTerminal(os.Stdout.Fd()) {
		words := wordsFor(options.Lang)
		fmt.Fprint(os.Stdout, ansi.SetSystemClipboard(demoCopied), ansi.Notify(words.demoNotified))
		fmt.Fprintln(os.Stdout, words.demoProbe(demoCopied))
	}
	return nil
}
