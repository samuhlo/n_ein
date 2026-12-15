package tui

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/engine"
)

// `?` con la entrada vacía enseña todas las teclas en el sitio de la conversación; con algo
// escrito es una letra más. El pie queda en las teclas del momento y dice cómo ver el resto.
func TestQuestionMarkShowsEveryKey(t *testing.T) {
	h := open(t, 100, 40)
	if got := h.screen()[len(h.screen())-2]; strings.TrimSpace(got) != "enter envía · ? ayuda · ctrl+c salir" {
		t.Fatalf("pie en reposo: %q", got)
	}
	h.typeText("?")
	screen := h.model.screen()
	for _, want := range []string{"n_ein   teclas", "// 001  TECLAS", "alt+enter", "salto de línea", "ctrl+o", "/movimiento", "esc cierra"} {
		if !strings.Contains(screen, want) {
			t.Fatalf("falta %q en la ayuda:\n%s", want, screen)
		}
	}
	if h.input() != "" || h.model.editing() {
		t.Fatalf("la ayuda tiene las teclas: entrada %q", h.input())
	}
	h.key(tea.KeyEscape, 0)
	if h.model.help || !h.model.editing() {
		t.Fatal("esc cierra la ayuda")
	}
	h.typeText("qué?")
	if h.input() != "qué?" || h.model.help {
		t.Fatalf("con algo escrito es una letra: %q", h.input())
	}
}

// En una terminal baja la ayuda se desplaza con las flechas y la rueda.
func TestHelpScrolls(t *testing.T) {
	h := open(t, 80, 16)
	h.typeText("?")
	first := strings.Join(h.screen(), "\n")
	if strings.Contains(first, "ctrl+c") && strings.Contains(first, "alt+k") && strings.Contains(first, "/sesiones") {
		t.Fatalf("en 16 filas no cabe todo:\n%s", first)
	}
	for range 40 {
		h.key(tea.KeyDown, 0)
	}
	last := strings.Join(h.screen(), "\n")
	if last == first || !strings.Contains(last, "ctrl+c") {
		t.Fatalf("al bajar se llega al final:\n%s", last)
	}
	h.send(tea.MouseWheelMsg{Button: tea.MouseWheelUp})
	if strings.Join(h.screen(), "\n") == last {
		t.Fatal("la rueda también la desplaza")
	}
}

// alt+k abre la paleta: lo que se puede hacer, con su tecla, filtrable escribiendo. Una acción
// propia se ejecuta; un comando de Pi queda preparado en la entrada, sin enviarse.
func TestThePaletteRunsOrPreparesActions(t *testing.T) {
	h := open(t, 100, 40)
	h.send(commandsMsg{list: someCommands})
	h.key('k', tea.ModAlt)
	screen := h.model.screen()
	for _, want := range []string{"n_ein   acciones", "// 001  ACCIONES", "/modelo", "ocultar o mostrar el carril", "ctrl+b", "/nein:estado", "escribe para filtrar"} {
		if !strings.Contains(screen, want) {
			t.Fatalf("falta %q en la paleta:\n%s", want, screen)
		}
	}
	h.typeText("movim")
	if screen = h.model.screen(); !strings.Contains(screen, "▸ /movimiento") || strings.Contains(screen, "/modelo") {
		t.Fatalf("el filtro deja lo que coincide, con el cursor en ello:\n%s", screen)
	}
	h.model.motion = MotionFull
	h.key(tea.KeyEnter, 0)
	if h.model.picker != nil || h.model.motion != MotionCalm {
		t.Fatalf("la acción propia se ejecuta y la paleta se cierra: abierta %v, nivel %v", h.model.picker != nil, h.model.motion)
	}
	h.key('k', tea.ModAlt)
	h.typeText("estado")
	h.key(tea.KeyEnter, 0)
	if h.input() != "/nein:estado " || len(h.engine.prompts) != 0 || h.model.picker != nil {
		t.Fatalf("el comando de Pi queda preparado: entrada %q, enviados %q", h.input(), h.engine.prompts)
	}
	// Una acción con tecla hace lo mismo que la tecla, y esc cierra sin hacer nada.
	h.model.editor.Reset()
	h.send(tea.WindowSizeMsg{Width: 130, Height: 40})
	h.key('k', tea.ModAlt)
	h.typeText("carril")
	h.key(tea.KeyEnter, 0)
	if !h.model.railHidden {
		t.Fatal("la acción del carril debía ocultarlo")
	}
	h.key('k', tea.ModAlt)
	h.typeText("zzz")
	if !strings.Contains(h.model.screen(), "sin coincidencias") {
		t.Fatalf("sin coincidencias se dice:\n%s", h.model.screen())
	}
	h.key(tea.KeyEnter, 0)
	h.key(tea.KeyEscape, 0)
	if h.model.picker != nil || h.input() != "" {
		t.Fatalf("esc cierra: entrada %q", h.input())
	}
	_ = engine.Started
}
