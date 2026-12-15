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
