package tui

import (
	"fmt"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
)

// Dentro de una racha abierta, enter y el clic enseñan la salida de cualquiera de sus recibos, no
// solo la del primero.
func TestAnyReceiptOfAnOpenRunUnfolds(t *testing.T) {
	h := worked(t)
	h.event(engine.Settled{})
	h.key(tea.KeyTab, 0)
	h.key('k', 0)
	h.key('k', 0)
	h.key(tea.KeyEnter, 0)
	h.key('j', 0)
	h.key(tea.KeyEnter, 0)
	if got := h.conversation(); !strings.Contains(got, "✓ lee       ui_test.go  · 1 línea\n  │ x") {
		t.Fatalf("enter en el segundo recibo de la racha abierta debía enseñar su salida:\n%s", got)
	}
	h.key(tea.KeyEnter, 0)
	row, column := rowOf(h, "✓ edita     ui.go")
	h.click(row, column+2)
	if got := h.conversation(); !strings.Contains(got, "✓ edita     ui.go  · editado\n  │ ok") || strings.Count(got, "│") != 1 {
		t.Fatalf("el clic en el tercero debía enseñar la suya y solo esa:\n%s", got)
	}
	// Un recibo con su salida abierta no entra en una racha; guardada, ← la pliega entera desde
	// cualquiera de ellos.
	h.click(row, column+2)
	h.key(tea.KeyLeft, 0)
	if got := h.conversation(); !strings.Contains(got, "herramientas   ") {
		t.Fatalf("← debía plegarla:\n%s", got)
	}
}

// De una racha plegada se copia lo que se ve de ella, no la salida de su primer recibo.
func TestAFoldedRunCopiesWhatItShows(t *testing.T) {
	h := worked(t)
	sent := copied(h)
	h.event(engine.Settled{})
	h.key(tea.KeyTab, 0)
	h.key('k', 0)
	h.key('k', 0)
	h.key('y', 0)
	if len(*sent) != 1 || !strings.HasPrefix((*sent)[0], "✓ 5 herramientas") {
		t.Fatalf("copiado de la racha plegada: %q", *sent)
	}
}

// El foco no se pierde cuando el recibo elegido queda dentro de una racha que se pliega al cerrar
// el turno: pasa a la racha.
func TestTheFocusFollowsAReceiptIntoItsFold(t *testing.T) {
	h := open(t, 72, 30)
	h.typeText("mira")
	h.key(tea.KeyEnter, 0)
	for _, id := range []string{"a", "b", "c", "d"} {
		h.tool(id, "read", map[string]any{"path": id + ".go"}, "x", 0, false)
	}
	h.key(tea.KeyTab, 0)
	h.key('k', 0)
	h.event(engine.Settled{})
	if line := h.screen()[4]; !strings.HasPrefix(line, "▸ ✓ 4 herramientas") {
		t.Fatalf("la racha debía quedar con el foco: %q\n%s", line, strings.Join(h.screen(), "\n"))
	}
	// Las teclas siguen desde la racha: enter la abre con el foco en su primer recibo.
	h.key(tea.KeyEnter, 0)
	if line := h.screen()[4]; !h.model.focus || !strings.HasPrefix(line, "▸ ✓ lee       a.go") {
		t.Fatalf("enter abre la racha que lleva el foco: %q", line)
	}
}

// Un aviso pasajero tampoco desborda una terminal estrecha con una vista abierta.
func TestAToastFitsNarrowViews(t *testing.T) {
	for name, prepare := range map[string]func(h *harness){
		"cambios": func(h *harness) { h.key(tea.KeyTab, 0) },
		"ayuda":   func(h *harness) { h.typeText("?") },
		"buscar":  func(h *harness) { h.key('f', tea.ModCtrl) },
		"paleta":  func(h *harness) { h.key('k', tea.ModAlt) },
	} {
		h := changing(t, 120, 34)
		h.key(tea.KeyEscape, 0)
		prepare(h)
		h.model.say("info", strings.Repeat("aviso largo ", 8))
		for _, width := range []int{120, 80, 44, 40} {
			h.send(tea.WindowSizeMsg{Width: width, Height: 30})
			for row, line := range h.screen() {
				if got := ansi.StringWidth(line); got > width {
					t.Errorf("%s a %d columnas: línea %d de %d: %q", name, width, row, got, line)
				}
			}
		}
	}
}

// Lo que sale hacia la terminal cuando nadie lo sustituye: copiar es la orden de portapapeles de
// Bubble Tea (OSC 52) y avisar, la secuencia OSC 9 con el texto.
func TestTheTerminalGetsOSC52AndOSC9(t *testing.T) {
	h := open(t, 72, 24)
	if got := h.model.copy("texto")(); fmt.Sprintf("%T %v", got, got) != "tea.setClipboardMsg texto" {
		t.Fatalf("copiar: %T %v", got, got)
	}
	raw, ok := h.model.notify("n_ein · proyecto: ein ha terminado")().(tea.RawMsg)
	if !ok || raw.Msg != "\x1b]9;n_ein · proyecto: ein ha terminado\x07" {
		t.Fatalf("avisar: %#v", raw)
	}
}

// La línea que lleva el foco tiene una sola banda, también si es un encargo, que ya traía la suya.
func TestTheFocusBandIsNotBrokenByThePromptBand(t *testing.T) {
	h := turns(t)
	h.model.p = brand.Painter{Color: true}
	h.model.painted.clear()
	h.key('f', tea.ModCtrl)
	h.typeText("encargo 3")
	focus := strings.SplitN((brand.Painter{Color: true}).Bg(brand.FocusBand, "\x00"), "\x00", 2)[0]
	for _, line := range h.screen() {
		if !strings.Contains(ansi.Strip(line), "▸ ▏ encargo 3") {
			continue
		}
		if !strings.HasPrefix(line, focus) || strings.Count(line, "\x1b[48;") != 1 || !strings.HasSuffix(line, "\x1b[49m") || strings.Count(line, "\x1b[49m") != 1 {
			t.Fatalf("la banda del foco debía cubrir la línea entera, sola: %q", line)
		}
		return
	}
	t.Fatalf("no está la coincidencia:\n%s", strings.Join(h.screen(), "\n"))
}
