package tui

import (
	"errors"
	"fmt"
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
	steered  []string
	queue    []string
	unqueued int
	commands []engine.Command
	fresh    int
	keep     bool
	// switched son los ficheros de sesión a los que se pidió cambiar.
	switched []string
	compacts int
	stats    engine.Stats
	history  []engine.Event
	models   []engine.ModelInfo
	// model es el último modelo fijado, como `proveedor/id`.
	model  string
	levels []string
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
func (f *fakeEngine) Steer(text string) (engine.Disposition, error) {
	f.steered = append(f.steered, text)
	return engine.Queued, f.rejected
}
func (f *fakeEngine) Unqueue() ([]string, error) {
	f.unqueued++
	queued := f.queue
	f.queue = nil
	return queued, nil
}
func (f *fakeEngine) Commands() ([]engine.Command, error) { return f.commands, nil }
func (f *fakeEngine) NewSession() (bool, error)           { f.fresh++; return !f.keep, nil }
func (f *fakeEngine) SwitchSession(path string) (bool, error) {
	f.switched = append(f.switched, path)
	return !f.keep, f.rejected
}
func (f *fakeEngine) Compact() error                      { f.compacts++; return nil }
func (f *fakeEngine) Stats() (engine.Stats, error)        { return f.stats, nil }
func (f *fakeEngine) History() ([]engine.Event, error)    { return f.history, nil }
func (f *fakeEngine) Models() ([]engine.ModelInfo, error) { return f.models, nil }
func (f *fakeEngine) SetModel(model engine.ModelInfo) error {
	f.model = model.Provider + "/" + model.ID
	f.stats.Model = f.model
	return f.rejected
}
func (f *fakeEngine) ThinkingLevels() ([]string, error) { return f.levels, nil }
func (f *fakeEngine) SetThinking(level string) error {
	f.stats.Thinking = level
	return nil
}

type harness struct {
	t      *testing.T
	model  Model
	engine *fakeEngine
	now    time.Time
	quit   bool
	// surveys cuenta las veces que la interfaz mide el carril; diffs, los ficheros cuyo diff carga.
	surveys int
	diffs   []string
}

func open(t *testing.T, width, height int) *harness {
	t.Helper()
	fake := newFake()
	h := &harness{t: t, engine: fake, now: time.Date(2026, 12, 11, 9, 0, 0, 0, time.UTC)}
	h.model = New(fake, Options{Project: "/home/samu/proyecto", Channel: "preview", Lang: "es"}, brand.Painter{})
	h.model.now = func() time.Time { return h.now }
	h.model.tick = time.Millisecond
	h.model.inspect = func() survey { h.surveys++; return survey{} }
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






   u   testing…  6 s · esc interrumpe

  ────────────────────────────────────────────────────────────────────
  ▸ escribe para redirigir a ein · enter lo encola

  enter encola · esc interrumpe · tab bloques · ? ayuda · ctrl+c salir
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

  ✓ 6 s · 2 herramientas




  ────────────────────────────────────────────────────────────────────
  ▸

  enter envía · tab bloques · ? ayuda · ctrl+c salir
`)
}

// closing es la última línea de la conversación.
func closing(h *harness) string {
	lines := h.model.body(h.model.total()).lines
	return lines[len(lines)-1]
}

// El turno se cierra con una línea que dice cuánto tardó, cuántas herramientas usó y, cuando
// llega la medida, cuánto contexto lleva la sesión.
func TestATurnClosesWithItsSummary(t *testing.T) {
	h := wide(t, 120, 34, surveyed)
	h.typeText("hola")
	h.key(tea.KeyEnter, 0)
	h.event(engine.TextDelta{Text: "Hola."}, engine.MessageDone{Stop: "stop", Blocks: []engine.Block{{Text: "Hola."}}})
	h.now = h.now.Add(75 * time.Second)
	h.event(engine.Settled{})
	if got := closing(h); got != "✓ 1 min 15 s" {
		t.Fatalf("antes de la medida: %q", got)
	}
	h.send(surveyMsg{surveyed})
	if got := closing(h); got != "✓ 1 min 15 s · ctx 38%" {
		t.Fatalf("con la medida: %q", got)
	}
	// Otro turno cuenta solo lo suyo.
	h.typeText("y ahora lee")
	h.key(tea.KeyEnter, 0)
	for _, event := range toolEvents("a", "read", map[string]any{"path": "a.go"}, nil, "x") {
		h.send(eventMsg{event})
	}
	h.now = h.now.Add(2 * time.Second)
	h.send(eventMsg{engine.Settled{}})
	if got := closing(h); got != "✓ 2 s · 1 herramienta · ctx 38%" {
		t.Fatalf("segundo turno: %q", got)
	}
}

// Un turno interrumpido o que terminó en error ya dice cómo acabó: no lleva además el visto.
func TestOnlyAFinishedTurnGetsItsSummary(t *testing.T) {
	for name, events := range map[string][]engine.Event{
		"interrumpido": {engine.MessageDone{Stop: "aborted", Error: "This operation was aborted"}, engine.Settled{Aborted: true}},
		"error":        {engine.MessageDone{Stop: "error", Error: "529 overloaded"}, engine.Settled{}},
		"rechazado":    {engine.Settled{}},
	} {
		h := open(t, 72, 24)
		if name != "rechazado" {
			h.typeText("hola")
			h.key(tea.KeyEnter, 0)
		}
		h.event(events...)
		if screen := h.model.screen(); strings.Contains(screen, "✓") {
			t.Errorf("%s: el turno lleva visto:\n%s", name, screen)
		}
	}
	// Un fallo que se reintenta y acaba bien sí cierra.
	h := open(t, 72, 24)
	h.typeText("hola")
	h.key(tea.KeyEnter, 0)
	h.event(
		engine.MessageDone{Stop: "error", Error: "529 overloaded"},
		engine.Retrying{Attempt: 1, Max: 3, Delay: time.Second, Error: "529 overloaded"},
		engine.MessageDone{Stop: "stop", Blocks: []engine.Block{{Text: "Ya."}}},
		engine.Settled{},
	)
	if got := closing(h); got != "✓ 0 s" {
		t.Errorf("tras reintentar: %q", got)
	}
}

// El encargo es el ancla del turno: va en una banda que cruza la conversación, con el texto claro.
func TestThePromptStandsOnABand(t *testing.T) {
	m := colored(t)
	lines := m.block(entry{kind: userEntry, text: "corta el aviso en dos líneas"}, 20)
	p := brand.Painter{Color: true}
	for index, want := range []string{"▏ corta el aviso en", "▏ dos líneas"} {
		line := lines[index]
		if ansi.Strip(line) != want+strings.Repeat(" ", 20-ansi.StringWidth(want)) {
			t.Errorf("línea %d: %q", index, ansi.Strip(line))
		}
		band := strings.SplitN(p.Bg(brand.TileCard, "\x00"), "\x00", 2)
		if !strings.HasPrefix(line, band[0]) || !strings.HasSuffix(line, band[1]) || !strings.Contains(line, p.Fg(brand.Concrete, strings.TrimPrefix(want, "▏ "))) {
			t.Errorf("línea %d sin banda o sin texto claro: %q", index, line)
		}
	}
	// Sin color no hay banda que pintar: queda la barra, sin relleno.
	mono := New(newFake(), Options{Lang: "es"}, brand.Painter{})
	if got := mono.block(entry{kind: userEntry, text: "hola"}, 30); len(got) != 1 || got[0] != "▏ hola" {
		t.Errorf("sin color: %q", got)
	}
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

func TestQuitClosesTheEngineAndWaitsForIt(t *testing.T) {
	h := open(t, 72, 24)
	h.key('c', tea.ModCtrl)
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
	if !strings.Contains(screen, "▸ runs      ls") || !strings.Contains(screen, "enter sends · tab blocks · ? help · ctrl+c quit") {
		t.Fatalf("pantalla:\n%s", screen)
	}
}

func TestRetriesAndCompactionAreSaid(t *testing.T) {
	h := open(t, 72, 24)
	h.typeText("hola")
	h.key(tea.KeyEnter, 0)
	h.event(
		engine.MessageDone{Stop: "error", Error: "529 overloaded"},
		engine.Retrying{Attempt: 1, Max: 3, Delay: 2 * time.Second, Error: "529 overloaded"},
	)
	screen := h.model.screen()
	// El fallo que se reintenta no se cuenta dos veces.
	if !strings.Contains(screen, "· reintento 1 de 3 en 2 s: 529 overloaded") || strings.Contains(screen, "× 529 overloaded") || !strings.Contains(screen, "reintentando…") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	h.event(engine.Retried{Success: false, Error: "529 overloaded"}, engine.Settled{})
	if !strings.Contains(h.model.screen(), "× reintentos agotados: 529 overloaded") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}

	h.event(engine.Compacting{Reason: "threshold"})
	if !strings.Contains(h.model.screen(), "compactando el contexto…") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.event(engine.Compacted{Reason: "threshold", Before: 150000, After: 32400})
	screen = h.model.screen()
	if !strings.Contains(screen, "· contexto compactado: 150k → 32k tokens") || strings.Contains(screen, "compactando") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	h.event(engine.Compacting{Reason: "manual"}, engine.Compacted{Reason: "manual", Error: "sin modelo"})
	if !strings.Contains(h.model.screen(), "× no se pudo compactar: sin modelo") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
}

// long deja una conversación más alta que la pantalla, con tres recibos.
func long(t *testing.T) *harness {
	t.Helper()
	h := open(t, 72, 20)
	h.typeText("hazlo")
	h.key(tea.KeyEnter, 0)
	for i := 1; i <= 3; i++ {
		id := fmt.Sprintf("t%d", i)
		h.event(
			engine.TextDelta{Block: 0, Text: fmt.Sprintf("Paso %d.", i)},
			engine.MessageDone{Stop: "toolUse", Blocks: []engine.Block{{Text: fmt.Sprintf("Paso %d.", i)}}},
			engine.ToolStarted{ID: id, Name: "bash", Args: map[string]any{"command": fmt.Sprintf("echo %d", i)}},
			engine.ToolFinished{ID: id, Name: "bash", Output: fmt.Sprintf("salida %d\nsegunda línea\n", i), Ran: true},
		)
	}
	h.event(engine.TextDelta{Text: "Terminado."}, engine.MessageDone{Stop: "stop", Blocks: []engine.Block{{Text: "Terminado."}}}, engine.Settled{})
	return h
}

func TestHistoryScrollsAndFollowsTheEnd(t *testing.T) {
	h := long(t)
	screen := h.model.screen()
	if strings.Contains(screen, "▏ hazlo") || !strings.Contains(screen, "Terminado.") {
		t.Fatalf("al final debía verse lo último:\n%s", screen)
	}
	h.key(tea.KeyPgUp, 0)
	h.key(tea.KeyPgUp, 0)
	screen = h.model.screen()
	if !strings.Contains(screen, "▏ hazlo") || strings.Contains(screen, "Terminado.") || !strings.Contains(screen, "↓ ") {
		t.Fatalf("tras subir debía verse el principio y cuánto queda abajo:\n%s", screen)
	}
	// Lo nuevo no mueve lo que se está leyendo.
	before := h.screen()[2]
	h.event(engine.Notice{Level: "info", Text: "algo nuevo"})
	if after := h.screen()[2]; after != before {
		t.Fatalf("la lectura se movió: %q → %q", before, after)
	}
	h.key(tea.KeyEnd, 0)
	screen = h.model.screen()
	if !strings.Contains(screen, "algo nuevo") || strings.Contains(screen, "↓ ") {
		t.Fatalf("fin debía volver al final:\n%s", screen)
	}
}

// La rueda (o el gesto de desplazar) mueve la conversación: en pantalla alterna la terminal no
// guarda historial propio, y no todos los teclados tienen re pág.
func TestWheelScrollsTheConversation(t *testing.T) {
	h := long(t)
	// Al final, la regla dice que hay más arriba y cómo llegar.
	if screen := h.model.screen(); !strings.Contains(screen, "─ ↑ rueda o re pág\n") || strings.Contains(screen, "↓ ") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	h.send(tea.MouseWheelMsg{Button: tea.MouseWheelUp})
	if screen := h.model.screen(); !strings.Contains(screen, "─ ↓ 3\n") || strings.Contains(screen, "Terminado.") {
		t.Fatalf("un paso de rueda son tres líneas:\n%s", screen)
	}
	for range 50 {
		h.send(tea.MouseWheelMsg{Button: tea.MouseWheelUp})
	}
	top := h.model.screen()
	if !strings.Contains(top, "▏ hazlo") || h.model.scroll != h.model.maxScroll() {
		t.Fatalf("no pasa del principio:\n%s", top)
	}
	h.send(tea.MouseWheelMsg{Button: tea.MouseWheelDown})
	if h.model.scroll != h.model.maxScroll()-3 {
		t.Fatalf("scroll = %d de %d", h.model.scroll, h.model.maxScroll())
	}
	for range 50 {
		h.send(tea.MouseWheelMsg{Button: tea.MouseWheelDown})
	}
	if screen := h.model.screen(); h.model.scroll != 0 || !strings.Contains(screen, "Terminado.") {
		t.Fatalf("no pasa del final:\n%s", screen)
	}
	// Una rueda horizontal no mueve nada.
	h.send(tea.MouseWheelMsg{Button: tea.MouseWheelLeft})
	if h.model.scroll != 0 {
		t.Fatalf("scroll = %d", h.model.scroll)
	}
	// Una conversación que cabe entera no anuncia nada.
	short := open(t, 72, 24)
	short.settle("hola")
	if strings.Contains(short.model.screen(), "rueda") {
		t.Fatalf("pantalla:\n%s", short.model.screen())
	}
}

// Con mayúsculas, las flechas desplazan sin tocar lo escrito ni recorrer lo ya enviado.
func TestShiftArrowsScrollAndLeaveTheEditorAlone(t *testing.T) {
	h := long(t)
	h.typeText("a medias")
	h.key(tea.KeyUp, tea.ModShift)
	if h.model.scroll != 3 || h.model.editor.Value() != "a medias" {
		t.Fatalf("scroll = %d, editor = %q", h.model.scroll, h.model.editor.Value())
	}
	if screen := h.model.screen(); !strings.Contains(screen, "─ ↓ 3\n") || !strings.Contains(screen, "▸ a medias") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	h.key(tea.KeyDown, tea.ModShift)
	h.key(tea.KeyUp, tea.ModAlt)
	if h.model.scroll != 3 || h.model.editor.Value() != "a medias" {
		t.Fatalf("scroll = %d, editor = %q", h.model.scroll, h.model.editor.Value())
	}
	h.key(tea.KeyDown, tea.ModAlt)
	h.key(tea.KeyDown, tea.ModAlt)
	if h.model.scroll != 0 || h.model.editor.Value() != "a medias" {
		t.Fatalf("scroll = %d, editor = %q", h.model.scroll, h.model.editor.Value())
	}
	h.key(tea.KeyUp, 0)
	if h.model.scroll != 1 || h.model.editor.Value() != "a medias" {
		t.Fatalf("flecha en el borde: scroll = %d, editor = %q", h.model.scroll, h.model.editor.Value())
	}
	h.key(tea.KeyDown, 0)
	h.key('p', tea.ModCtrl)
	if h.model.scroll != 0 || h.model.editor.Value() != "hazlo" {
		t.Fatalf("scroll = %d, editor = %q", h.model.scroll, h.model.editor.Value())
	}
}

// Con una pregunta abierta se sigue leyendo lo anterior: la rueda y las teclas desplazan la
// conversación, y la pregunta ni se contesta ni se pierde por ello.
func TestQuestionLeavesTheConversationScrollable(t *testing.T) {
	h := long(t)
	h.ask(engine.Question{ID: "s1", Method: engine.AskSelect, Title: "¿Qué hago ahora?", Options: []string{"seguir", "parar", "revisar"}})
	before := h.model.screen()
	// La regla del panel dice que hay más arriba, igual que la de la entrada.
	if !strings.Contains(before, "─ ↑ rueda o re pág\n") || strings.Contains(before, "▏ hazlo") {
		t.Fatalf("pantalla:\n%s", before)
	}
	h.send(tea.MouseWheelMsg{Button: tea.MouseWheelDown})
	if h.model.screen() != before {
		t.Fatalf("al final, bajar no mueve nada:\n%s", h.model.screen())
	}
	h.send(tea.MouseWheelMsg{Button: tea.MouseWheelUp})
	if screen := h.model.screen(); !strings.Contains(screen, "─ ↓ 3\n") || !strings.Contains(screen, "▸ seguir") || !strings.Contains(screen, "enter elegir") {
		t.Fatalf("un paso de rueda son tres líneas, con la pregunta a la vista:\n%s", screen)
	}
	for range 50 {
		h.send(tea.MouseWheelMsg{Button: tea.MouseWheelUp})
	}
	if screen := h.model.screen(); !strings.Contains(screen, "▏ hazlo") || !strings.Contains(screen, "▸ seguir") || h.model.scroll != h.model.maxScroll() {
		t.Fatalf("debía verse el principio:\n%s", screen)
	}
	// Las teclas de la conversación valen también aquí.
	top := h.model.scroll
	h.key(tea.KeyDown, tea.ModShift)
	if h.model.scroll != top-3 {
		t.Fatalf("mayús+↓: scroll = %d de %d", h.model.scroll, top)
	}
	h.key(tea.KeyUp, tea.ModAlt)
	h.key(tea.KeyPgDown, 0)
	if h.model.scroll >= top || h.model.scroll == 0 {
		t.Fatalf("av pág: scroll = %d de %d", h.model.scroll, top)
	}
	h.key(tea.KeyPgUp, 0)
	h.key(tea.KeyHome, 0)
	if h.model.scroll != top {
		t.Fatalf("inicio: scroll = %d de %d", h.model.scroll, top)
	}
	if len(h.engine.answers) != 0 || len(h.model.asks) != 1 {
		t.Fatalf("respuestas %v", h.engine.answers)
	}
	// Elegir sigue funcionando mientras se lee más arriba.
	h.key(tea.KeyDown, 0)
	if screen := h.model.screen(); !strings.Contains(screen, "▸ parar") || !strings.Contains(screen, "▏ hazlo") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	h.key(tea.KeyEnd, 0)
	if screen := h.model.screen(); h.model.scroll != 0 || strings.Contains(screen, "▏ hazlo") || !strings.Contains(screen, "▸ parar") {
		t.Fatalf("fin debía volver al final:\n%s", screen)
	}
	// Contestar no mueve la lectura: la siguiente pregunta de la ronda puede pedir el mismo texto.
	h.key(tea.KeyHome, 0)
	h.key(tea.KeyEnter, 0)
	if answer, ok := h.answered("s1"); !ok || answer != engine.Value("parar") {
		t.Fatalf("respuesta: %#v (dada: %v)", answer, ok)
	}
	if screen := h.model.screen(); !strings.Contains(screen, "▏ hazlo") || !strings.Contains(screen, "↓ ") || strings.Contains(screen, "DECISIÓN") {
		t.Fatalf("tras contestar:\n%s", screen)
	}
}

// Una pregunta que llena la pantalla cede sitio a quien sube a leer: la conversación se queda con
// media pantalla y la opción elegida sigue a la vista.
func TestQuestionYieldsRoomToTheReader(t *testing.T) {
	h := long(t)
	var options []string
	for _, name := range []string{"uno", "dos", "tres", "cuatro"} {
		options = append(options, name+" — "+strings.Repeat("explicación larga ", 8))
	}
	h.ask(engine.Question{ID: "s1", Method: engine.AskSelect, Title: "¿Cuál de las cuatro?", Options: options})
	full := h.screen()
	conversation := func(lines []string) int {
		for index, line := range lines {
			if strings.HasPrefix(strings.TrimSpace(line), "──") {
				return index
			}
		}
		t.Fatalf("pantalla sin regla:\n%s", strings.Join(lines, "\n"))
		return 0
	}
	if rule := conversation(full); rule > 6 {
		t.Fatalf("la pregunta debía llenar la pantalla; su regla está en la línea %d:\n%s", rule, strings.Join(full, "\n"))
	}
	h.key(tea.KeyDown, 0)
	h.key(tea.KeyDown, 0)
	h.send(tea.MouseWheelMsg{Button: tea.MouseWheelUp})
	reading := h.screen()
	// Media pantalla para la pregunta, con su línea en blanco sobre la regla.
	if rule := conversation(reading); rule != 11 || len(reading) != 20 || strings.TrimSpace(reading[rule-1]) != "" {
		t.Fatalf("leyendo, la conversación debía tener media pantalla; la regla está en la línea %d de %d:\n%s", rule, len(reading), strings.Join(reading, "\n"))
	}
	if screen := strings.Join(reading, "\n"); !strings.Contains(screen, "▸ tres") || !strings.Contains(screen, "enter elegir") {
		t.Fatalf("la opción elegida y las teclas debían seguir a la vista:\n%s", screen)
	}
	// Todo lo anterior se alcanza, y al volver al final la pregunta recupera su sitio.
	h.key(tea.KeyHome, 0)
	if screen := h.model.screen(); !strings.Contains(screen, "▏ hazlo") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	h.key(tea.KeyEnd, 0)
	h.key(tea.KeyUp, 0)
	h.key(tea.KeyUp, 0)
	if got := strings.Join(h.screen(), "\n"); got != strings.Join(full, "\n") {
		t.Fatalf("al volver:\n%s\n\nantes:\n%s", got, strings.Join(full, "\n"))
	}
}

// Si lo anterior solo queda tapado por una pregunta alta, un paso de rueda basta para verlo entero.
func TestQuestionHidingAShortConversationStillScrolls(t *testing.T) {
	h := open(t, 72, 20)
	h.settle("hola")
	// Con su línea de cierre, la conversación ocupa lo justo para caber en media pantalla.
	h.event(engine.TextDelta{Text: "Uno.\n\nDos."}, engine.MessageDone{Stop: "stop", Blocks: []engine.Block{{Text: "Uno.\n\nDos."}}}, engine.Settled{})
	var options []string
	for _, name := range []string{"uno", "dos", "tres", "cuatro"} {
		options = append(options, name+" — "+strings.Repeat("explicación larga ", 8))
	}
	h.ask(engine.Question{ID: "s1", Method: engine.AskSelect, Title: "¿Cuál de las cuatro?", Options: options})
	if screen := h.model.screen(); strings.Contains(screen, "▏ hola") || !strings.Contains(screen, "─ ↑ rueda o re pág\n") {
		t.Fatalf("la pregunta debía tapar el principio y decir cómo verlo:\n%s", screen)
	}
	h.send(tea.MouseWheelMsg{Button: tea.MouseWheelUp})
	if screen := h.model.screen(); !strings.Contains(screen, "▏ hola") || !strings.Contains(screen, "✓ 0 s") || strings.Contains(screen, "↓ ") || !strings.Contains(screen, "▸ uno") {
		t.Fatalf("un paso debía enseñarlo entero:\n%s", screen)
	}
	h.send(tea.MouseWheelMsg{Button: tea.MouseWheelDown})
	if screen := h.model.screen(); h.model.scroll != 0 || strings.Contains(screen, "▏ hola") {
		t.Fatalf("bajar devuelve su sitio a la pregunta:\n%s", screen)
	}
}

func TestViewAsksTheTerminalForTheWheel(t *testing.T) {
	h := open(t, 72, 24)
	if mode := h.model.View().MouseMode; mode != tea.MouseModeCellMotion {
		t.Fatalf("modo de ratón: %v", mode)
	}
	// Quien prefiere seleccionar texto sin mayúsculas puede dejar el ratón a la terminal.
	h.model.options.NoMouse = true
	if mode := h.model.View().MouseMode; mode != tea.MouseModeNone {
		t.Fatalf("modo de ratón: %v", mode)
	}
}

func TestReceiptOutputUnfolds(t *testing.T) {
	h := long(t)
	h.key(tea.KeyTab, 0)
	screen := h.model.screen()
	if !strings.Contains(screen, "▸ Terminado.") || !strings.Contains(screen, "j/k mueve · y copia · c código · tab vuelve · enter despliega") {
		t.Fatalf("tab debía llevar el foco al último bloque:\n%s", screen)
	}
	// El foco pasa por respuestas y recibos: un paso atrás está el último recibo, cinco el primero.
	h.typeText("k")
	if !strings.Contains(h.model.screen(), "▸ ✓ ejecuta   echo 3") {
		t.Fatalf("k debía subir al último recibo:\n%s", h.model.screen())
	}
	h.typeText("kkkk")
	h.key(tea.KeyEnter, 0)
	screen = unbarred(h.model.screen())
	if !strings.Contains(screen, "▸ ✓ ejecuta   echo 1  · 2 líneas\n    │ salida 1\n    │ segunda línea\n") {
		t.Fatalf("el primer recibo debía desplegarse y verse:\n%s", screen)
	}
	if h.input() != "" || len(h.engine.prompts) != 1 {
		t.Fatalf("las teclas del foco llegaron a la entrada: %q, %q", h.input(), h.engine.prompts)
	}
	h.key(tea.KeyEnter, 0)
	if strings.Contains(h.model.screen(), "│ salida 1") {
		t.Fatalf("enter debía plegarlo de nuevo:\n%s", h.model.screen())
	}
	h.key(tea.KeyTab, 0)
	h.typeText("j")
	if h.input() != "j" {
		t.Fatalf("tab debía devolver el foco a la entrada: %q", h.input())
	}
}

func TestHugeOutputIsCut(t *testing.T) {
	h := open(t, 72, 30)
	h.event(
		engine.ToolStarted{ID: "t", Name: "bash", Args: map[string]any{"command": "seq 500"}},
		engine.ToolFinished{ID: "t", Name: "bash", Output: strings.Repeat("línea\n", 500), Ran: true},
	)
	h.key(tea.KeyTab, 0)
	h.key(tea.KeyEnter, 0)
	// Desplegado no cabe: se ve desde el recibo, y el final dice cuánto se ha dejado fuera.
	if !strings.Contains(unbarred(h.model.screen()), "▸ ✓ ejecuta   seq 500  · 500 líneas\n    │ línea") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.key(tea.KeyEnd, 0)
	if !strings.Contains(h.model.screen(), "… 460 líneas más") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
}

func TestAnswerIsMarkdown(t *testing.T) {
	h := open(t, 72, 24)
	h.event(engine.TextDelta{Text: "Hay **dos** pasos:\n\n- uno\n- dos\n\n```\ngo test\n```"})
	if !strings.Contains(h.model.screen(), "  Hay dos pasos:\n\n  · uno\n  · dos\n\n  │ go test\n") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
}
