package tui

import (
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/engine"
)

// notified sustituye el aviso de la terminal por una lista, para ver qué se habría enviado.
func notified(h *harness) *[]string {
	var sent []string
	h.model.notify = func(text string) tea.Cmd {
		sent = append(sent, text)
		return nil
	}
	return &sent
}

// El título de la pestaña dice el estado de la sesión: se lee desde otra pestaña sin entrar.
func TestTheWindowTitleTellsTheState(t *testing.T) {
	h := open(t, 72, 24)
	title := func() string { return h.model.View().WindowTitle }
	if got := title(); got != "n_ein · proyecto" {
		t.Fatalf("en reposo: %q", got)
	}
	h.typeText("hazlo")
	h.key(tea.KeyEnter, 0)
	if got := title(); got != "▸ n_ein · proyecto · thinking" {
		t.Fatalf("trabajando: %q", got)
	}
	h.event(engine.ToolStarted{ID: "a", Name: "bash", Args: map[string]any{"command": "go test ./..."}})
	if got := title(); got != "▸ n_ein · proyecto · testing" {
		t.Fatalf("con una herramienta: %q", got)
	}
	h.ask(engine.Question{ID: "q", Method: engine.AskConfirm, Title: "Comando destructivo"})
	if got := title(); got != "? n_ein · proyecto" {
		t.Fatalf("preguntando: %q", got)
	}
	if !h.model.View().ReportFocus {
		t.Fatal("la interfaz pide saber si tiene el foco")
	}
}

// Sin el foco, el fin de un turno y una pregunta avisan por la terminal y dejan su marca en el
// título hasta que se vuelve. Con el foco no se avisa de nada.
func TestWithoutFocusTheTerminalIsNotified(t *testing.T) {
	h := open(t, 72, 24)
	sent := notified(h)
	h.typeText("hazlo")
	h.key(tea.KeyEnter, 0)
	h.send(eventMsg{engine.Settled{}})
	if len(*sent) != 0 || h.model.View().WindowTitle != "n_ein · proyecto" {
		t.Fatalf("con el foco: %q, título %q", *sent, h.model.View().WindowTitle)
	}
	h.send(tea.BlurMsg{})
	h.typeText("otra")
	h.key(tea.KeyEnter, 0)
	h.send(eventMsg{engine.Question{ID: "q", Method: engine.AskSelect, Title: "¿Dejo el test?", Options: []string{"sí", "no"}}})
	if len(*sent) != 1 || (*sent)[0] != "n_ein · proyecto: ein pregunta · ¿Dejo el test?" {
		t.Fatalf("pregunta sin foco: %q", *sent)
	}
	// La pregunta ignora las teclas de su primer instante: se contesta pasado ese margen.
	h.now = h.now.Add(time.Second)
	h.key(tea.KeyEnter, 0)
	h.send(eventMsg{engine.Settled{}})
	if len(*sent) != 2 || (*sent)[1] != "n_ein · proyecto: ein ha terminado" {
		t.Fatalf("turno sin foco: %q", *sent)
	}
	if got := h.model.View().WindowTitle; got != "✓ n_ein · proyecto" {
		t.Fatalf("título con el turno terminado sin mirar: %q", got)
	}
	h.send(tea.FocusMsg{})
	if got := h.model.View().WindowTitle; got != "n_ein · proyecto" {
		t.Fatalf("al volver: %q", got)
	}
	// Quien interrumpe está mirando, y quien no quiere avisos no los recibe.
	h.send(tea.BlurMsg{})
	h.model.options.NoNotify = true
	h.typeText("más")
	h.key(tea.KeyEnter, 0)
	h.send(eventMsg{engine.Settled{}})
	if len(*sent) != 2 || !strings.HasPrefix(h.model.View().WindowTitle, "✓") {
		t.Fatalf("sin avisos: %q, título %q", *sent, h.model.View().WindowTitle)
	}
}
