package tui

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
)

// Antes del primer encargo la sesión enseña la marca, ya asentada, y las teclas que no se
// adivinan. Con el primer encargo desaparece.
func TestAnEmptySessionShowsTheBrandAndItsKeys(t *testing.T) {
	h := open(t, 72, 24)
	var want []string
	for _, line := range (brand.Painter{}).Large(brand.IntroSeconds) {
		if line != "" {
			line = "  " + line
		}
		want = append(want, line)
	}
	want = append(want,
		"",
		"  /        comandos, skills y plantillas",
		"  @        un fichero del proyecto",
		"  ctrl+t   ver u ocultar el razonamiento",
		"  ctrl+o   desplegar la salida de las herramientas",
	)
	if got := strings.Join(h.screen()[2:2+len(want)], "\n"); got != strings.Join(want, "\n") {
		t.Fatalf("sesión vacía:\n%s\n\nesperada:\n%s", got, strings.Join(want, "\n"))
	}
	h.typeText("hola")
	h.key(tea.KeyEnter, 0)
	if screen := h.model.screen(); strings.Contains(screen, "comandos, skills") || !strings.Contains(screen, "▏ hola") {
		t.Fatalf("con un encargo la bienvenida se va:\n%s", screen)
	}
	// Una conversación nueva vuelve a enseñarla.
	h.event(engine.Settled{})
	h.send(freshMsg{fresh: true})
	if !strings.Contains(h.model.screen(), "comandos, skills") {
		t.Fatalf("tras /nuevo:\n%s", h.model.screen())
	}
}

// Sin alto para la marca quedan las teclas; sin alto para ellas, nada. Una terminal estrecha
// tampoco pinta una marca que no le cabe.
func TestTheWelcomeYieldsToASmallTerminal(t *testing.T) {
	for _, c := range []struct {
		width, height int
		brand, keys   bool
	}{{72, 24, true, true}, {72, 16, false, true}, {72, 11, false, false}, {42, 24, false, true}} {
		h := open(t, c.width, c.height)
		screen := h.model.screen()
		if got := strings.Contains(screen, "▀▀▀▀▀"); got != c.brand {
			t.Errorf("%d×%d: marca %v\n%s", c.width, c.height, got, screen)
		}
		if got := strings.Contains(screen, "un fichero del proyecto"); got != c.keys {
			t.Errorf("%d×%d: teclas %v\n%s", c.width, c.height, got, screen)
		}
		if lines := h.screen(); len(lines) != c.height {
			t.Errorf("%d×%d: %d líneas", c.width, c.height, len(lines))
		}
	}
}

// Al reanudar, la bienvenida espera a saber si hay historia: no asoma un instante antes de ella.
func TestAResumedSessionDoesNotFlashTheWelcome(t *testing.T) {
	h := open(t, 72, 24)
	h.model.options.Resumed = true
	if strings.Contains(h.model.screen(), "comandos, skills") {
		t.Fatalf("antes de la historia:\n%s", h.model.screen())
	}
	h.send(historyMsg{})
	if !strings.Contains(h.model.screen(), "comandos, skills") {
		t.Fatalf("una sesión reanudada sin historia es una sesión vacía:\n%s", h.model.screen())
	}
	h.send(historyMsg{events: []engine.Event{engine.UserMessage{Text: "hola"}}})
	if screen := h.model.screen(); strings.Contains(screen, "comandos, skills") || !strings.Contains(screen, "▏ hola") {
		t.Fatalf("con historia:\n%s", screen)
	}
}
