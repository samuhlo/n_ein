package tui

// =============================================================================
// [FLOW] SESIÓN Y MODELO
// Lo que no es conversación: pintar lo ya guardado al reanudar, elegir modelo
// y esfuerzo con un panel propio, y volver a abrir Pi si se cae. El inicio de
// sesión de los proveedores sigue fuera: si faltan credenciales, se dice dónde.
// =============================================================================

import (
	"regexp"
	"strings"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/engine"
)

type historyMsg struct {
	events []engine.Event
	err    error
}

type modelsMsg struct {
	models  []engine.ModelInfo
	current string
	err     error
}

type levelsMsg struct {
	model   string
	levels  []string
	current string
	err     error
}

type modelSetMsg struct {
	model, level string
	err          error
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
	for _, event := range events {
		m, _ = m.apply(event)
	}
	m.rest()
	// Las medidas que pidió cada herramienta repetida se sustituyen por una sola.
	m.echo, m.sent, m.scroll, m.surveying, m.stale = 0, nil, 0, false, false
	return m, m.measure()
}

func (m Model) askModel() tea.Cmd {
	session := m.engine
	return func() tea.Msg {
		models, err := session.Models()
		if err != nil {
			return modelsMsg{err: err}
		}
		stats, err := session.Stats()
		return modelsMsg{models: models, current: stats.Model, err: err}
	}
}

// chooseModel abre el panel de modelos; el elegido se fija al momento y después se pregunta el esfuerzo.
func (m Model) chooseModel(msg modelsMsg) Model {
	options := make([]string, 0, len(msg.models))
	cursor := 0
	for index, model := range msg.models {
		name := model.Provider + "/" + model.ID
		note := model.Name
		if name == msg.current {
			cursor = index
			note = strings.TrimSuffix(m.w.current+" · "+note, " · ")
		}
		options = append(options, strings.TrimSuffix(name+" — "+note, " — "))
	}
	models := msg.models
	m.asks = append(m.asks, ask{
		question: engine.Question{Method: engine.AskSelect, Title: m.w.modelTitle, Options: options},
		cursor:   cursor,
		local: func(m Model, chosen int) (Model, tea.Cmd) {
			if chosen < 0 {
				return m, nil
			}
			session, model := m.engine, models[chosen]
			return m, func() tea.Msg {
				name := model.Provider + "/" + model.ID
				if err := session.SetModel(model); err != nil {
					return levelsMsg{model: name, err: err}
				}
				levels, err := session.ThinkingLevels()
				if err != nil {
					return levelsMsg{model: name, err: err}
				}
				stats, err := session.Stats()
				return levelsMsg{model: name, levels: levels, current: stats.Thinking, err: err}
			}
		},
	})
	return m
}

func (m Model) chooseLevel(msg levelsMsg) (Model, tea.Cmd) {
	// Un modelo elegido a mano sustituye al enrutador: su última elección ya no es la que responde.
	m.route = engine.Route{}
	if len(msg.levels) < 2 {
		m.note("info", m.w.modelSet(msg.model, ""))
		return m, m.measure()
	}
	options := make([]string, 0, len(msg.levels))
	cursor := 0
	for index, level := range msg.levels {
		if level == msg.current {
			cursor = index
			level += " — " + m.w.current
		}
		options = append(options, level)
	}
	levels, model := msg.levels, msg.model
	m.asks = append(m.asks, ask{
		question: engine.Question{Method: engine.AskSelect, Title: m.w.effortTitle, Options: options},
		cursor:   cursor,
		local: func(m Model, chosen int) (Model, tea.Cmd) {
			if chosen < 0 {
				m.note("info", m.w.modelSet(model, ""))
				return m, m.measure()
			}
			session, level := m.engine, levels[chosen]
			return m, func() tea.Msg { return modelSetMsg{model: model, level: level, err: session.SetThinking(level)} }
		},
	})
	return m, nil
}

// reopen arranca otro Pi sobre la sesión que quedó guardada.
func (m Model) reopen() tea.Cmd {
	start := m.options.Reopen
	return func() tea.Msg {
		session, err := start()
		return reopenedMsg{session, err}
	}
}
