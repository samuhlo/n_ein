package tui

// =============================================================================
// [FLOW] SESIÓN
// Lo que no es conversación: pintar lo ya guardado al reanudar y volver a abrir
// Pi si se cae. El inicio de sesión de los proveedores sigue fuera: si faltan
// credenciales, se dice dónde. El modelo se elige en su panel (models.go).
// =============================================================================

import (
	"regexp"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/engine"
)

type historyMsg struct {
	events []engine.Event
	err    error
}

type reopenedMsg struct {
	engine engine.Engine
	err    error
}

// noCredentials reconoce el fallo de un proveedor sin sesión iniciada.
var noCredentials = regexp.MustCompile(`(?i)no credentials|api key|not logged in|log ?in required`)

func (m Model) loadHistory() tea.Cmd {
	session := m.engine
	return func() tea.Msg {
		events, err := session.History()
		return historyMsg{events, err}
	}
}

// replay pinta la conversación guardada con los mismos eventos que la habrían contado.
func (m Model) replay(events []engine.Event) (Model, tea.Cmd) {
	// La historia se pinta ya asentada: nada de lo que trae acaba de ocurrir.
	m.replaying = true
	for _, event := range events {
		m, _ = m.apply(event)
	}
	m.replaying = false
	m.rest()
	// Las medidas que pidió cada herramienta repetida se sustituyen por una sola.
	m.echo, m.sent, m.scroll, m.surveying, m.stale = 0, nil, 0, false, false
	return m, m.measure()
}

// reopen arranca otro Pi sobre la sesión que quedó guardada.
func (m Model) reopen() tea.Cmd {
	start := m.options.Reopen
	return func() tea.Msg {
		session, err := start()
		return reopenedMsg{session, err}
	}
}
