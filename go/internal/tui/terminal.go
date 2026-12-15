package tui

// =============================================================================
// [UI] LO QUE OFRECE LA TERMINAL
// La sesión vive en una pestaña, muchas veces por SSH y dentro de Herdr: el
// título dice su estado para leerlo sin entrar, y si la terminal avisa de que
// la interfaz perdió el foco, el fin de un turno y una pregunta se notifican.
// Una terminal que no informa del foco nunca recibe avisos.
// =============================================================================

import (
	"path/filepath"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/termtext"
)

// name es cómo se presenta la sesión fuera de la interfaz: la marca y el proyecto.
func (m Model) name() string {
	return "n_ein · " + termtext.Clean(filepath.Base(m.options.Project))
}

// title es el título de la pestaña: una marca delante dice si ein trabaja (`▸`), pregunta (`?`),
// terminó sin que se mirase (`✓`) o se cayó (`×`).
func (m Model) title() string {
	switch {
	case m.gone != nil:
		return "× " + m.name()
	case m.asking():
		return "? " + m.name()
	case m.working():
		word := map[phase]string{thinking: m.w.thinking, writing: m.w.writing, running: m.activity, retrying: m.w.retrying}[m.phase]
		return "▸ " + m.name() + " · " + word
	case m.attention:
		return "✓ " + m.name()
	}
	return m.name()
}

// alert avisa por la terminal de algo que pide volver, si la interfaz no tiene el foco.
func (m Model) alert(what string) tea.Cmd {
	if !m.unfocused || m.options.NoNotify {
		return nil
	}
	return m.notify(m.name() + ": " + what)
}

// click atiende un clic del botón izquierdo: en un recibo hace lo que enter con el foco en él, y
// en un fichero del carril abre su diff. Con una pregunta abierta los clics no cuentan: lo que
// hay que hacer es contestarla.
func (m Model) click(x, y int) (Model, tea.Cmd) {
	if m.gone != nil || m.closing || len(m.asks) > 0 || m.tooSmall() {
		return m, nil
	}
	total, height := m.total(), m.height
	if height <= 0 {
		height = 24
	}
	row := y - 2
	if m.railShown() && x > 2+total+railGap/2 {
		_, _, files := m.railRows(max(0, height-4))
		if row < 0 || row >= len(files) || files[row] < 0 {
			return m, nil
		}
		m.picked = files[row]
		return m.openChanges()
	}
	if m.view() != nil || row < 0 || row >= m.room() {
		return m, nil
	}
	body := m.body(total)
	room := m.room()
	line := max(0, len(body.lines)-room-min(m.scroll, max(0, len(body.lines)-room))) + row
	for index, start := range body.starts {
		if line < start || line >= start+body.sizes[index] || m.entries[index].kind != toolEntry {
			continue
		}
		// Una racha plegada se abre; un recibo suelto enseña o guarda su salida.
		if !m.spreadRun(index) {
			m.entries[index].open = !m.entries[index].open
			m.entries[index].rev++
		}
		m.scroll = min(m.scroll, m.maxScroll())
		return m, nil
	}
	return m, nil
}
