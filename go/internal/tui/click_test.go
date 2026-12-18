package tui

import (
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/engine"
)

// rowOf es la fila de pantalla que lleva ese texto y la columna donde empieza.
func rowOf(h *harness, text string) (row, column int) {
	for at, line := range h.screen() {
		if col := strings.Index(line, text); col >= 0 {
			return at, len([]rune(line[:col]))
		}
	}
	h.t.Fatalf("no está %q en:\n%s", text, strings.Join(h.screen(), "\n"))
	return 0, 0
}

// click pulsa y suelta en la misma celda.
func (h *harness) click(row, column int) {
	h.send(tea.MouseClickMsg{X: column, Y: row, Button: tea.MouseLeft})
	h.send(tea.MouseReleaseMsg{X: column, Y: row})
}

// Un clic en un recibo hace lo que enter con el foco en él: enseña su salida o abre su racha.
// En cualquier otro sitio de la conversación no hace nada.
func TestClickingAReceiptUnfoldsIt(t *testing.T) {
	h := worked(t)
	h.event(engine.Settled{})
	row, column := rowOf(h, "✓ 5 herramientas")
	h.click(row, column+4)
	if got := h.conversation(); strings.Contains(got, "5 herramientas  ") || strings.Count(got, "✓ lee") != 2 {
		t.Fatalf("la racha debía abrirse:\n%s", got)
	}
	row, column = rowOf(h, "✓ lee       ui.go")
	h.click(row, column+2)
	if got := h.conversation(); !strings.Contains(got, "✓ lee       ui.go  · 2 líneas\n  │ x\n  │ y") {
		t.Fatalf("el recibo debía enseñar su salida:\n%s", got)
	}
	h.click(row, column+2)
	if got := h.conversation(); strings.Contains(got, "│ x") {
		t.Fatalf("otro clic la guarda:\n%s", got)
	}
	before := h.conversation()
	row, column = rowOf(h, "▏ arregla el aviso")
	h.click(row, column+3)
	h.send(tea.MouseClickMsg{X: column + 3, Y: row, Button: tea.MouseRight})
	if h.conversation() != before || h.model.focus {
		t.Fatal("un clic en el encargo, o con otro botón, no cambia nada")
	}
}

// Un clic en un fichero del carril abre su diff, como elegirlo en la vista de cambios.
func TestClickingARailFileOpensItsDiff(t *testing.T) {
	h := wide(t, 120, 34, surveyed)
	row, column := rowOf(h, "go/cmd/n-ein/ui_test.go")
	h.click(row, column+3)
	if !h.model.changes || h.model.picked != 1 {
		t.Fatalf("debía abrir los cambios en el segundo fichero: abierto %v, elegido %d", h.model.changes, h.model.picked)
	}
	row, column = rowOf(h, "go/cmd/n-ein/ui.go ")
	h.click(row, column+3)
	if !h.model.changes || h.model.picked != 0 {
		t.Fatalf("con la vista abierta, otro clic cambia de fichero: elegido %d", h.model.picked)
	}
	// Un clic en otra fila del carril no abre nada, y con una pregunta abierta los clics no cuentan.
	fresh := wide(t, 120, 34, surveyed)
	row, column = rowOf(fresh, "T3 partir el aviso")
	fresh.click(row, column)
	fresh.ask(engine.Question{ID: "q", Method: engine.AskSelect, Title: "¿Cuál?", Options: []string{"uno", "dos"}})
	row, column = rowOf(fresh, "go/cmd/n-ein/ui_test.go")
	fresh.click(row, column+3)
	if fresh.model.changes {
		t.Fatal("no debía abrirse la vista de cambios")
	}
}

// Salir pide dos ctrl+c: el primero guarda el borrador en el historial o avisa, y el segundo
// sale si llega antes de dos segundos. /salir y ctrl+d con la entrada vacía salen a la primera.
func TestLeavingTakesTwoCtrlC(t *testing.T) {
	h := open(t, 72, 24)
	h.typeText("un borrador a medias")
	h.key('c', tea.ModCtrl)
	if h.quit || h.model.closing || h.input() != "" || !strings.Contains(h.model.screen(), "borrador guardado · ctrl+p lo recupera") {
		t.Fatalf("el primero vacía el borrador y lo dice: saliendo %v, entrada %q\n%s", h.model.closing, h.input(), h.model.screen())
	}
	h.key('p', tea.ModCtrl)
	if h.input() != "un borrador a medias" {
		t.Fatalf("el borrador debía volver con ctrl+p: %q", h.input())
	}
	h.key('u', tea.ModCtrl)
	h.key('c', tea.ModCtrl)
	if h.model.closing || !strings.Contains(h.model.screen(), "ctrl+c otra vez para salir") {
		t.Fatalf("con la entrada vacía avisa:\n%s", h.model.screen())
	}
	// Pasados dos segundos el aviso caduca: hay que volver a empezar.
	h.now = h.now.Add(3 * time.Second)
	h.key('c', tea.ModCtrl)
	if h.model.closing {
		t.Fatal("un ctrl+c tardío no sale")
	}
	h.now = h.now.Add(time.Second)
	h.key('c', tea.ModCtrl)
	if !h.model.closing || h.engine.closed != 1 {
		t.Fatalf("el segundo sale y cierra el motor: saliendo %v, cierres %d", h.model.closing, h.engine.closed)
	}
}

func TestQuitCommandAndCtrlDLeaveAtOnce(t *testing.T) {
	h := open(t, 72, 24)
	h.typeText("/salir")
	h.key(tea.KeyEnter, 0)
	if !h.model.closing {
		t.Fatal("/salir sale a la primera")
	}
	h = open(t, 72, 24)
	h.key('d', tea.ModCtrl)
	if !h.model.closing {
		t.Fatal("ctrl+d con la entrada vacía sale a la primera")
	}
	h = open(t, 72, 24)
	h.typeText("algo")
	h.key('d', tea.ModCtrl)
	if h.model.closing {
		t.Fatal("ctrl+d con algo escrito no sale")
	}
}
