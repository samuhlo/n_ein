package tui

import (
	"fmt"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/engine"
)

// turns deja tres turnos de quince líneas cada uno, más altos juntos que la pantalla.
func turns(t *testing.T) *harness {
	h := open(t, 72, 24)
	for turn := 1; turn <= 3; turn++ {
		h.typeText(fmt.Sprint("encargo ", turn))
		h.key(tea.KeyEnter, 0)
		for line := 1; line <= 12; line++ {
			h.event(engine.Notice{Level: "info", Text: fmt.Sprintf("turno %d aviso %d", turn, line)})
		}
		h.event(engine.Settled{})
	}
	return h
}

// first es la primera línea de la conversación que hay en pantalla.
func first(h *harness) string { return strings.TrimSpace(unbarred(h.screen()[2])) }

// ctrl+↑ y ctrl+↓ saltan de encargo en encargo: el anterior queda arriba del todo, y pasado el
// último se vuelve al final.
func TestJumpingBetweenTurns(t *testing.T) {
	h := turns(t)
	h.key(tea.KeyUp, tea.ModCtrl)
	if got := first(h); got != "▏ encargo 3" {
		t.Fatalf("un salto atrás deja arriba el último encargo: %q", got)
	}
	h.key(tea.KeyUp, tea.ModCtrl)
	h.key(tea.KeyUp, tea.ModCtrl)
	if got := first(h); got != "▏ encargo 1" {
		t.Fatalf("dos más, el primero: %q", got)
	}
	h.key(tea.KeyUp, tea.ModCtrl)
	if got := first(h); got != "▏ encargo 1" {
		t.Fatalf("antes del primero no hay nada: %q", got)
	}
	h.key(tea.KeyDown, tea.ModCtrl)
	if got := first(h); got != "▏ encargo 2" {
		t.Fatalf("adelante, el segundo: %q", got)
	}
	h.key(tea.KeyDown, tea.ModCtrl)
	h.key(tea.KeyDown, tea.ModCtrl)
	if h.model.scroll != 0 {
		t.Fatalf("pasado el último se vuelve al final: quedan %d líneas debajo", h.model.scroll)
	}
	if h.input() != "" {
		t.Fatalf("las teclas no llegan a la entrada: %q", h.input())
	}
}

// ctrl+f busca en lo que se ve de la conversación, de lo más reciente a lo más antiguo: marca la
// línea, dice cuántas hay y enter pasa a la siguiente. esc deja la lectura donde quedó.
func TestSearchingTheConversation(t *testing.T) {
	h := turns(t)
	h.key('f', tea.ModCtrl)
	if !strings.Contains(h.model.screen(), "▸ buscar en la conversación") {
		t.Fatalf("la búsqueda ocupa la entrada:\n%s", h.model.screen())
	}
	h.typeText("AVISO 7")
	screen := h.model.screen()
	if !strings.Contains(screen, "▸ · turno 3 aviso 7") || !strings.Contains(screen, "1 de 3 · ") || !strings.Contains(screen, "▸ AVISO 7") {
		t.Fatalf("la más reciente queda marcada, sin distinguir mayúsculas:\n%s", screen)
	}
	h.key(tea.KeyEnter, 0)
	if screen = h.model.screen(); !strings.Contains(screen, "▸ · turno 2 aviso 7") || !strings.Contains(screen, "2 de 3 · ") {
		t.Fatalf("enter pasa a la anterior:\n%s", screen)
	}
	h.key(tea.KeyEnter, 0)
	h.key(tea.KeyEnter, 0)
	if screen = h.model.screen(); !strings.Contains(screen, "▸ · turno 1 aviso 7") || !strings.Contains(screen, "3 de 3 · ") {
		t.Fatalf("en la última se queda:\n%s", screen)
	}
	h.key(tea.KeyUp, 0)
	if !strings.Contains(h.model.screen(), "▸ · turno 2 aviso 7") {
		t.Fatalf("↑ vuelve hacia lo reciente:\n%s", h.model.screen())
	}
	kept := h.model.scroll
	h.key(tea.KeyEscape, 0)
	if h.model.search != nil || h.model.scroll != kept || kept == 0 || h.input() != "" || len(h.engine.prompts) != 3 {
		t.Fatalf("esc cierra y deja la lectura donde estaba: quedan %d (antes %d), entrada %q", h.model.scroll, kept, h.input())
	}
	if strings.Contains(h.model.screen(), "▸ · turno 2 aviso 7") {
		t.Fatal("cerrada la búsqueda no queda marca")
	}
	// Lo que no está se dice, y borrar vuelve a buscar.
	h.key('f', tea.ModCtrl)
	h.typeText("nada de esto")
	if !strings.Contains(h.model.screen(), "sin coincidencias") {
		t.Fatalf("sin coincidencias:\n%s", h.model.screen())
	}
	for range len("nada de esto") {
		h.key(tea.KeyBackspace, 0)
	}
	h.typeText("encargo 1")
	if !strings.Contains(h.model.screen(), "▸ ▏ encargo 1") {
		t.Fatalf("tras borrar busca de nuevo:\n%s", h.model.screen())
	}
}
