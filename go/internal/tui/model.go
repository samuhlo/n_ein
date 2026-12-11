// Package tui es la interfaz de sesión de n_ein: pinta una conversación con Pi como motor.
package tui

// =============================================================================
// [UI] MODELO DE LA SESIÓN
// La conversación es una lista de entradas (lo que escribe el usuario, texto y
// razonamiento del modelo, recibos de herramientas y avisos) que crece con los
// eventos del motor. El modelo no habla con Pi: da órdenes al motor fuera del
// bucle que pinta y recibe sus eventos de uno en uno.
// =============================================================================

import (
	"fmt"
	"image/color"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
	"n_ein/internal/termtext"
)

const inputLimit = 8000

type Options struct {
	Project string
	Channel string
	Lang    string
}

type entryKind int

const (
	userEntry entryKind = iota
	textEntry
	thinkingEntry
	toolEntry
	noteEntry
)

// entry es una pieza de la conversación.
type entry struct {
	kind entryKind
	text string
	// Texto y razonamiento: a qué mensaje y bloque pertenecen, para completarlos por trozos.
	message, block int
	// Recibo. open lo enseña desplegado, con su salida debajo.
	id, tool          string
	args, details     map[string]any
	done, failed, ran bool
	output            string
	open              bool
	// rev cambia con cada modificación: es lo que invalida las líneas ya pintadas.
	rev int
	// Aviso: «info», «warning» o «error».
	level string
}

type phase int

const (
	idle phase = iota
	thinking
	writing
	running
	retrying
)

// painted guarda las líneas ya compuestas de cada entrada, para no recomponer toda la
// conversación en cada fotograma.
type painted struct {
	entries map[int]paintedEntry
}

type paintedEntry struct {
	rev, width int
	lines      []string
}

type Model struct {
	engine  engine.Engine
	options Options
	w       words
	p       brand.Painter
	now     func() time.Time
	tick    time.Duration
	width   int
	height  int

	entries []entry
	message int
	tools   map[string]int
	status  map[string]string
	input   string
	// asks son las preguntas abiertas; la primera es la que se ve.
	asks []ask
	// scroll son las líneas que quedan por debajo de lo que se ve: cero sigue el final.
	scroll int
	// focus lleva las teclas a los recibos; selected es la entrada del elegido.
	focus    bool
	selected int
	painted  *painted

	phase      phase
	since      time.Time
	stopping   bool
	compacting bool
	ticking    bool
	closing    bool
	// gone guarda la causa cuando Pi termina sin que se le pida.
	gone   error
	exited bool
}

func New(session engine.Engine, options Options, painter brand.Painter) Model {
	return Model{
		engine: session, options: options, w: wordsFor(options.Lang), p: painter,
		now: time.Now, tick: 80 * time.Millisecond, tools: map[string]int{}, status: map[string]string{},
		painted: &painted{entries: map[int]paintedEntry{}},
	}
}

// ----------------------------------------------------------------------------
// MENSAJES Y ÓRDENES
// ----------------------------------------------------------------------------

type eventMsg struct{ event engine.Event }

// closedMsg llega cuando el motor ya no contará nada más.
type closedMsg struct{}

type tickMsg time.Time

type promptedMsg struct {
	disposition engine.Disposition
	err         error
}

// orderMsg es el resultado de una orden que no devuelve más que su error.
type orderMsg struct{ err error }

func (m Model) wait() tea.Cmd {
	events := m.engine.Events()
	return func() tea.Msg {
		event, open := <-events
		if !open {
			return closedMsg{}
		}
		return eventMsg{event}
	}
}

func (m Model) beat() tea.Cmd {
	return tea.Tick(m.tick, func(at time.Time) tea.Msg { return tickMsg(at) })
}

func (m Model) Init() tea.Cmd { return m.wait() }

func (m Model) working() bool { return m.phase != idle }

// ----------------------------------------------------------------------------
// ACTUALIZACIÓN
// ----------------------------------------------------------------------------

// animated dice si hay algo en pantalla que cambia solo: la pala, el cierre o una cuenta atrás.
func (m Model) animated() bool {
	if m.working() || m.compacting || (m.closing && !m.exited) {
		return true
	}
	for _, a := range m.asks {
		if !a.deadline.IsZero() {
			return true
		}
	}
	return false
}

// Update aplica el mensaje y mantiene un único reloj mientras haga falta.
func (m Model) Update(message tea.Msg) (tea.Model, tea.Cmd) {
	next, cmd := m.update(message)
	if _, beat := message.(tickMsg); beat {
		next.ticking = false
	}
	if !next.ticking && next.animated() {
		next.ticking = true
		cmd = tea.Batch(cmd, next.beat())
	}
	return next, cmd
}

func (m Model) update(message tea.Msg) (Model, tea.Cmd) {
	switch msg := message.(type) {
	case tea.WindowSizeMsg:
		m.width, m.height = msg.Width, msg.Height
		return m, nil
	case eventMsg:
		// Quien lee más arriba no se mueve cuando llega algo nuevo.
		before := 0
		if m.scroll > 0 {
			before = len(m.body(m.total()).lines)
		}
		next, cmd := m.apply(msg.event)
		if next.scroll > 0 {
			next.scroll = max(0, next.scroll+len(next.body(next.total()).lines)-before)
		}
		return next, tea.Batch(cmd, next.wait())
	case closedMsg:
		m.exited = true
		if m.closing {
			return m, tea.Quit
		}
		return m, nil
	case tickMsg:
		return m.expire()
	case promptedMsg:
		switch {
		case msg.err != nil:
			m.note("error", m.w.rejected(msg.err.Error()))
			m.rest()
		case msg.disposition == engine.Handled:
			m.rest()
		}
		return m, nil
	case orderMsg:
		if msg.err != nil && !m.closing && m.gone == nil {
			m.note("error", msg.err.Error())
		}
		return m, nil
	case tea.PasteMsg:
		if len(m.asks) > 0 {
			m.askPaste(msg.Content)
			return m, nil
		}
		m.write(strings.ReplaceAll(msg.Content, "\n", " "))
		return m, nil
	case tea.KeyPressMsg:
		next, cmd := m.key(msg)
		return next.(Model), cmd
	}
	return m, nil
}

func (m *Model) write(text string) {
	text = m.input + termtext.Clean(text)
	if utf8.RuneCountInString(text) > inputLimit {
		text = string([]rune(text)[:inputLimit])
	}
	m.input = text
}

func (m Model) key(key tea.KeyPressMsg) (tea.Model, tea.Cmd) {
	value := key.String()
	if m.gone != nil {
		return m, tea.Quit
	}
	if value == "ctrl+c" || (value == "ctrl+d" && m.input == "") {
		return m.quit()
	}
	if m.closing {
		return m, nil
	}
	if len(m.asks) > 0 {
		return m.askKey(key)
	}
	switch value {
	case "pgup":
		m.scroll = min(m.scroll+max(1, m.room()/2), m.maxScroll())
		return m, nil
	case "pgdown":
		m.scroll = max(0, m.scroll-max(1, m.room()/2))
		return m, nil
	case "end":
		m.scroll = 0
		return m, nil
	case "home":
		m.scroll = m.maxScroll()
		return m, nil
	case "tab":
		if m.focus {
			m.focus = false
		} else if last := m.receipts(); len(last) > 0 {
			m.focus, m.selected = true, last[len(last)-1]
			m.reveal()
		}
		return m, nil
	}
	if m.focus {
		return m.focusKey(value)
	}
	switch value {
	case "esc":
		if !m.working() || m.stopping {
			return m, nil
		}
		m.stopping = true
		session := m.engine
		return m, func() tea.Msg { return orderMsg{session.Abort()} }
	case "enter":
		prompt := strings.TrimSpace(m.input)
		if m.working() || prompt == "" {
			return m, nil
		}
		m.input = ""
		m.entries = append(m.entries, entry{kind: userEntry, text: prompt})
		m.phase, m.since = thinking, m.now()
		session := m.engine
		return m, func() tea.Msg {
			disposition, err := session.Prompt(prompt)
			return promptedMsg{disposition, err}
		}
	case "backspace":
		if m.input != "" {
			_, size := utf8.DecodeLastRuneInString(m.input)
			m.input = m.input[:len(m.input)-size]
		}
	case "ctrl+u":
		m.input = ""
	default:
		if key.Text != "" {
			m.write(key.Text)
		}
	}
	return m, nil
}

// receipts son las entradas que son recibos, en orden.
func (m Model) receipts() []int {
	var list []int
	for index, e := range m.entries {
		if e.kind == toolEntry {
			list = append(list, index)
		}
	}
	return list
}

// focusKey mueve el foco entre recibos y despliega el elegido.
func (m Model) focusKey(value string) (tea.Model, tea.Cmd) {
	list := m.receipts()
	at := 0
	for position, index := range list {
		if index == m.selected {
			at = position
		}
	}
	switch value {
	case "esc":
		m.focus = false
		return m, nil
	case "j", "down":
		at = min(at+1, len(list)-1)
	case "k", "up":
		at = max(at-1, 0)
	case "g":
		at = 0
	case "G":
		at = len(list) - 1
	case "enter":
		chosen := &m.entries[m.selected]
		chosen.open = !chosen.open
		chosen.rev++
	default:
		return m, nil
	}
	m.selected = list[at]
	m.reveal()
	return m, nil
}

// room es el alto que le queda a la conversación con la entrada debajo.
func (m Model) room() int {
	height := m.height
	if height <= 0 {
		height = 24
	}
	return max(0, height-2-footRows)
}

func (m Model) maxScroll() int {
	return max(0, len(m.body(m.total()).lines)-m.room())
}

// reveal mueve la vista lo justo para que el recibo elegido se vea entero, si cabe.
func (m *Model) reveal() {
	body := m.body(m.total())
	start, size := body.starts[m.selected], body.sizes[m.selected]
	room := m.room()
	top := len(body.lines) - room - m.scroll
	switch {
	case start < top:
		top = start
	case start+size > top+room:
		top = min(start, start+size-room)
	default:
		return
	}
	m.scroll = min(max(0, len(body.lines)-room-top), m.maxScroll())
}

// quit cierra el motor y espera su salida: la interfaz no se va dejando a Pi detrás.
func (m Model) quit() (tea.Model, tea.Cmd) {
	if m.exited {
		return m, tea.Quit
	}
	if m.closing {
		return m, nil
	}
	m.closing = true
	session := m.engine
	return m, func() tea.Msg { return orderMsg{session.Close()} }
}

func (m *Model) rest() {
	m.phase, m.stopping = idle, false
}

func (m *Model) note(level, text string) {
	m.entries = append(m.entries, entry{kind: noteEntry, level: level, text: text})
}

// piece devuelve la entrada del bloque en curso, creándola si es el primer trozo.
func (m *Model) piece(kind entryKind, block int) *entry {
	for i := len(m.entries) - 1; i >= 0; i-- {
		e := &m.entries[i]
		if e.kind == userEntry {
			break
		}
		if (e.kind == textEntry || e.kind == thinkingEntry) && e.message == m.message && e.block == block {
			e.kind = kind
			e.rev++
			return e
		}
	}
	m.entries = append(m.entries, entry{kind: kind, message: m.message, block: block})
	return &m.entries[len(m.entries)-1]
}

func (m Model) apply(event engine.Event) (Model, tea.Cmd) {
	switch e := event.(type) {
	case engine.TextDelta:
		m.piece(textEntry, e.Block).text += e.Text
		if m.working() {
			m.phase = writing
		}
	case engine.ThinkingDelta:
		m.piece(thinkingEntry, e.Block).text += e.Text
	case engine.MessageDone:
		// El contenido definitivo manda sobre lo acumulado; un bloque vacío no deja hueco.
		for _, block := range e.Blocks {
			kind := textEntry
			if block.Thinking {
				kind = thinkingEntry
			}
			if strings.TrimSpace(block.Text) != "" {
				m.piece(kind, block.Index).text = block.Text
			}
		}
		m.message++
		if e.Stop == "error" {
			reason := e.Error
			if reason == "" {
				reason = m.w.failed
			}
			m.note("error", reason)
		}
		if m.working() {
			m.phase = thinking
		}
	case engine.Retrying:
		// El fallo que se reintenta ya está dicho: su aviso de error cede el sitio.
		said := m.w.retry(e.Attempt, e.Max, m.w.seconds(int(e.Delay.Seconds()+0.5)), e.Error)
		if last := len(m.entries) - 1; last >= 0 && m.entries[last].kind == noteEntry && m.entries[last].level == "error" && m.entries[last].text == e.Error {
			m.entries[last].level, m.entries[last].text = "info", said
			m.entries[last].rev++
		} else {
			m.note("info", said)
		}
		if m.working() {
			m.phase = retrying
		}
	case engine.Retried:
		if !e.Success {
			m.note("error", m.w.exhausted(e.Error))
		}
	case engine.Compacting:
		m.compacting = true
	case engine.Compacted:
		m.compacting = false
		switch {
		case e.Error != "":
			m.note("error", m.w.compactFailed(e.Error))
		case e.Aborted:
			m.note("info", m.w.compactAborted)
		default:
			m.note("info", m.w.compacted(thousands(e.Before), thousands(e.After)))
		}
	case engine.ToolStarted:
		m.tools[e.ID] = len(m.entries)
		m.entries = append(m.entries, entry{kind: toolEntry, id: e.ID, tool: e.Name, args: e.Args})
		if m.working() {
			m.phase = running
		}
	case engine.ToolFinished:
		index, known := m.tools[e.ID]
		if !known {
			index = len(m.entries)
			m.entries = append(m.entries, entry{kind: toolEntry, id: e.ID, tool: e.Name})
		}
		delete(m.tools, e.ID)
		receipt := &m.entries[index]
		receipt.done, receipt.failed, receipt.ran, receipt.output, receipt.details = true, e.Failed, e.Ran, e.Output, e.Details
		receipt.rev++
		if m.working() {
			m.phase = thinking
		}
	case engine.Question:
		m.open(e)
	case engine.Notice:
		m.note(e.Level, e.Text)
	case engine.Status:
		if e.Text == "" {
			delete(m.status, e.Key)
		} else {
			m.status[e.Key] = e.Text
		}
	case engine.Settled:
		if e.Aborted {
			m.note("info", m.w.interrupted)
		}
		m.rest()
	case engine.Exited:
		m.rest()
		m.asks, m.compacting = nil, false
		if e.Err != nil && !m.closing {
			m.gone = e.Err
		}
	}
	return m, nil
}

// thousands abrevia una cuenta de tokens: 150000 es «150k».
func thousands(count int) string {
	if count < 1000 {
		return fmt.Sprint(count)
	}
	return fmt.Sprintf("%dk", count/1000)
}

// place es lo que la cabecera dice del sitio: el proyecto y, si la extensión la cuenta, la rama.
func (m Model) place() string {
	place := filepath.Base(m.options.Project)
	if branch := strings.TrimSpace(strings.TrimPrefix(m.status["nein-branch"], "rama ")); branch != "" {
		place += " · " + branch
	} else if m.options.Channel != "" {
		place += " · " + m.options.Channel
	}
	return place
}

func (m Model) View() tea.View {
	view := tea.NewView(m.screen())
	view.AltScreen = true
	if m.p.Color {
		view.BackgroundColor = color.RGBA{R: 0x0B, G: 0x0B, B: 0x0B, A: 0xFF}
	}
	return view
}
