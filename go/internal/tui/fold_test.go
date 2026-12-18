package tui

import (
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/engine"
)

// conversation son las líneas de la conversación, sin color.
func (h *harness) conversation() string {
	return strings.Join(h.model.body(h.model.total()).lines, "\n")
}

// tool hace pasar una herramienta que tarda eso; failed la deja fallida.
func (h *harness) tool(id, name string, args map[string]any, output string, took time.Duration, failed bool) {
	h.event(engine.ToolStarted{ID: id, Name: name, Args: args})
	h.now = h.now.Add(took)
	h.event(engine.ToolFinished{ID: id, Name: name, Output: output, Ran: true, Failed: failed})
}

// worked deja un turno con cinco herramientas que salen bien y una que falla.
func worked(t *testing.T) *harness {
	h := open(t, 72, 30)
	h.typeText("arregla el aviso")
	h.key(tea.KeyEnter, 0)
	h.tool("a", "read", map[string]any{"path": "ui.go"}, "x\ny", 2*time.Second, false)
	h.tool("b", "read", map[string]any{"path": "ui_test.go"}, "x", 2*time.Second, false)
	h.tool("c", "edit", map[string]any{"path": "ui.go"}, "ok", 3*time.Second, false)
	h.tool("d", "edit", map[string]any{"path": "ui_test.go"}, "ok", 3*time.Second, false)
	h.tool("e", "bash", map[string]any{"command": "go test ./cmd/n-ein/"}, "ok", 4*time.Second, false)
	h.tool("f", "bash", map[string]any{"command": "go vet ./..."}, "Command exited with code 1", time.Second, true)
	return h
}

// Mientras ein trabaja se ve cada recibo; al cerrar el turno, la racha queda en una fila que
// dice cuántas herramientas fueron, de qué clase y cuánto tardaron. La que falló sigue a la vista.
func TestARunOfReceiptsFoldsWhenTheTurnCloses(t *testing.T) {
	h := worked(t)
	if got, want := h.conversation(), strings.Join([]string{
		"▏ arregla el aviso",
		"",
		"✓ lee       ui.go  · 2 líneas",
		"✓ lee       ui_test.go  · 1 línea",
		"✓ edita     ui.go  · editado",
		"✓ edita     ui_test.go  · editado",
		"✓ ejecuta   go test ./cmd/n-ein/  · 1 línea",
		"× ejecuta   go vet ./...  · salió con código 1",
	}, "\n"); got != want {
		t.Fatalf("en marcha:\n%s\n\nesperado:\n%s", got, want)
	}
	h.event(engine.Settled{})
	if got, want := h.conversation(), strings.Join([]string{
		"▏ arregla el aviso",
		"",
		"✓ 5 herramientas   2 lee · 2 edita · 1 ejecuta  · 14 s",
		"× ejecuta   go vet ./...  · salió con código 1",
		"",
		"✓ 15 s · 6 herramientas",
	}, "\n"); got != want {
		t.Fatalf("cerrado:\n%s\n\nesperado:\n%s", got, want)
	}
	// ctrl+o lo despliega todo, con su salida, como antes.
	h.key('o', tea.ModCtrl)
	if got := h.conversation(); !strings.Contains(got, "✓ lee       ui_test.go") || strings.Contains(got, "5 herramientas") {
		t.Fatalf("ctrl+o:\n%s", got)
	}
}

// Dos recibos no son una racha, y un texto entre recibos la parte.
func TestShortOrBrokenRunsStayAsTheyAre(t *testing.T) {
	h := open(t, 72, 30)
	h.typeText("mira")
	h.key(tea.KeyEnter, 0)
	h.tool("a", "read", map[string]any{"path": "a.go"}, "x", 0, false)
	h.tool("b", "read", map[string]any{"path": "b.go"}, "x", 0, false)
	h.event(engine.TextDelta{Text: "Sigo."}, engine.MessageDone{Stop: "toolUse", Blocks: []engine.Block{{Text: "Sigo."}}})
	h.tool("c", "read", map[string]any{"path": "c.go"}, "x", 0, false)
	h.tool("d", "read", map[string]any{"path": "d.go"}, "x", 0, false)
	h.event(engine.Settled{})
	if got := h.conversation(); strings.Contains(got, "herramientas  ") || strings.Count(got, "✓ lee") != 4 {
		t.Fatalf("no debía plegar nada:\n%s", got)
	}
}

// El razonamiento oculto entre recibos no parte la racha; a la vista, sí, porque se quiere leer.
func TestHiddenThinkingDoesNotBreakARun(t *testing.T) {
	h := open(t, 72, 30)
	h.typeText("mira")
	h.key(tea.KeyEnter, 0)
	for index, id := range []string{"a", "b", "c"} {
		h.event(engine.ThinkingDelta{Block: 0, Text: "Pienso."}, engine.MessageDone{Stop: "toolUse", Blocks: []engine.Block{{Index: 0, Thinking: true, Text: "Pienso."}}})
		h.tool(id, "read", map[string]any{"path": id + ".go"}, "x", time.Duration(index)*time.Second, false)
	}
	h.event(engine.Settled{})
	if got := h.conversation(); strings.Contains(got, "3 herramientas   ") {
		t.Fatalf("con el razonamiento a la vista no se pliega:\n%s", got)
	}
	h.key('t', tea.ModCtrl)
	if got, want := h.conversation(), strings.Join([]string{
		"▏ mira",
		"",
		"· razonamiento oculto · ctrl+t lo muestra",
		"✓ 3 herramientas   3 lee  · 3 s",
		"",
		"✓ 3 s · 3 herramientas",
	}, "\n"); got != want {
		t.Fatalf("oculto:\n%s\n\nesperado:\n%s", got, want)
	}
}

// Con el foco en los recibos, la racha plegada es una parada: enter la abre, sus recibos se
// recorren uno a uno y ← la vuelve a plegar.
func TestAFoldedRunOpensAndFoldsBack(t *testing.T) {
	h := worked(t)
	h.event(engine.Settled{})
	h.key(tea.KeyTab, 0)
	h.key('k', 0)
	if line := h.screen()[4]; !strings.HasPrefix(line, "▸ ✓ 5 herramientas") {
		t.Fatalf("la racha debía quedar elegida: %q\n%s", line, strings.Join(h.screen(), "\n"))
	}
	h.key('k', 0)
	if line := h.screen()[4]; !strings.HasPrefix(line, "▸ ✓ 5 herramientas") {
		t.Fatalf("no hay nada antes de la racha: %q", line)
	}
	h.key(tea.KeyEnter, 0)
	if got := h.conversation(); strings.Contains(got, "5 herramientas") || strings.Count(got, "✓ lee") != 2 || !strings.HasPrefix(h.screen()[4], "▸ ✓ lee       ui.go") {
		t.Fatalf("abierta:\n%s", strings.Join(h.screen(), "\n"))
	}
	h.key('j', 0)
	h.key('j', 0)
	if line := h.screen()[6]; !strings.HasPrefix(line, "▸ ✓ edita     ui.go") {
		t.Fatalf("dentro de la racha se recorre recibo a recibo: %q", line)
	}
	h.key(tea.KeyLeft, 0)
	if line := h.screen()[4]; !strings.HasPrefix(line, "▸ ✓ 5 herramientas") {
		t.Fatalf("← debía plegarla y dejarla elegida: %q\n%s", line, strings.Join(h.screen(), "\n"))
	}
}

// Una sesión reanudada llega ya con sus rachas plegadas; de entonces no se sabe cuánto tardaron.
func TestAResumedSessionComesFolded(t *testing.T) {
	h := open(t, 72, 30)
	var past []engine.Event
	past = append(past, engine.UserMessage{Text: "mira"})
	for _, id := range []string{"a", "b", "c"} {
		past = append(past, toolEvents(id, "read", map[string]any{"path": id + ".go"}, nil, "x")...)
	}
	h.send(historyMsg{events: past})
	if got, want := h.conversation(), "▏ mira\n\n✓ 3 herramientas   3 lee"; got != want {
		t.Fatalf("reanudada:\n%s", got)
	}
}
