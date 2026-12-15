package tui

// =============================================================================
// [UI] AYUDA Y LISTAS
// Dos vistas sobre la conversación. La ayuda (`?` con la entrada vacía) enseña
// todas las teclas, para que el pie no tenga que llevarlas. La lista filtrable
// (`alt+k`) es la paleta de acciones y, con otros datos, el selector de
// sesiones: se escribe para estrecharla y enter elige.
// =============================================================================

import (
	"strings"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
)

// helpKeyWidth es el ancho de la columna de teclas de la ayuda.
const helpKeyWidth = 30

// helpLines son todas las líneas de la ayuda, sin recortar.
func (m Model) helpLines(width int) []string {
	p := m.p
	lines := []string{p.Heading(1, m.w.helpHeading)}
	keys := min(helpKeyWidth, max(8, width/2))
	for _, group := range m.w.help {
		lines = append(lines, "", p.Fg(brand.Faint, group.title))
		for _, row := range group.rows {
			key := ansi.Truncate(row[0], keys-2, "…")
			lines = append(lines, p.Fg(brand.Concrete, key)+strings.Repeat(" ", keys-ansi.StringWidth(key))+
				p.Fg(brand.Muted, ansi.Truncate(row[1], max(1, width-keys), "…")))
		}
	}
	return lines
}

type helpLayer struct{}

func (helpLayer) title(m Model) string { return m.w.helpTitle }
func (helpLayer) paste(*Model, string) {}

func (helpLayer) body(m Model, total, rows int) ([]string, int) {
	lines := m.helpLines(total)
	top := max(0, min(m.helpTop, len(lines)-rows))
	return lines[top:min(len(lines), top+max(0, rows))], -1
}

// scroll desplaza la ayuda sin pasar de su final: lo que cabe depende del alto que quede.
func (helpLayer) scroll(m Model, by int) Model {
	most := max(0, len(m.helpLines(m.total()))-m.room())
	m.helpTop = max(0, min(m.helpTop+by, most))
	return m
}

func (l helpLayer) key(m Model, key tea.KeyPressMsg) (tea.Model, tea.Cmd) {
	switch key.String() {
	case "esc", "?", "q", "f1":
		m.help, m.helpTop = false, 0
	case "down", "j":
		m = l.scroll(m, 1)
	case "up", "k":
		m = l.scroll(m, -1)
	case "pgdown", "space":
		m = l.scroll(m, max(1, m.room()/2))
	case "pgup":
		m = l.scroll(m, -max(1, m.room()/2))
	}
	return m, nil
}

func (l helpLayer) wheel(m Model, step int) (Model, tea.Cmd) {
	return l.scroll(m, step*wheelLines), nil
}

func (helpLayer) foot(m Model, total, across, _ int) ([]string, int) {
	p := m.p
	return []string{
		ansi.Truncate(m.workingLine(), total, "…"), "", p.Fg(brand.Structure, strings.Repeat("─", total)),
		"  " + p.Fg(brand.Faint, ansi.Truncate(m.w.helpHint, max(1, total-2), "…")), "",
		p.Fg(brand.Faint, fitKeys(m.w.keysHelp, across)), "",
	}, 3
}

// ----------------------------------------------------------------------------
// LISTA FILTRABLE
// ----------------------------------------------------------------------------

// pick es una fila de la lista: lo que se ve y lo que hace al elegirla.
type pick struct {
	label, note string
	// kind dice qué es («own», «key», «help», «pi», «session») y value, con qué se ejecuta.
	kind, value string
}

// picker es la lista abierta: la paleta de acciones o las sesiones del proyecto.
type picker struct {
	title, heading, empty string
	items                 []pick
	shown                 []int
	query                 string
	cursor                int
}

// filter deja a la vista las filas que contienen todas las palabras escritas.
func (v *picker) filter() {
	v.shown = v.shown[:0]
	words := strings.Fields(strings.ToLower(v.query))
	for index, item := range v.items {
		text := strings.ToLower(item.label + " " + item.note)
		matches := true
		for _, word := range words {
			matches = matches && strings.Contains(text, word)
		}
		if matches {
			v.shown = append(v.shown, index)
		}
	}
	v.cursor = max(0, min(v.cursor, len(v.shown)-1))
}

func (v *picker) move(step int) {
	v.cursor = max(0, min(v.cursor+step, len(v.shown)-1))
}

// openPalette abre la paleta: los comandos propios, lo que hacen las teclas de la sesión y los
// comandos de Pi que cruzan por RPC.
func (m Model) openPalette() Model {
	v := &picker{title: m.w.paletteTitle, heading: m.w.paletteHeading, empty: m.w.noMatches}
	for _, own := range m.ownCommands() {
		v.items = append(v.items, pick{label: own.label, note: own.note, kind: "own", value: own.own})
	}
	for _, action := range m.w.paletteKeys {
		kind := "key"
		if action[0] == "?" {
			kind = "help"
		}
		v.items = append(v.items, pick{label: action[0], note: action[1], kind: kind, value: action[0]})
	}
	for _, command := range m.commands {
		if !hidden[command.Name] {
			v.items = append(v.items, pick{label: "/" + command.Name, note: command.Description, kind: "pi", value: "/" + command.Name})
		}
	}
	v.filter()
	m.picker = v
	return m
}

// choose ejecuta la fila elegida. Un comando de Pi puede pedir argumentos: queda preparado en
// la entrada y lo envía quien lo completa.
func (m Model) choose(item pick) (tea.Model, tea.Cmd) {
	m.picker = nil
	switch item.kind {
	case "own":
		return m.runOwn(item.value)
	case "key":
		next, cmd, _ := m.sessionKey(item.value)
		return next, cmd
	case "help":
		m.help, m.helpTop = true, 0
	case "pi":
		m.editor.SetValue(item.value + " ")
		m.menu, m.dismissed = nil, m.editor.Value()
	case "session":
		session, path := m.engine, item.value
		return m, func() tea.Msg {
			switched, err := session.SwitchSession(path)
			return switchedMsg{switched, err}
		}
	}
	return m, nil
}

// ----------------------------------------------------------------------------
// SESIONES
// ----------------------------------------------------------------------------

type sessionsMsg struct{ list []SessionInfo }

type switchedMsg struct {
	switched bool
	err      error
}

// loadSessions pide la lista de sesiones guardadas: leerlas del disco no es cosa del bucle que pinta.
func (m Model) loadSessions() tea.Cmd {
	list := m.options.Sessions
	return func() tea.Msg {
		if list == nil {
			return sessionsMsg{}
		}
		return sessionsMsg{list()}
	}
}

// openSessions abre la lista de sesiones del proyecto. La abierta se dice y elegirla no hace nada.
func (m Model) openSessions(list []SessionInfo) Model {
	v := &picker{title: m.w.sessionsTitle, heading: m.w.sessionsHeading, empty: m.w.noSessions}
	for _, saved := range list {
		item := pick{label: saved.When.Format("02/01 15:04"), note: saved.Last, kind: "session", value: saved.Path}
		if saved.ID != "" && saved.ID == m.rail.stats.Session {
			item.kind, item.note = "current", strings.TrimSpace(item.note+" · "+m.w.sessionOpen)
		}
		v.items = append(v.items, item)
	}
	v.filter()
	m.picker = v
	return m
}

type pickerLayer struct{}

func (pickerLayer) title(m Model) string { return m.picker.title }

func (pickerLayer) paste(m *Model, content string) {
	m.picker.query += oneLine(content)
	m.picker.filter()
}

func (pickerLayer) wheel(m Model, step int) (Model, tea.Cmd) {
	m.picker.move(step)
	return m, nil
}

func (pickerLayer) key(m Model, key tea.KeyPressMsg) (tea.Model, tea.Cmd) {
	v := m.picker
	switch value := key.String(); value {
	case "esc":
		m.picker = nil
	case "up", "ctrl+p":
		v.move(-1)
	case "down", "ctrl+n":
		v.move(1)
	case "pgup":
		v.move(-8)
	case "pgdown":
		v.move(8)
	case "backspace":
		if runes := []rune(v.query); len(runes) > 0 {
			v.query = string(runes[:len(runes)-1])
			v.filter()
		}
	case "enter":
		if len(v.shown) == 0 {
			return m, nil
		}
		return m.choose(v.items[v.shown[v.cursor]])
	default:
		if key.Text != "" {
			v.query += key.Text
			v.filter()
		}
	}
	return m, nil
}

func (pickerLayer) body(m Model, total, rows int) ([]string, int) {
	v, p := m.picker, m.p
	title := p.Heading(1, v.heading)
	if len(v.shown) > 0 {
		title += p.Fg(brand.Faint, "  "+m.w.position(v.cursor+1, len(v.shown)))
	}
	head := []string{ansi.Truncate(title, total, "…"), ""}
	if len(v.shown) == 0 {
		// Una lista vacía dice por qué; una que el filtro dejó sin filas, que nada coincide.
		empty := v.empty
		if len(v.items) > 0 {
			empty = m.w.noMatches
		}
		return append(head, p.Fg(brand.Faint, empty)), -1
	}
	labels := 0
	for _, index := range v.shown {
		labels = max(labels, ansi.StringWidth(v.items[index].label))
	}
	labels = min(labels, max(8, total/2))
	var list []string
	for at, index := range v.shown {
		item := v.items[index]
		label := ansi.Truncate(item.label, labels, "…")
		label += strings.Repeat(" ", labels-ansi.StringWidth(label))
		tone := brand.Muted
		if at == v.cursor {
			tone = brand.Concrete
		}
		list = append(list, p.Fg(tone, label)+p.Fg(brand.Faint, "  "+ansi.Truncate(oneLine(item.note), max(0, total-labels-2), "…")))
	}
	list, marked := window(list, v.cursor, max(1, rows-len(head)))
	return append(head, list...), marked + len(head)
}

func (pickerLayer) foot(m Model, total, across, _ int) ([]string, int) {
	p := m.p
	return []string{
		ansi.Truncate(m.workingLine(), total, "…"), "", p.Fg(brand.Structure, strings.Repeat("─", total)),
		m.field(m.picker.query, m.w.filterHint, total), "",
		p.Fg(brand.Faint, fitKeys(m.w.keysPick, across)), "",
	}, 3
}
