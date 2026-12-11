package tui

import (
	"errors"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
)

// fakeEngine es el motor de los tests: apunta las órdenes y deja inyectar eventos.
type fakeEngine struct {
	events   chan engine.Event
	prompts  []string
	aborts   int
	answers  map[string]engine.Answer
	closed   int
	rejected error
}

func newFake() *fakeEngine {
	return &fakeEngine{events: make(chan engine.Event, 64), answers: map[string]engine.Answer{}}
}

func (f *fakeEngine) Events() <-chan engine.Event { return f.events }
func (f *fakeEngine) Prompt(text string) (engine.Disposition, error) {
	f.prompts = append(f.prompts, text)
	return engine.Started, f.rejected
}
func (f *fakeEngine) Abort() error { f.aborts++; return nil }
func (f *fakeEngine) Answer(question string, answer engine.Answer) error {
	f.answers[question] = answer
	return nil
}
func (f *fakeEngine) Close() error { f.closed++; return nil }

type harness struct {
	t      *testing.T
	model  Model
	engine *fakeEngine
	now    time.Time
	quit   bool
}

func open(t *testing.T, width, height int) *harness {
	t.Helper()
	fake := newFake()
	h := &harness{t: t, engine: fake, now: time.Date(2026, 12, 11, 9, 0, 0, 0, time.UTC)}
	h.model = New(fake, Options{Project: "/home/samu/proyecto", Channel: "preview", Lang: "es"}, brand.Painter{})
	h.model.now = func() time.Time { return h.now }
	h.model.tick = time.Millisecond
	h.send(tea.WindowSizeMsg{Width: width, Height: height})
	return h
}

// send entrega un mensaje y ejecuta las órdenes que deja. Los eventos y el reloj los dirige el
// test a mano: lo que devuelven sus esperas se descarta.
func (h *harness) send(message tea.Msg) {
	h.t.Helper()
	next, cmd := h.model.Update(message)
	h.model = next.(Model)
	h.run(cmd)
}

func (h *harness) run(cmd tea.Cmd) {
	h.t.Helper()
	if cmd == nil {
		return
	}
	// La espera del siguiente evento se desbloquea con uno de relleno.
	select {
	case h.engine.events <- engine.Status{Key: "relleno"}:
	default:
	}
	switch message := cmd().(type) {
	case nil, tickMsg, eventMsg, closedMsg:
	case tea.BatchMsg:
		for _, inner := range message {
			h.run(inner)
		}
	case tea.QuitMsg:
		h.quit = true
	default:
		h.send(message)
	}
}

func (h *harness) event(events ...engine.Event) {
	h.t.Helper()
	for _, event := range events {
		next, _ := h.model.Update(eventMsg{event})
		h.model = next.(Model)
	}
}

func (h *harness) typeText(text string) {
	h.t.Helper()
	for _, r := range text {
		h.send(tea.KeyPressMsg{Code: r, Text: string(r)})
	}
}

func (h *harness) key(code rune, mod tea.KeyMod) {
	h.t.Helper()
	h.send(tea.KeyPressMsg{Code: code, Mod: mod})
}

func (h *harness) screen() []string {
	return strings.Split(h.model.screen(), "\n")
}

func (h *harness) expectScreen(want string) {
	h.t.Helper()
	var got []string
	for _, line := range h.screen() {
		got = append(got, strings.TrimRight(line, " "))
	}
	joined := strings.TrimRight(strings.Join(got, "\n"), "\n")
	if want = strings.Trim(want, "\n"); joined != want {
		h.t.Fatalf("pantalla:\n%s\n\nesperada:\n%s", joined, want)
	}
}

func TestATurnOnScreen(t *testing.T) {
	h := open(t, 72, 24)
	h.typeText("corta el aviso en dos líneas")
	h.key(tea.KeyEnter, 0)
	if len(h.engine.prompts) != 1 || h.engine.prompts[0] != "corta el aviso en dos líneas" {
		t.Fatalf("encargos enviados: %q", h.engine.prompts)
	}
	h.event(
		engine.Status{Key: "nein-branch", Text: "rama feat/aviso"},
		engine.ThinkingDelta{Block: 0, Text: "Miro renderHome."},
		engine.TextDelta{Block: 1, Text: "El aviso se compone en renderHome como una sola fila "},
		engine.TextDelta{Block: 1, Text: "centrada y center lo recorta."},
		engine.MessageDone{Stop: "toolUse", Blocks: []engine.Block{
			{Index: 0, Thinking: true, Text: "Miro renderHome."},
			{Index: 1, Text: "El aviso se compone en renderHome como una sola fila centrada y center lo recorta."},
		}},
		engine.ToolStarted{ID: "a", Name: "read", Args: map[string]any{"path": "/home/samu/proyecto/go/cmd/n-ein/ui.go", "offset": 326.0, "limit": 95.0}},
		engine.ToolFinished{ID: "a", Name: "read", Output: strings.Repeat("línea\n", 95), Ran: true},
		engine.ToolStarted{ID: "b", Name: "bash", Args: map[string]any{"command": "go test ./cmd/n-ein/ -run TestHome"}},
	)
	h.now = h.now.Add(6 * time.Second)
	h.expectScreen(`
  n_ein   sesión                                 proyecto · feat/aviso

  ▏ corta el aviso en dos líneas

  Miro renderHome.

  El aviso se compone en renderHome como una sola fila centrada y
  center lo recorta.

  ✓ lee       go/cmd/n-ein/ui.go:326-420  · 95 líneas
  ▸ ejecuta   go test ./cmd/n-ein/ -run TestHome






   u   ejecutando…  6 s · esc interrumpe

  ────────────────────────────────────────────────────────────────────
  ▸ ein está trabajando

  esc interrumpe · ctrl+c salir
`)

	h.event(
		engine.ToolFinished{ID: "b", Name: "bash", Output: "Command exited with code 1\nFAIL", Failed: true, Ran: true},
		engine.TextDelta{Block: 0, Text: "Falla un test."},
		engine.MessageDone{Stop: "stop", Blocks: []engine.Block{{Index: 0, Text: "Falla un test."}}},
		engine.Settled{},
	)
	h.expectScreen(`
  n_ein   sesión                                 proyecto · feat/aviso

  ▏ corta el aviso en dos líneas

  Miro renderHome.

  El aviso se compone en renderHome como una sola fila centrada y
  center lo recorta.

  ✓ lee       go/cmd/n-ein/ui.go:326-420  · 95 líneas
  × ejecuta   go test ./cmd/n-ein/ -run TestHome  · salió con código 1

  Falla un test.






  ────────────────────────────────────────────────────────────────────
  ▸ █

  enter envía · ctrl+c salir
`)
}

// Un proveedor puede no emitir trozos: el texto llega solo con el mensaje terminado.
func TestMessageWithoutDeltasStillShows(t *testing.T) {
	h := open(t, 72, 24)
	h.typeText("hola")
	h.key(tea.KeyEnter, 0)
	h.event(engine.MessageDone{Stop: "stop", Blocks: []engine.Block{{Index: 0, Text: "Respuesta de una pieza."}}}, engine.Settled{})
	if !strings.Contains(h.model.screen(), "  Respuesta de una pieza.") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
}

func TestEscInterruptsOnlyWhileWorking(t *testing.T) {
	h := open(t, 72, 24)
	h.key(tea.KeyEscape, 0)
	if h.engine.aborts != 0 {
		t.Fatal("esc interrumpió sin turno en marcha")
	}
	h.typeText("bash: sleep 30")
	h.key(tea.KeyEnter, 0)
	h.key(tea.KeyEscape, 0)
	if h.engine.aborts != 1 {
		t.Fatalf("interrupciones: %d", h.engine.aborts)
	}
	if !strings.Contains(h.model.screen(), "interrumpiendo…") {
		t.Fatalf("no dice que interrumpe:\n%s", h.model.screen())
	}
	// Una segunda pulsación no repite la orden.
	h.key(tea.KeyEscape, 0)
	if h.engine.aborts != 1 {
		t.Fatalf("interrupciones tras repetir esc: %d", h.engine.aborts)
	}
	h.event(engine.MessageDone{Stop: "aborted", Error: "This operation was aborted"}, engine.Settled{Aborted: true})
	screen := h.model.screen()
	if !strings.Contains(screen, "interrumpido") || strings.Contains(screen, "interrumpiendo") || strings.Contains(screen, "This operation was aborted") {
		t.Fatalf("pantalla tras interrumpir:\n%s", screen)
	}
}

func TestEnterWhileWorkingSendsNothing(t *testing.T) {
	h := open(t, 72, 24)
	h.typeText("uno")
	h.key(tea.KeyEnter, 0)
	h.typeText("dos")
	h.key(tea.KeyEnter, 0)
	if len(h.engine.prompts) != 1 {
		t.Fatalf("encargos enviados: %q", h.engine.prompts)
	}
}

func TestRejectedPromptIsExplained(t *testing.T) {
	h := open(t, 72, 24)
	h.engine.rejected = errors.New("No model selected")
	h.typeText("hola")
	h.key(tea.KeyEnter, 0)
	screen := h.model.screen()
	if !strings.Contains(screen, "× Pi no aceptó el encargo: No model selected") || strings.Contains(screen, "esc interrumpe") {
		t.Fatalf("pantalla:\n%s", screen)
	}
}

func TestProviderErrorIsShown(t *testing.T) {
	h := open(t, 72, 24)
	h.typeText("hola")
	h.key(tea.KeyEnter, 0)
	h.event(engine.MessageDone{Stop: "error", Error: "529 overloaded"}, engine.Settled{})
	if !strings.Contains(h.model.screen(), "× 529 overloaded") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
}

// Hasta que existan los paneles, una pregunta se rechaza y se dice: nunca queda esperando.
func TestQuestionIsDeclinedAndSaid(t *testing.T) {
	h := open(t, 72, 24)
	h.typeText("bash: rm -rf victima")
	h.key(tea.KeyEnter, 0)
	h.send(eventMsg{engine.ToolStarted{ID: "t", Name: "bash", Args: map[string]any{"command": "rm -rf victima"}}})
	h.send(eventMsg{engine.Question{ID: "q1", Method: engine.AskConfirm, Title: "Comando destructivo"}})
	if answer, asked := h.engine.answers["q1"]; !asked || answer != engine.Cancel() {
		t.Fatalf("respuestas: %#v", h.engine.answers)
	}
	h.event(engine.ToolFinished{ID: "t", Name: "bash", Output: "The user declined this command", Failed: true})
	screen := h.model.screen()
	if !strings.Contains(screen, "× ejecuta   rm -rf victima  · no ejecutado") || !strings.Contains(screen, "? Comando destructivo · rechazada") {
		t.Fatalf("pantalla:\n%s", screen)
	}
}

func TestQuitClosesTheEngineAndWaitsForIt(t *testing.T) {
	h := open(t, 72, 24)
	h.key('c', tea.ModCtrl)
	if h.engine.closed != 1 {
		t.Fatalf("cierres: %d", h.engine.closed)
	}
	if h.quit {
		t.Fatal("salió antes de que el motor terminase")
	}
	if !strings.Contains(h.model.screen(), "cerrando la sesión…") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.send(eventMsg{engine.Exited{}})
	h.send(closedMsg{})
	if !h.quit {
		t.Fatal("no salió al terminar el motor")
	}
}

func TestCrashShowsTheCauseAndWaitsForAKey(t *testing.T) {
	h := open(t, 72, 24)
	h.send(eventMsg{engine.Exited{Err: errors.New("[ERR] :: PI_MISSING :: binary: /x/pi")}})
	h.send(closedMsg{})
	if h.quit {
		t.Fatal("salió sin enseñar la causa")
	}
	screen := h.model.screen()
	if !strings.Contains(screen, "Pi se cerró") || !strings.Contains(screen, "[ERR] :: PI_MISSING :: binary: /x/pi") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	h.typeText("x")
	if !h.quit {
		t.Fatal("una tecla debía salir")
	}
}

func TestNothingOverflowsANarrowTerminal(t *testing.T) {
	for _, width := range []int{40, 60, 80, 200} {
		h := open(t, width, 20)
		h.typeText("un encargo bastante largo que no cabe en una sola línea de un terminal estrecho")
		h.key(tea.KeyEnter, 0)
		h.event(
			engine.TextDelta{Text: "Una respuesta con una palabra larguísima: " + strings.Repeat("x", 120)},
			engine.ToolStarted{ID: "a", Name: "bash", Args: map[string]any{"command": strings.Repeat("go test ./... ", 20)}},
			engine.ToolFinished{ID: "a", Name: "bash", Output: "ok\n", Ran: true},
			engine.Notice{Level: "warning", Text: strings.Repeat("aviso ", 40)},
		)
		lines := h.screen()
		if len(lines) != 20 {
			t.Fatalf("ancho %d: %d líneas en una pantalla de 20", width, len(lines))
		}
		for _, line := range lines {
			if got := ansi.StringWidth(line); got > width {
				t.Fatalf("ancho %d: línea de %d: %q", width, got, line)
			}
		}
	}
}

func TestEnglishWords(t *testing.T) {
	fake := newFake()
	model := New(fake, Options{Project: "/p/app", Lang: "en"}, brand.Painter{})
	next, _ := model.Update(tea.WindowSizeMsg{Width: 72, Height: 24})
	next, _ = next.(Model).Update(eventMsg{engine.ToolStarted{ID: "a", Name: "bash", Args: map[string]any{"command": "ls"}}})
	screen := next.(Model).screen()
	if !strings.Contains(screen, "▸ runs      ls") || !strings.Contains(screen, "enter sends · ctrl+c quit") {
		t.Fatalf("pantalla:\n%s", screen)
	}
}
