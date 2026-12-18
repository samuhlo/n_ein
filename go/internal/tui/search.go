package tui

// =============================================================================
// [UI] BUSCAR Y SALTAR
// Dos formas de moverse por una conversación larga sin la rueda: saltar de
// encargo en encargo (ctrl+↑ y ctrl+↓) y buscar un texto (ctrl+f) en lo que se
// ve, de lo más reciente a lo más antiguo. La búsqueda ocupa el sitio de la
// entrada y no tapa la conversación: es una capa, no una vista.
// =============================================================================

import (
	"strings"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
)

// search es la búsqueda abierta: lo escrito, las líneas de la conversación que lo contienen
// (la más reciente primero) y en cuál se está.
type search struct {
	query string
	hits  []int
	at    int
}

// jumpTurn lleva la lectura al encargo anterior (-1) o al siguiente (1): su banda queda arriba
// del todo. Pasado el último se vuelve al final.
func (m *Model) jumpTurn(step int) {
	body, room := m.body(m.total()), m.room()
	top := max(0, len(body.lines)-room-min(m.scroll, max(0, len(body.lines)-room)))
	target := -1
	for index, e := range m.entries {
		start, shown := body.starts[index]
		if e.kind != userEntry || !shown {
			continue
		}
		switch {
		case step < 0 && start < top:
			target = start
		case step > 0 && start > top && target < 0:
			target = start
		}
	}
	switch {
	case target >= 0:
		m.scroll = max(0, min(len(body.lines)-room-target, m.maxScroll()))
	case step > 0:
		m.scroll = 0
	}
}

// find busca lo escrito en las líneas que se ven de la conversación, sin distinguir mayúsculas,
// y lleva la lectura a la más reciente.
func (m *Model) find() {
	v := m.search
	v.hits, v.at = v.hits[:0], 0
	query := strings.ToLower(v.query)
	if strings.TrimSpace(query) == "" {
		return
	}
	lines := m.body(m.total()).lines
	for index := len(lines) - 1; index >= 0; index-- {
		if strings.Contains(strings.ToLower(ansi.Strip(lines[index])), query) {
			v.hits = append(v.hits, index)
		}
	}
	m.showHit()
}

// showHit desplaza la conversación para que la coincidencia en curso se vea, con algo de lo
// anterior por encima.
func (m *Model) showHit() {
	v := m.search
	if len(v.hits) == 0 {
		return
	}
	lines, room := len(m.body(m.total()).lines), m.room()
	top := max(0, v.hits[v.at]-room/3)
	m.scroll = max(0, min(lines-room-top, m.maxScroll()))
}

type searchLayer struct{}

func (searchLayer) paste(m *Model, content string) {
	m.search.query += oneLine(content)
	m.find()
}

// La rueda sigue siendo de la conversación: se busca para leer.
func (searchLayer) wheel(m Model, step int) (Model, tea.Cmd) {
	m.scrollBy(-step * wheelLines)
	return m, nil
}

func (searchLayer) key(m Model, key tea.KeyPressMsg) (tea.Model, tea.Cmd) {
	v := m.search
	switch value := key.String(); value {
	case "esc", "ctrl+f":
		// La lectura se queda donde la dejó la búsqueda.
		m.search = nil
	case "enter", "down", "ctrl+n":
		v.at = min(v.at+1, max(0, len(v.hits)-1))
		m.showHit()
	case "up", "ctrl+p":
		v.at = max(0, v.at-1)
		m.showHit()
	case "backspace":
		if runes := []rune(v.query); len(runes) > 0 {
			v.query = string(runes[:len(runes)-1])
			m.find()
		}
	default:
		if m.scrollKey(value) {
			return m, nil
		}
		if key.Text != "" {
			v.query += key.Text
			m.find()
		}
	}
	return m, nil
}

func (searchLayer) foot(m Model, total, across, _ int) ([]string, int) {
	p, v := m.p, m.search
	keys := m.w.keysSearch
	switch {
	case len(v.hits) > 0:
		keys = m.w.position(v.at+1, len(v.hits)) + " · " + keys
	case strings.TrimSpace(v.query) != "":
		keys = m.w.noMatches + " · " + keys
	}
	return []string{
		ansi.Truncate(m.workingLine(), total, "…"), "", p.Fg(brand.Structure, strings.Repeat("─", total)),
		m.field(v.query, m.w.searchHint, total), "",
		p.Fg(brand.Faint, fitKeys(keys, across)), "",
	}, 3
}
