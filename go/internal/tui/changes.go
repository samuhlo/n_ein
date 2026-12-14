package tui

// =============================================================================
// [UI] VISTA DE CAMBIOS
// El diff de un fichero ocupa el sitio de la conversación, que sigue debajo.
// Se elige fichero con j/k (el carril lo marca), línea con las flechas, y desde
// ahí se abre el editor en esa línea o se lleva la línea al borrador para
// comentársela a ein. Se vuelve a cargar cuando una herramienta toca el árbol.
// =============================================================================

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
	"n_ein/internal/difftext"
	"n_ein/internal/termtext"
)

// newFileLimit acota las líneas que se enseñan de un fichero nuevo.
const newFileLimit = 2000

type diffMsg struct {
	path string
	rows []difftext.Row
}

type editedMsg struct{ err error }

// gitDiff saca las filas de un fichero: su diff frente a HEAD o, si es nuevo, su contenido.
func gitDiff(project, path string) []difftext.Row {
	out, _ := exec.Command("git", "-C", project, "diff", "HEAD", "--no-color", "--unified=3", "--", path).Output()
	rows := difftext.Parse(string(out))
	if len(rows) == 0 {
		data, err := os.ReadFile(filepath.Join(project, path))
		if err != nil {
			return nil
		}
		rows = difftext.Added(string(data))
		if len(rows) > newFileLimit {
			rows = rows[:newFileLimit]
		}
	}
	// El contenido de un fichero es texto ajeno, como la salida de una herramienta.
	for index := range rows {
		rows[index].Text = termtext.Clean(rows[index].Text)
	}
	return rows
}

func (m Model) loadDiff() tea.Cmd {
	if m.picked >= len(m.rail.changes) {
		return nil
	}
	path, load := m.rail.changes[m.picked].path, m.diff
	return func() tea.Msg { return diffMsg{path, load(path)} }
}

// firstLine es la primera fila que no es cabecera de bloque, desde from y en el sentido step.
func firstLine(rows []difftext.Row, from, step int) (int, bool) {
	for index := from; index >= 0 && index < len(rows); index += step {
		if rows[index].Kind != "hunk" {
			return index, true
		}
	}
	return 0, false
}

func (m Model) openChanges() (Model, tea.Cmd) {
	m.changes, m.focus = true, false
	m.picked = min(m.picked, len(m.rail.changes)-1)
	m.diffRows, m.line, m.diffTop = nil, 0, 0
	return m, m.loadDiff()
}

// moveLine lleva el cursor del diff a la línea siguiente o anterior, saltando las cabeceras de bloque.
func (m *Model) moveLine(step int) {
	if next, ok := firstLine(m.diffRows, m.line+step, step); ok {
		m.line = next
	}
}

func (m Model) changesKey(value string) (tea.Model, tea.Cmd) {
	move := m.moveLine
	switch value {
	case "esc":
		m.changes = false
	case "j", "k":
		step := 1
		if value == "k" {
			step = -1
		}
		if next := m.picked + step; next >= 0 && next < len(m.rail.changes) {
			m.picked = next
			m.diffRows, m.line, m.diffTop = nil, 0, 0
			return m, m.loadDiff()
		}
	case "down":
		move(1)
	case "up":
		move(-1)
	case "pgdown":
		for range max(1, m.diffRoom()/2) {
			move(1)
		}
	case "pgup":
		for range max(1, m.diffRoom()/2) {
			move(-1)
		}
	case "c":
		if m.line < len(m.diffRows) && m.diffRows[m.line].Kind != "hunk" {
			row := m.diffRows[m.line]
			quote := fmt.Sprintf("%s:%d", m.diffPath, row.Line())
			if text := strings.TrimSpace(row.Text); text != "" {
				quote += " `" + text + "`"
			}
			quote += "\n"
			if draft := m.editor.Value(); draft != "" && !strings.HasSuffix(draft, "\n") {
				quote = "\n" + quote
			}
			m.editor.MoveToEnd()
			m.editor.InsertString(quote)
			m.changes = false
		}
	case "enter":
		if cmd := m.editorCommand(); cmd != nil {
			return m, tea.ExecProcess(cmd, func(err error) tea.Msg { return editedMsg{err} })
		}
	}
	return m, nil
}

// editorCommand abre el fichero elegido en la línea del cursor, con VISUAL, EDITOR o vi.
func (m Model) editorCommand() *exec.Cmd {
	if m.diffPath == "" {
		return nil
	}
	editor := strings.Fields(os.Getenv("VISUAL"))
	if len(editor) == 0 {
		editor = strings.Fields(os.Getenv("EDITOR"))
	}
	if len(editor) == 0 {
		editor = []string{"vi"}
	}
	line := 1
	if m.line < len(m.diffRows) {
		line = max(1, m.diffRows[m.line].Line())
	}
	return exec.Command(editor[0], append(editor[1:], fmt.Sprintf("+%d", line), filepath.Join(m.options.Project, m.diffPath))...)
}

// diffRoom es el alto que le queda al diff bajo la cabecera del fichero.
func (m Model) diffRoom() int {
	height := m.height
	if height <= 0 {
		height = 24
	}
	return max(1, height-2-7-2)
}

// changesBody pinta la cabecera del fichero y la ventana del diff que contiene el cursor.
// Devuelve también la línea marcada, o -1.
func (m Model) changesBody(width, rows int) ([]string, int) {
	p := m.p
	if m.picked >= len(m.rail.changes) {
		return []string{p.Fg(brand.Faint, m.w.railNoChanges)}, -1
	}
	file := m.rail.changes[m.picked]
	head := p.Bold(p.Fg(brand.Concrete, ansi.Truncate(file.path, max(8, width-24), "…")))
	if file.added > 0 {
		head += p.Fg(brand.Added, fmt.Sprintf("   +%d", file.added))
	}
	if file.removed > 0 {
		lead := " "
		if file.added == 0 {
			lead = "   "
		}
		head += p.Fg(brand.Removed, fmt.Sprintf("%s−%d", lead, file.removed))
	}
	head += p.Fg(brand.Faint, "   "+m.w.position(m.picked+1, len(m.rail.changes)))
	lines := []string{head, ""}
	room := max(1, rows-len(lines))
	top := m.diffTop
	switch {
	case m.line < top+1:
		// La cabecera de bloque que precede a la línea se ve con ella.
		top = max(0, m.line-1)
	case m.line >= top+room:
		top = m.line - room + 1
	}
	top = max(0, min(top, len(m.diffRows)-room))
	marked := -1
	for index := top; index < min(len(m.diffRows), top+room); index++ {
		if index == m.line && m.diffRows[index].Kind != "hunk" {
			marked = len(lines)
		}
		lines = append(lines, difftext.RenderNarrow(p, m.diffRows[index], width))
	}
	return lines, marked
}
