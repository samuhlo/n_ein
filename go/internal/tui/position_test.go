package tui

import (
	"fmt"
	"regexp"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/engine"
)

// tall deja una conversación de sesenta líneas, más alta que cualquier pantalla de estos tests.
func tall(h *harness) {
	for index := range 60 {
		h.event(engine.Notice{Level: "info", Text: fmt.Sprint("aviso ", index)})
	}
}

var thumbAtEdge = regexp.MustCompile(`(?m) *┃$`)

// unbarred es la pantalla sin la barra de posición del borde, para los tests que miran qué
// líneas van seguidas.
func unbarred(screen string) string {
	return thumbAtEdge.ReplaceAllString(screen, "")
}

// thumb dice qué filas de la pantalla llevan el tramo grueso de la barra de posición y en qué
// columna.
func thumb(h *harness) (rows []int, column int) {
	for row, line := range h.screen() {
		if at := strings.Index(line, "┃"); at >= 0 {
			rows, column = append(rows, row), ansi.StringWidth(line[:at])
		}
	}
	return rows, column
}

// Al desplazarse se ve por dónde se va: la regla que separa el carril engorda en el tramo que
// ocupa lo que hay en pantalla.
func TestTheRailRuleShowsWhereYouAre(t *testing.T) {
	h := wide(t, 120, 34, surveyed)
	if rows, _ := thumb(h); len(rows) != 0 {
		t.Fatalf("una conversación que cabe no lleva barra: filas %v", rows)
	}
	tall(h)
	room := h.model.room()
	want := room * room / 60
	rows, column := thumb(h)
	// Al final, el tramo acaba en la última fila de la conversación; la regla está en la columna 83.
	if len(rows) != want || rows[len(rows)-1] != 2+room-1 || column != 83 {
		t.Fatalf("al final: filas %v en la columna %d, con sitio para %d y tramo de %d", rows, column, room, want)
	}
	h.key(tea.KeyHome, 0)
	if rows, _ := thumb(h); len(rows) != want || rows[0] != 2 {
		t.Fatalf("al principio: filas %v", rows)
	}
	h.key(tea.KeyPgDown, 0)
	if rows, _ := thumb(h); rows[0] <= 2 || rows[len(rows)-1] >= 2+room-1 {
		t.Fatalf("a medio camino: filas %v", rows)
	}
	// Las demás filas conservan la regla fina.
	if line := h.screen()[2+room-1]; !strings.Contains(line, "│") {
		t.Fatalf("la regla fina debía seguir: %q", line)
	}
}

// Sin carril, la barra va en la última columna y no hace más ancha ninguna línea.
func TestWithoutTheRailThePositionSitsAtTheEdge(t *testing.T) {
	h := open(t, 80, 28)
	tall(h)
	rows, column := thumb(h)
	if len(rows) == 0 || column != 79 {
		t.Fatalf("filas %v en la columna %d", rows, column)
	}
	for _, line := range h.screen() {
		if width := ansi.StringWidth(line); width > 80 {
			t.Fatalf("línea de %d: %q", width, line)
		}
	}
	// La vista de cambios y el panel de modelos no son la conversación: no la llevan.
	h.model.rail.changes = []change{{path: "a.go", added: 1}}
	h.key(tea.KeyTab, 0)
	if rows, _ := thumb(h); !h.model.changes || len(rows) != 0 {
		t.Fatalf("en cambios (%v): filas %v", h.model.changes, rows)
	}
}

// En una terminal estrecha las teclas del pie ceden enteras, por el final: ninguna queda a medias.
func TestFootKeysDropWholeWhenNarrow(t *testing.T) {
	h := open(t, 120, 24)
	h.typeText("hola")
	h.key(tea.KeyEnter, 0)
	h.event(toolEvents("a", "read", map[string]any{"path": "a.go"}, nil, "x")...)
	keys := func() string {
		lines := h.screen()
		return strings.TrimSpace(lines[len(lines)-2])
	}
	if got := keys(); got != "enter encola · esc interrumpe · tab recibos · ctrl+b carril · ctrl+c salir" {
		t.Fatalf("ancho: %q", got)
	}
	for width, want := range map[int]string{
		64: "enter encola · esc interrumpe · tab recibos · ctrl+c salir",
		60: "enter encola · esc interrumpe · tab recibos",
		50: "enter encola · esc interrumpe · tab recibos",
		40: "enter encola · esc interrumpe",
	} {
		h.send(tea.WindowSizeMsg{Width: width, Height: 24})
		if got := keys(); got != want {
			t.Errorf("a %d columnas: %q", width, got)
		}
	}
}
