package tui

import (
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/engine"
)

// listed abre una sesión que conoce tres sesiones guardadas del proyecto; la segunda es la abierta.
func listed(t *testing.T) *harness {
	h := open(t, 100, 36)
	at := time.Date(2026, 12, 15, 14, 32, 0, 0, time.Local)
	h.model.options.Sessions = func() []SessionInfo {
		return []SessionInfo{
			{ID: "aaa", Path: "/s/aaa.jsonl", When: at, Last: "parte el aviso en dos líneas"},
			{ID: "bbb", Path: "/s/bbb.jsonl", When: at.Add(-26 * time.Hour), Last: "revisa el instalador"},
			{ID: "ccc", Path: "/s/ccc.jsonl", When: at.Add(-72 * time.Hour), Last: "notas de versión"},
		}
	}
	h.model.rail.stats.Session = "bbb"
	return h
}

// /sesiones lista las sesiones guardadas del proyecto, la más reciente arriba, y dice cuál es la
// abierta. Elegir otra cambia a ella sin salir: la conversación pasa a ser la suya.
func TestSessionsListSwitchesWithoutLeaving(t *testing.T) {
	h := listed(t)
	h.typeText("/sesiones")
	h.key(tea.KeyEnter, 0)
	screen := h.model.screen()
	for _, want := range []string{
		"n_ein   sesiones", "// 001  SESIONES  1 de 3",
		"▸ 15/12 14:32  parte el aviso en dos líneas",
		"  14/12 12:32  revisa el instalador · abierta",
		"  12/12 14:32  notas de versión",
	} {
		if !strings.Contains(screen, want) {
			t.Fatalf("falta %q:\n%s", want, screen)
		}
	}
	h.typeText("notas")
	h.engine.history = []engine.Event{engine.UserMessage{Text: "escribe las notas"}, engine.MessageDone{Stop: "stop", Blocks: []engine.Block{{Text: "Hechas."}}}}
	h.model.entries = append(h.model.entries, entry{kind: userEntry, text: "lo de antes"})
	h.key(tea.KeyEnter, 0)
	if len(h.engine.switched) != 1 || h.engine.switched[0] != "/s/ccc.jsonl" {
		t.Fatalf("debía cambiar a la tercera: %q", h.engine.switched)
	}
	screen = h.model.screen()
	if h.model.picker != nil || strings.Contains(screen, "lo de antes") || !strings.Contains(screen, "▏ escribe las notas") || !strings.Contains(screen, "Hechas.") {
		t.Fatalf("la conversación debía ser la de la sesión elegida:\n%s", screen)
	}
	if h.surveys == 0 {
		t.Fatal("el carril debía medirse con la sesión nueva")
	}
}

// Con ein trabajando no se cambia de sesión, y si una extensión lo impide se dice y todo sigue igual.
func TestSessionsAreNotSwitchedWhenItCannotBeDone(t *testing.T) {
	h := listed(t)
	h.typeText("hazlo")
	h.key(tea.KeyEnter, 0)
	h.typeText("/sesiones")
	h.key(tea.KeyEnter, 0)
	if h.model.picker != nil || len(h.engine.switched) != 0 || !strings.Contains(h.model.screen(), "ein está trabajando") {
		t.Fatalf("trabajando no se abre la lista:\n%s", h.model.screen())
	}
	h.event(engine.Settled{})
	h.engine.keep = true
	h.typeText("/sesiones")
	h.key(tea.KeyEnter, 0)
	h.key(tea.KeyEnter, 0)
	if len(h.engine.switched) != 1 || !strings.Contains(h.model.screen(), "▏ hazlo") || !strings.Contains(h.model.screen(), "una extensión impidió cambiar de sesión") {
		t.Fatalf("impedido por una extensión, la conversación sigue:\n%s", h.model.screen())
	}
	// Elegir la que ya está abierta no hace nada.
	h.engine.keep = false
	h.typeText("/sesiones")
	h.key(tea.KeyEnter, 0)
	h.key(tea.KeyDown, 0)
	h.key(tea.KeyEnter, 0)
	if len(h.engine.switched) != 1 || h.model.picker != nil {
		t.Fatalf("la abierta no se vuelve a abrir: %q", h.engine.switched)
	}
}

func TestWithoutSavedSessionsTheListSaysSo(t *testing.T) {
	h := open(t, 100, 36)
	h.typeText("/sesiones")
	h.key(tea.KeyEnter, 0)
	if !strings.Contains(h.model.screen(), "sin sesiones guardadas de este proyecto") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
}
