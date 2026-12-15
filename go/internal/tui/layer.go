package tui

// =============================================================================
// [UI] CAPAS
// Lo que se pone encima de la sesión: una pregunta ocupa el sitio de la entrada
// y una vista (modelos, cambios), además, el de la conversación. La sesión solo
// pregunta qué capa hay arriba y le pasa las teclas, el pegado y la rueda; cada
// capa pinta su pie y, si es una vista, su cuerpo y su título. Una capa nueva
// es un tipo aquí y una línea en view o en top.
//
// Las capas no guardan nada: su estado sigue en el modelo, que es quien lo
// conserva entre mensajes.
// =============================================================================

import (
	"strings"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
)

// layer es una capa con el foco: recibe lo que el usuario hace y pinta lo que va bajo la conversación.
type layer interface {
	key(m Model, key tea.KeyPressMsg) (tea.Model, tea.Cmd)
	paste(m *Model, content string)
	// wheel atiende un paso de rueda: hacia arriba (-1) o hacia abajo (1).
	wheel(m Model, step int) (Model, tea.Cmd)
	// foot devuelve sus líneas y en cuál de ellas va la regla, como footLines.
	foot(m Model, total, across, height int) ([]string, int)
}

// view es una capa que además ocupa el sitio de la conversación.
type view interface {
	layer
	title(m Model) string
	// body devuelve sus líneas, en rows como mucho, y cuál lleva el cursor (o -1).
	body(m Model, total, rows int) ([]string, int)
}

// view es la vista abierta, si hay alguna. Sigue abierta, tapada, mientras se contesta una pregunta.
func (m Model) view() view {
	switch {
	case m.models != nil:
		return modelsLayer{}
	case m.picker != nil:
		return pickerLayer{}
	case m.help:
		return helpLayer{}
	case m.changes:
		return changesLayer{}
	}
	return nil
}

// top es la capa que recibe las teclas: la pregunta abierta o, si no hay, la vista. Sin capas
// las teclas son de la sesión.
func (m Model) top() layer {
	if len(m.asks) > 0 {
		return askLayer{}
	}
	if m.search != nil {
		return searchLayer{}
	}
	if open := m.view(); open != nil {
		return open
	}
	return nil
}

// ----------------------------------------------------------------------------
// PREGUNTA
// ----------------------------------------------------------------------------

type askLayer struct{}

func (askLayer) key(m Model, key tea.KeyPressMsg) (tea.Model, tea.Cmd) { return m.askKey(key) }
func (askLayer) paste(m *Model, content string)                        { m.askPaste(content) }

// Con una pregunta abierta lo que se ve es la conversación: se desplaza ella, y la pregunta no se toca.
func (askLayer) wheel(m Model, step int) (Model, tea.Cmd) {
	m.scrollBy(-step * wheelLines)
	return m, nil
}

func (askLayer) foot(m Model, total, _, height int) ([]string, int) {
	reserved := 2
	if m.statusLine(total) != "" {
		reserved++
	}
	rows := max(0, height-reserved)
	// Quien sube a leer se queda con media pantalla: la pregunta se encoge hasta ahí, sigue
	// enseñando la opción elegida y no se pega a lo que se lee.
	if limit := max(askSmallest+1, height/2); m.scroll > 0 && rows > limit {
		lines, rule := m.panel(total, limit-1)
		if rule == 1 {
			return append([]string{""}, lines...), 2
		}
		return lines, rule
	}
	return m.panel(total, rows)
}

// ----------------------------------------------------------------------------
// MODELOS
// ----------------------------------------------------------------------------

type modelsLayer struct{}

func (modelsLayer) title(m Model) string                                  { return m.w.modelsTitle }
func (modelsLayer) key(m Model, key tea.KeyPressMsg) (tea.Model, tea.Cmd) { return m.modelsKey(key) }
func (modelsLayer) paste(m *Model, content string)                        { m.modelsPaste(content) }
func (modelsLayer) body(m Model, total, rows int) ([]string, int)         { return m.modelsBody(total, rows) }
func (modelsLayer) foot(m Model, total, across, _ int) ([]string, int) {
	return m.modelsFoot(total, across)
}

// La rueda mueve el cursor del panel, como las flechas.
func (modelsLayer) wheel(m Model, step int) (Model, tea.Cmd) {
	key := tea.KeyPressMsg{Code: tea.KeyDown}
	if step < 0 {
		key.Code = tea.KeyUp
	}
	next, cmd := m.modelsKey(key)
	return next.(Model), cmd
}

// ----------------------------------------------------------------------------
// CAMBIOS
// ----------------------------------------------------------------------------

type changesLayer struct{}

func (changesLayer) title(m Model) string                          { return m.w.changesTitle }
func (changesLayer) paste(*Model, string)                          {}
func (changesLayer) body(m Model, total, rows int) ([]string, int) { return m.changesBody(total, rows) }

// La vista de cambios deja pasar las teclas de la sesión (el carril, el razonamiento, la vuelta
// del foco) antes de las suyas. Las de desplazar la conversación no: aquí son del diff.
func (changesLayer) key(m Model, key tea.KeyPressMsg) (tea.Model, tea.Cmd) {
	if next, cmd, handled := m.sessionKey(key.String()); handled {
		return next, cmd
	}
	return m.changesKey(key.String())
}

func (changesLayer) wheel(m Model, step int) (Model, tea.Cmd) {
	for range wheelLines {
		m.moveLine(step)
	}
	return m, nil
}

func (changesLayer) foot(m Model, total, across, _ int) ([]string, int) {
	p := m.p
	return []string{
		ansi.Truncate(m.workingLine(), total, "…"), "", p.Fg(brand.Structure, strings.Repeat("─", total)),
		"  " + p.Fg(brand.Faint, ansi.Truncate(m.w.changesHint, max(1, total-2), "…")), "",
		p.Fg(brand.Faint, fitKeys(m.w.keysChanges, across)), "",
	}, 3
}
