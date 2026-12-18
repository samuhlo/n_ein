package tui

// =============================================================================
// [UI] SELECCIONAR CON EL RATÓN
// La interfaz pide el ratón para la rueda y los clics, y con eso la terminal
// (o Herdr) deja de seleccionar texto por su cuenta. La selección es propia:
// arrastrar sobre la conversación marca lo elegido y, al soltar, queda copiado
// tal como se ve. Solo coge texto de la conversación o de la vista abierta:
// el carril, que comparte las mismas filas, nunca entra.
// =============================================================================

import (
	"regexp"
	"strings"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
)

// spot es una celda de lo que enseña el sitio de la conversación: la línea, contada desde la
// primera de todo lo que hay y no desde la primera a la vista, y la columna dentro del texto.
type spot struct{ line, column int }

// marking es una selección en curso: empieza donde se pulsó y llega hasta donde está el ratón.
// Dura lo que el arrastre: al soltar se copia y la marca se va, porque una que se quedase
// acabaría señalando otro texto en cuanto la conversación cambiara debajo.
type marking struct {
	from, to spot
	// x, y es la celda de pantalla donde se pulsó: soltar en ella sin moverse es un clic.
	x, y  int
	moved bool
}

// gutter es la barra que la interfaz pone delante del código y de la salida de un recibo. No
// se copia: quien elige esas líneas quiere lo que hay detrás.
var gutter = regexp.MustCompile(`^ *│ ?`)

// shown devuelve lo que ocupa el sitio de la conversación, en rows filas: todas sus líneas y
// cuál es la primera a la vista. Es la misma cuenta que hace screen al pintarlo.
func (m Model) shown(total, rows int) ([]string, int) {
	if open := m.view(); open != nil && !m.asking() && m.gone == nil {
		lines, _ := open.body(m, total, rows)
		return lines, 0
	}
	if m.welcoming() {
		return m.welcome(total, rows), 0
	}
	lines := m.body(total).lines
	if m.gone != nil {
		lines = append(append([]string{}, lines...), m.goneLines(total)...)
		return lines, max(0, len(lines)-rows)
	}
	return lines, max(0, len(lines)-rows-min(m.scroll, max(0, len(lines)-rows)))
}

// spotAt dice qué celda del texto hay bajo la celda de pantalla x, y. Fuera del sitio de la
// conversación no hay ninguna: la cabecera, el pie y el carril no se seleccionan.
func (m Model) spotAt(x, y int) (spot, bool) {
	total, rows := m.total(), m.room()
	row, column := y-2, x-2
	if m.tooSmall() || row < 0 || row >= rows || (m.railShown() && x > 2+total+railGap/2) {
		return spot{}, false
	}
	_, top := m.shown(total, rows)
	return spot{top + row, max(0, column)}, true
}

// span devuelve los dos extremos de la selección en orden de lectura.
func (s marking) span() (spot, spot) {
	first, last := s.from, s.to
	if last.line < first.line || (last.line == first.line && last.column < first.column) {
		first, last = last, first
	}
	return first, last
}

// stretch dice qué columnas de la línea index quedan dentro de la selección: desde start hasta
// antes de end. Una línea de fuera, o una vacía, no tiene ninguna.
func (s marking) stretch(index, width int) (start, end int) {
	first, last := s.span()
	if index < first.line || index > last.line {
		return 0, 0
	}
	start, end = 0, width
	if index == first.line {
		start = min(first.column, width)
	}
	if index == last.line {
		end = min(last.column+1, width)
	}
	return start, end
}

// marked pinta lo elegido de una línea: en vídeo inverso sin color y, con él, como una
// selección de terminal, claro sobre gris.
func (m Model) marked(line string, index int) string {
	if m.marking == nil || !m.marking.moved {
		return line
	}
	width := ansi.StringWidth(line)
	start, end := m.marking.stretch(index, width)
	if end <= start {
		return line
	}
	chosen := ansi.Strip(ansi.Cut(line, start, end))
	if m.p.Color {
		chosen = m.p.Bg(brand.Structure, m.p.Fg(brand.Concrete, chosen))
	} else {
		chosen = "\x1b[7m" + chosen + "\x1b[27m"
	}
	return ansi.Cut(line, 0, start) + chosen + ansi.Cut(line, end, width)
}

// chosen es el texto elegido tal como se ve, una línea por fila y sin espacios de relleno.
func (m Model) chosen() string {
	lines, _ := m.shown(m.total(), m.room())
	first, last := m.marking.span()
	var picked []string
	for index := first.line; index <= last.line && index < len(lines); index++ {
		plain := ansi.Strip(lines[index])
		start, end := m.marking.stretch(index, ansi.StringWidth(plain))
		start = max(start, ansi.StringWidth(gutter.FindString(plain)))
		picked = append(picked, strings.TrimRight(ansi.Cut(plain, start, end), " "))
	}
	return strings.Trim(strings.Join(picked, "\n"), "\n")
}

// press atiende el botón izquierdo al pulsarse. En el carril es un clic; en la conversación
// puede ser el principio de una selección, así que el clic espera a ver si se suelta ahí mismo.
func (m Model) press(x, y int) (Model, tea.Cmd) {
	m.marking = nil
	if m.closing {
		return m, nil
	}
	at, ok := m.spotAt(x, y)
	if !ok {
		return m.click(x, y)
	}
	m.marking = &marking{from: at, to: at, x: x, y: y}
	return m, nil
}

// dragTo lleva la selección hasta la celda x, y. Arrastrar por encima o por debajo del sitio de
// la conversación la desplaza una línea, para elegir más de lo que cabe en pantalla.
func (m Model) dragTo(x, y int) (Model, tea.Cmd) {
	if m.marking == nil {
		return m, nil
	}
	held := *m.marking
	rows := m.room()
	if m.view() == nil && m.gone == nil {
		if y < 2 {
			m.scrollBy(1)
		} else if y >= 2+rows {
			m.scrollBy(-1)
		}
	}
	lines, top := m.shown(m.total(), rows)
	row := min(max(0, y-2), max(0, rows-1))
	held.to = spot{min(top+row, max(0, len(lines)-1)), max(0, x-2)}
	held.moved = held.moved || x != held.x || y != held.y
	m.marking = &held
	return m, nil
}

// release atiende el botón al soltarse: sin haberse movido fue un clic y, tras arrastrar, lo
// elegido se copia.
func (m Model) release(x, y int) (Model, tea.Cmd) {
	if m.marking == nil {
		return m, nil
	}
	if !m.marking.moved {
		m.marking = nil
		return m.click(x, y)
	}
	text := m.chosen()
	m.marking = nil
	next, cmd := m.yank(text, m.w.nothingToCopy)
	return next.(Model), cmd
}
