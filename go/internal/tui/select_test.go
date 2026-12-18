package tui

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/engine"
)

func (h *harness) press(row, column int) {
	h.send(tea.MouseClickMsg{X: column, Y: row, Button: tea.MouseLeft})
}

func (h *harness) drag(row, column int) {
	h.send(tea.MouseMotionMsg{X: column, Y: row, Button: tea.MouseLeft})
}

func (h *harness) release(row, column int) {
	h.send(tea.MouseReleaseMsg{X: column, Y: row})
}

// Arrastrar con el ratón sobre la conversación marca el texto y, al soltar, queda copiado tal
// como se ve: sin el margen, y sin la barra de un bloque de código.
func TestDraggingOverTheConversationCopiesWhatIsSeen(t *testing.T) {
	h, sent := talked(t)
	from, column := rowOf(h, "parto así:")
	to, end := rowOf(h, "func a() {}")
	h.press(from, column)
	h.drag(to, end+len("func a() {}")-1)
	// Lo elegido se ve marcado mientras se arrastra, y nada se copia hasta soltar.
	if screen := h.model.screen(); !strings.Contains(screen, "\x1b[7mparto así:\x1b[27m") || !strings.Contains(screen, "\x1b[7m│ func a() {}\x1b[27m") {
		t.Fatalf("falta marcar lo elegido:\n%q", screen)
	}
	if len(*sent) != 0 {
		t.Fatalf("copiado antes de soltar: %q", *sent)
	}
	h.release(to, end+len("func a() {}")-1)
	if len(*sent) != 1 || (*sent)[0] != "parto así:\n\n┌─ go\nfunc a() {}" {
		t.Fatalf("copiado: %q", *sent)
	}
	if !strings.Contains(h.model.screen(), "copiado · 4 líneas") {
		t.Fatalf("falta decir que se copió:\n%s", h.model.screen())
	}
	// Arrastrar hacia atrás elige lo mismo.
	h.press(to, end+len("func a() {}")-1)
	h.drag(from, column)
	h.release(from, column)
	if len(*sent) != 2 || (*sent)[1] != (*sent)[0] {
		t.Fatalf("hacia atrás: %q", *sent)
	}
	// Al soltar la marca se va: lo que queda es el aviso. Una marca que se quedase acabaría
	// señalando otro texto en cuanto la conversación cambiara debajo.
	if strings.Contains(h.model.screen(), "\x1b[7m") {
		t.Fatalf("la marca debía irse al soltar")
	}
	// Una tecla a medio arrastre lo abandona sin copiar, y no pierde su efecto.
	h.press(from, column)
	h.drag(to, end)
	h.typeText("x")
	h.release(to, end)
	if strings.Contains(h.model.screen(), "\x1b[7m") || h.input() != "x" || len(*sent) != 2 {
		t.Fatalf("la tecla debía abandonar la selección y escribirse: %q, copiado %q", h.input(), *sent)
	}
}

// Una sola línea se corta por sus dos extremos, y pasarse del final del texto no añade nada.
func TestDraggingWithinALineCopiesThatStretch(t *testing.T) {
	h, sent := talked(t)
	row, column := rowOf(h, "go test ./...")
	h.press(row, column+3)
	h.drag(row, column+6)
	h.release(row, column+6)
	if len(*sent) != 1 || (*sent)[0] != "test" {
		t.Fatalf("copiado: %q", *sent)
	}
	h.press(row, column)
	h.drag(row, 70)
	h.release(row, 70)
	if len(*sent) != 2 || (*sent)[1] != "go test ./..." {
		t.Fatalf("hasta el final: %q", *sent)
	}
}

// Pulsar y soltar en el mismo sitio sigue siendo un clic: abre el recibo y no copia nada.
func TestAClickWithoutDraggingIsStillAClick(t *testing.T) {
	h, sent := talked(t)
	row, column := rowOf(h, "✓ ejecuta")
	h.press(row, column+2)
	if strings.Contains(h.conversation(), "│ sin avisos") {
		t.Fatalf("el clic actúa al soltar, no al pulsar:\n%s", h.conversation())
	}
	h.release(row, column+2)
	if !strings.Contains(h.conversation(), "│ sin avisos") || len(*sent) != 0 || strings.Contains(h.model.screen(), "\x1b[7m") {
		t.Fatalf("el recibo debía abrirse sin copiar: %q\n%s", *sent, h.conversation())
	}
}

// Con el carril a la vista la selección es solo de la conversación: una línea entera no se lleva
// lo que hay a su derecha, y pulsar en el carril no empieza ninguna.
func TestSelectingNeverTakesTheRail(t *testing.T) {
	h := wide(t, 120, 34, surveyed)
	sent := copied(h)
	h.typeText("que parta en dos líneas")
	h.key(tea.KeyEnter, 0)
	h.event(engine.TextDelta{Text: "Hecho en dos líneas."}, engine.MessageDone{Stop: "stop", Blocks: []engine.Block{{Text: "Hecho en dos líneas."}}}, engine.Settled{})
	first, _ := rowOf(h, "▏ que parta")
	last, column := rowOf(h, "Hecho en dos líneas.")
	h.press(first, 2)
	h.drag(last, 119)
	h.release(last, 119)
	if len(*sent) != 1 || (*sent)[0] != "▏ que parta en dos líneas\n\nHecho en dos líneas." {
		t.Fatalf("copiado: %q", *sent)
	}
	rail, at := rowOf(h, "el aviso de versión nueva cabe")
	h.press(rail, at+2)
	h.drag(rail, at+12)
	h.release(rail, at+12)
	if len(*sent) != 1 || strings.Contains(h.model.screen(), "\x1b[7m") {
		t.Fatalf("el carril no se selecciona: %q", *sent)
	}
	_ = column
}

// Lo que se copia es lo que hay bajo el ratón también con la conversación desplazada, y
// arrastrar fuera por arriba la desplaza para seguir eligiendo.
func TestSelectingFollowsTheScroll(t *testing.T) {
	h := open(t, 72, 24)
	sent := copied(h)
	tall(h)
	h.key(tea.KeyPgUp, 0)
	lines := h.screen()
	want := strings.TrimSpace(lines[4]) + "\n" + strings.TrimSpace(lines[5])
	h.press(4, 2)
	h.drag(5, 60)
	h.release(5, 60)
	if len(*sent) != 1 || (*sent)[0] != want || !strings.HasPrefix(want, "· aviso ") {
		t.Fatalf("copiado %q, en pantalla %q", *sent, want)
	}
	h.press(3, 2)
	before := h.model.scroll
	h.drag(0, 2)
	h.drag(0, 3)
	if h.model.scroll != before+2 {
		t.Fatalf("arrastrar por encima debía subir dos líneas: %d → %d", before, h.model.scroll)
	}
	h.release(0, 3)
	// Desde donde se pulsó, en la línea del aviso 39, hasta la segunda celda de la que asomó arriba.
	if len(*sent) != 2 || (*sent)[1] != " aviso 36\n· aviso 37\n· aviso 38\n·" {
		t.Fatalf("la selección debía crecer con lo que asoma: %q", *sent)
	}
}

// En una vista se copia de ella, y de una sesión caída, la causa.
func TestSelectingInAViewAndInAFallenSession(t *testing.T) {
	h := open(t, 100, 40)
	sent := copied(h)
	h.typeText("?")
	row, column := rowOf(h, "alt+k")
	h.press(row, column)
	h.drag(row, column+4)
	h.release(row, column+4)
	if len(*sent) != 1 || (*sent)[0] != "alt+k" {
		t.Fatalf("de la ayuda: %q", *sent)
	}
	h.key(tea.KeyEscape, 0)
	h.event(engine.Exited{Err: errors.New("pi terminó: exit status 3")})
	row, column = rowOf(h, "pi terminó")
	h.press(row, column)
	h.drag(row, 70)
	h.release(row, 70)
	if len(*sent) != 2 || (*sent)[1] != "pi terminó: exit status 3" {
		t.Fatalf("de la causa: %q", *sent)
	}
}

// Donde la terminal no deja pasar su portapapeles, lo elegido va al fichero como lo demás.
func TestSelectingCopiesToTheFileWhenAsked(t *testing.T) {
	h, _ := talked(t)
	h.model.options.CopyTo = filepath.Join(t.TempDir(), "copiado.txt")
	h.model.copy = clipboard(h.model.options)
	row, column := rowOf(h, "Listo.")
	h.press(row, column)
	h.drag(row, column+5)
	h.release(row, column+5)
	if data, err := os.ReadFile(h.model.options.CopyTo); err != nil || string(data) != "Listo.\n" {
		t.Fatalf("fichero: %q, %v", data, err)
	}
}
