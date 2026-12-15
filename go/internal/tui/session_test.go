package tui

import (
	"errors"
	"fmt"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/engine"
)

var past = []engine.Event{
	engine.UserMessage{Text: "di algo desde pi"},
	engine.MessageDone{Stop: "toolUse", Blocks: []engine.Block{{Index: 0, Text: "Voy a mirarlo."}}},
	engine.ToolStarted{ID: "t1", Name: "bash", Args: map[string]any{"command": "echo hola"}},
	engine.ToolFinished{ID: "t1", Name: "bash", Output: "hola\n", Ran: true},
	engine.MessageDone{Stop: "stop", Blocks: []engine.Block{{Index: 0, Text: "Hecho."}}},
}

func TestResumedSessionShowsItsPast(t *testing.T) {
	h := open(t, 72, 24)
	h.send(historyMsg{events: past})
	screen := h.model.screen()
	want := "  ▏ di algo desde pi\n\n  Voy a mirarlo.\n\n  ✓ ejecuta   echo hola  · 1 línea\n\n  Hecho.\n"
	if !strings.Contains(screen, want) {
		t.Fatalf("pantalla:\n%s", screen)
	}
	// Reanudar no es trabajar: la entrada está libre y lo siguiente es un encargo normal.
	if strings.Contains(screen, "thinking…") || strings.Contains(screen, "cuéntame qué necesitas") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	h.typeText("sigue")
	h.key(tea.KeyEnter, 0)
	if len(h.engine.prompts) != 1 || len(h.engine.steered) != 0 {
		t.Fatalf("encargos %q, en cola %q", h.engine.prompts, h.engine.steered)
	}
}

func TestMissingCredentialsSayWhereToLogIn(t *testing.T) {
	h := open(t, 108, 24)
	h.typeText("hola")
	h.key(tea.KeyEnter, 0)
	h.event(engine.MessageDone{Stop: "error", Error: "Virtual model nein/auto routed to openai-codex/gpt-6-sol, which has no credentials."}, engine.Settled{})
	screen := h.model.screen()
	if !strings.Contains(screen, "× Virtual model nein/auto routed to openai-codex/gpt-6-sol, which has no credentials.") ||
		!strings.Contains(screen, "? sin credenciales: inicia sesión con nein-setup o desde la TUI de Pi") {
		t.Fatalf("pantalla:\n%s", screen)
	}
}

func TestCrashOffersToReopen(t *testing.T) {
	h := open(t, 72, 24)
	h.settle("hola")
	second := newFake()
	second.history = past
	reopened := 0
	h.model.options.Reopen = func() (engine.Engine, error) { reopened++; return second, nil }
	h.send(eventMsg{engine.Exited{Err: errors.New("[ERR] :: PI_VERSION :: expected: 1.7.0")}})
	h.send(closedMsg{})
	screen := h.model.screen()
	if !strings.Contains(screen, "× Pi se cerró") || !strings.Contains(screen, "r reabre la sesión · otra tecla sale") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	// El relleno del arnés va al motor que esté en uso.
	h.engine = second
	h.typeText("r")
	if reopened != 1 || h.quit {
		t.Fatalf("reaperturas %d, salió %v", reopened, h.quit)
	}
	screen = h.model.screen()
	if strings.Contains(screen, "Pi se cerró") || !strings.Contains(screen, "▏ di algo desde pi") || strings.Contains(screen, "▏ hola") {
		t.Fatalf("tras reabrir se ve la sesión tal como la guarda Pi:\n%s", screen)
	}
	h.typeText("sigue")
	h.key(tea.KeyEnter, 0)
	if len(second.prompts) != 1 || second.prompts[0] != "sigue" {
		t.Fatalf("el encargo debía ir al motor nuevo: %q", second.prompts)
	}
}

// Tras reabrir, el carril se mide con el motor nuevo, no con el que se cayó.
func TestReopenedSessionMeasuresTheNewEngine(t *testing.T) {
	h := open(t, 120, 30)
	h.model.inspect = nil
	h.model.options.Project = t.TempDir()
	h.engine.stats = engine.Stats{Model: "viejo/motor", Thinking: "low", ContextPercent: 50}
	second := newFake()
	second.stats = engine.Stats{Model: "nein/auto", Thinking: "medium", ContextPercent: 12}
	h.model.options.Reopen = func() (engine.Engine, error) { return second, nil }
	h.send(eventMsg{engine.Exited{Err: errors.New("exit status 137")}})
	h.send(closedMsg{})
	h.engine = second
	h.typeText("r")
	if got := h.model.rail.stats; got.Model != "nein/auto" || got.ContextPercent != 12 {
		t.Fatalf("medidas tras reabrir: %+v", got)
	}
}

// Una caída puede dejar mucho escrito: se enseña cómo terminó y el final, con el aviso a la vista.
func TestLongCrashCauseKeepsItsHeadAndTail(t *testing.T) {
	h := open(t, 72, 20)
	h.settle("hola")
	var noise []string
	for i := 1; i <= 40; i++ {
		noise = append(noise, fmt.Sprintf("línea de ruido %d del lanzador", i))
	}
	h.send(eventMsg{engine.Exited{Err: errors.New("exit status 137 · " + strings.Join(noise, "\n") + "\n[WARN] :: PI_EXT_CHECK :: lo último")}})
	h.send(closedMsg{})
	screen := h.model.screen()
	for _, want := range []string{"× Pi se cerró", "exit status 137", "[WARN] :: PI_EXT_CHECK :: lo último", "…"} {
		if !strings.Contains(screen, want) {
			t.Fatalf("falta %q:\n%s", want, screen)
		}
	}
	if strings.Contains(screen, "ruido 20 ") {
		t.Fatalf("el ruido intermedio no cabe ni hace falta:\n%s", screen)
	}
}

func TestReopenThatFailsKeepsTheCause(t *testing.T) {
	h := open(t, 72, 24)
	h.model.options.Reopen = func() (engine.Engine, error) { return nil, errors.New("exec: n-ein-dev: no such file") }
	h.send(eventMsg{engine.Exited{Err: errors.New("se cayó")}})
	h.send(closedMsg{})
	h.typeText("r")
	if h.quit || !strings.Contains(h.model.screen(), "exec: n-ein-dev: no such file") {
		t.Fatalf("salió %v\n%s", h.quit, h.model.screen())
	}
	h.typeText("x")
	if !h.quit {
		t.Fatal("otra tecla debía salir")
	}
}

// Pi se cierra solo cuando el modelo pide el relevo: la interfaz cede la terminal en vez de
// tratarlo como una caída.
func TestHandoffLeavesWithItsSummary(t *testing.T) {
	h := open(t, 72, 24)
	ready := false
	h.model.options.Handoff = func() (string, bool) { return "/hogar/handoffs/resumen.md", ready }
	h.model.options.Reopen = func() (engine.Engine, error) { t.Fatal("un relevo no se reabre"); return nil, nil }
	h.settle("sigamos con claude")
	ready = true
	h.send(eventMsg{engine.Exited{Err: errors.New("terminó sin avisar")}})
	h.send(closedMsg{})
	if !h.quit || h.model.Handoff() != "/hogar/handoffs/resumen.md" {
		t.Fatalf("salió %v con relevo %q\n%s", h.quit, h.model.Handoff(), h.model.screen())
	}
	if strings.Contains(h.model.screen(), "Pi se cerró") {
		t.Fatalf("un relevo no es una caída:\n%s", h.model.screen())
	}

	// Sin relevo preparado, que Pi se cierre solo sigue siendo una caída.
	crashed := open(t, 72, 24)
	crashed.model.options.Handoff = func() (string, bool) { return "", false }
	crashed.send(eventMsg{engine.Exited{Err: errors.New("exit status 1")}})
	crashed.send(closedMsg{})
	if crashed.quit || crashed.model.Handoff() != "" || !strings.Contains(crashed.model.screen(), "Pi se cerró") {
		t.Fatalf("pantalla:\n%s", crashed.model.screen())
	}
}
