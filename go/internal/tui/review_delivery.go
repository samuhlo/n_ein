package tui

// =============================================================================
// [AUTH] RECIBIR LA SELECCIÓN DEL REVISOR
// El revisor entrega «aplica la revisión» por el canal privado de esta
// terminal. Solo entra con la sesión que lo abrió, parada y sin nada a medio
// escribir, y se comprueba otra vez con la sesión que Pi dice tener abierta.
// =============================================================================

import (
	"strings"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/reviewer"
)

type reviewMsg struct{ reviewer.Delivery }

// listenReviews abre el socket por el que el revisor devuelve la selección a esta terminal y
// dice su ruta, vacía fuera de Herdr o si no se pudo abrir: el revisor recurre entonces a Herdr
// o deja la frase copiada.
func listenReviews(project string, env func(string) string, send func(tea.Msg)) (string, func()) {
	pane := env("HERDR_PANE_ID")
	if env("HERDR_ENV") != "1" || pane == "" {
		return "", func() {}
	}
	socket, stop, err := reviewer.ListenReviews(project, pane, func(d reviewer.Delivery) { send(reviewMsg{d}) })
	if err != nil {
		return "", func() {}
	}
	return socket, stop
}

// reviewVerifiedMsg trae la sesión que Pi tiene abierta de verdad: el carril puede ir por detrás.
type reviewVerifiedMsg struct {
	delivery reviewer.Delivery
	session  string
	err      error
}

// reviewRefusal dice por qué esta sesión no puede recibir ahora la selección, o nada si puede.
func (m Model) reviewRefusal() string {
	switch {
	case m.closing || m.exited || m.gone != nil || m.reopening:
		return "no-agent"
	case len(m.asks) > 0:
		return "busy:blocked"
	case m.working() || m.compacting:
		return "busy:working"
	case strings.TrimSpace(m.editor.Value()) != "":
		return "draft"
	}
	return ""
}

func (m Model) receiveReview(d reviewer.Delivery) (Model, tea.Cmd) {
	if refusal := m.reviewRefusal(); refusal != "" {
		d.Reply(refusal)
		return m, nil
	}
	session := m.engine
	return m, func() tea.Msg {
		stats, err := session.Stats()
		return reviewVerifiedMsg{delivery: d, session: stats.Session, err: err}
	}
}

func (m Model) deliverReview(msg reviewVerifiedMsg) (Model, tea.Cmd) {
	d := msg.delivery
	// BLINDAJE -> Mientras Pi contestaba pudo empezar un turno o un borrador: manda lo que haya ahora.
	refusal := m.reviewRefusal()
	switch {
	case refusal != "":
	case msg.err != nil:
		refusal = "no-agent"
	case msg.session == "" || msg.session != d.Session:
		refusal = "session"
	}
	if refusal != "" || d.Phrase == "" {
		d.Reply(refusal)
		return m, nil
	}
	// Fuera de plazo el revisor ya dijo que no llegó: enviarla ahora la duplicaría.
	if !m.now().Before(d.Deadline) {
		return m, nil
	}
	m.scroll = 0
	return m.startTurn(d.Phrase, func(err error) {
		if err != nil {
			d.Reply("gone")
			return
		}
		d.Reply("")
	})
}
