package tui

// =============================================================================
// [UI] EDITOR DE ENCARGOS
// La entrada es el textarea de Bubbles: varias líneas, pegado y cursor real.
// Encima van las reglas de la sesión: enter envía (o encola si ein trabaja),
// las flechas recorren lo ya enviado, `/` ofrece lo que se puede ejecutar y
// `@` completa un fichero del proyecto.
// =============================================================================

import (
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"charm.land/bubbles/v2/key"
	"charm.land/bubbles/v2/textarea"
	tea "charm.land/bubbletea/v2"
	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
	"n_ein/internal/termtext"
)

const (
	editorRows = 6
	menuRows   = 8
	fileLimit  = 20000
	filesFresh = 5 * time.Second
)

// hidden son los comandos de extensión que dependen de un panel de la TUI de Pi que no cruza
// por RPC: no se ofrecen para no hacer nada.
var hidden = map[string]bool{
	"clear": true, "modelos": true, "nein:models": true, "nein:comandos": true, "nein:contexto": true, "todo": true, "nein:equipo": true,
}

func newEditor(painter brand.Painter) textarea.Model {
	editor := textarea.New()
	editor.ShowLineNumbers = false
	editor.DynamicHeight = true
	editor.MinHeight = 1
	editor.MaxHeight = editorRows
	// El alto visible es corto; el contenido puede ser un pegado largo.
	editor.MaxContentHeight = 2000
	editor.CharLimit = inputLimit
	editor.SetVirtualCursor(false)
	editor.SetPromptFunc(2, func(info textarea.PromptInfo) string {
		if info.LineNumber == 0 {
			return "▸ "
		}
		return "  "
	})
	keys := textarea.DefaultKeyMap()
	// enter envía; el salto de línea va en las combinaciones que la terminal distinga.
	keys.InsertNewline = key.NewBinding(key.WithKeys("alt+enter", "shift+enter", "ctrl+j"))
	// La página y ctrl+b son de la conversación y del carril; el portapapeles llega pegado.
	keys.PageUp, keys.PageDown, keys.Paste = key.NewBinding(), key.NewBinding(), key.NewBinding()
	keys.CharacterBackward = key.NewBinding(key.WithKeys("left"))
	keys.CharacterForward = key.NewBinding(key.WithKeys("right"))
	editor.KeyMap = keys

	editor.SetStyles(editorStyles(painter, true))
	editor.Focus()
	return editor
}

// editorStyles viste la entrada. accent dice si su marca lleva el acento: con ein trabajando
// lo cede, porque lo vivo es el recibo en marcha y la pala.
func editorStyles(painter brand.Painter, accent bool) textarea.Styles {
	plain := lipgloss.NewStyle()
	state := textarea.StyleState{
		Base: plain, Text: plain, CursorLine: plain, Placeholder: plain, Prompt: plain,
		EndOfBuffer: plain, LineNumber: plain, CursorLineNumber: plain, Selection: plain.Reverse(true),
	}
	styles := textarea.Styles{Focused: state, Blurred: state}
	if painter.Color {
		text := plain.Foreground(lipgloss.Color(brand.Concrete))
		faint := plain.Foreground(lipgloss.Color(brand.Faint))
		styles.Focused.Text, styles.Focused.CursorLine = text, text
		styles.Focused.Placeholder = faint
		styles.Focused.Prompt = plain.Foreground(lipgloss.Color(brand.Yellow))
		if !accent {
			styles.Focused.Prompt = text
		}
		styles.Blurred.Text, styles.Blurred.CursorLine, styles.Blurred.Placeholder = faint, faint, faint
		styles.Blurred.Prompt = plain.Foreground(lipgloss.Color(brand.Structure))
		styles.Cursor.Color = lipgloss.Color(brand.Concrete)
	}
	styles.Cursor.Shape = tea.CursorBlock
	return styles
}

// ----------------------------------------------------------------------------
// LISTAS QUE COMPLETAN
// ----------------------------------------------------------------------------

type menuKind int

const (
	slashMenu menuKind = iota
	fileMenu
)

type menuItem struct {
	label, note string
	// own es un comando de la interfaz, no de Pi.
	own string
}

type menu struct {
	kind   menuKind
	items  []menuItem
	cursor int
	query  string
}

type commandsMsg struct {
	list []engine.Command
	err  error
}

type freshMsg struct {
	fresh bool
	err   error
}

type unqueuedMsg struct {
	texts []string
	err   error
}

func (m Model) loadCommands() tea.Cmd {
	session := m.engine
	return func() tea.Msg {
		list, err := session.Commands()
		return commandsMsg{list, err}
	}
}

func (m Model) ownCommands() []menuItem {
	return []menuItem{
		{label: "/" + m.w.cmdNew, note: m.w.cmdNewNote, own: "new"},
		{label: "/clear", note: m.w.cmdNewNote, own: "new"},
		{label: "/" + m.w.cmdModel, note: m.w.cmdModelNote, own: "model"},
		{label: "/" + m.w.cmdCompact, note: m.w.cmdCompactNote, own: "compact"},
		{label: "/" + m.w.cmdMotion, note: m.w.cmdMotionNote, own: "motion"},
		{label: "/" + m.w.cmdSessions, note: m.w.cmdSessionsNote, own: "sessions"},
		{label: "/" + m.w.cmdQuit, note: m.w.cmdQuitNote, own: "quit"},
	}
}

// word es lo escrito desde el último espacio hasta el cursor, en la línea del cursor.
func (m Model) word() string {
	lines := strings.Split(m.editor.Value(), "\n")
	row := m.editor.Line()
	if row >= len(lines) {
		return ""
	}
	line := []rune(lines[row])
	before := string(line[:min(m.editor.Column(), len(line))])
	if at := strings.LastIndexAny(before, " \t"); at >= 0 {
		return before[at+1:]
	}
	return before
}

// gitFiles lista lo que Git conoce del proyecto: lo seguido y lo nuevo que no se ignora.
func gitFiles(project string) []string {
	out, err := exec.Command("git", "-C", project, "ls-files", "-co", "--exclude-standard").Output()
	if err != nil {
		return nil
	}
	files := strings.Split(termtext.Clean(strings.TrimSpace(string(out))), "\n")
	if len(files) > fileLimit {
		files = files[:fileLimit]
	}
	return files
}

func (m *Model) projectFiles() []string {
	if m.fileList == nil || m.now().Sub(m.filesAt) > filesFresh {
		m.fileList, m.filesAt = m.files(), m.now()
	}
	return m.fileList
}

func subsequence(text, query string) bool {
	rest := []rune(query)
	for _, r := range text {
		if len(rest) > 0 && r == rest[0] {
			rest = rest[1:]
		}
	}
	return len(rest) == 0
}

// matchFiles ordena por cercanía: el nombre empieza por lo escrito, lo contiene, lo contiene
// la ruta, o sus letras aparecen en orden.
func matchFiles(files []string, query string) []string {
	query = strings.ToLower(query)
	type ranked struct {
		path  string
		score int
	}
	var found []ranked
	for _, path := range files {
		lower := strings.ToLower(path)
		base := filepath.Base(lower)
		score := -1
		switch {
		case strings.HasPrefix(base, query):
			score = 0
		case strings.Contains(base, query):
			score = 1
		case strings.Contains(lower, query):
			score = 2
		case subsequence(lower, query):
			score = 3
		}
		if score >= 0 {
			found = append(found, ranked{path, score})
		}
	}
	sort.SliceStable(found, func(i, j int) bool { return found[i].score < found[j].score })
	out := make([]string, 0, min(len(found), 50))
	for _, f := range found[:min(len(found), 50)] {
		out = append(out, f.path)
	}
	return out
}

// refreshMenu decide, tras cada cambio del editor, si lo escrito pide una lista.
func (m *Model) refreshMenu() {
	value := m.editor.Value()
	if value == m.dismissed {
		m.menu = nil
		return
	}
	m.dismissed = "\x00"
	var next *menu
	if strings.HasPrefix(value, "/") && !strings.ContainsAny(value, " \n") {
		query := strings.ToLower(value[1:])
		next = &menu{kind: slashMenu, query: value}
		for _, item := range m.ownCommands() {
			if strings.Contains(strings.ToLower(item.label[1:]), query) {
				next.items = append(next.items, item)
			}
		}
		for _, command := range m.commands {
			if !hidden[command.Name] && strings.Contains(strings.ToLower(command.Name), query) {
				next.items = append(next.items, menuItem{label: "/" + command.Name, note: command.Description})
			}
		}
	} else if word := m.word(); strings.HasPrefix(word, "@") {
		next = &menu{kind: fileMenu, query: word}
		for _, path := range matchFiles(m.projectFiles(), word[1:]) {
			next.items = append(next.items, menuItem{label: path})
		}
	}
	if next == nil || len(next.items) == 0 {
		m.menu = nil
		return
	}
	// El cursor se conserva mientras no cambia lo que se busca.
	if m.menu != nil && m.menu.query == next.query {
		next.cursor = min(m.menu.cursor, len(next.items)-1)
	}
	m.menu = next
}

// complete sustituye la palabra del cursor por la ruta elegida.
func (m *Model) complete(path string) {
	lines := strings.Split(m.editor.Value(), "\n")
	row, col := m.editor.Line(), m.editor.Column()
	line := []rune(lines[row])
	col = min(col, len(line))
	word := []rune(m.word())
	inserted := []rune("@" + path + " ")
	atEnd := row == len(lines)-1 && col == len(line)
	lines[row] = string(line[:col-len(word)]) + string(inserted) + string(line[col:])
	m.editor.SetValue(strings.Join(lines, "\n"))
	if !atEnd {
		// SetValue deja el cursor al final: se devuelve a donde estaba la palabra.
		m.editor.MoveToBegin()
		for range row {
			m.editor.CursorDown()
		}
		m.editor.SetCursorColumn(col - len(word) + len(inserted))
	}
}

func (m Model) menuKey(value string) (Model, tea.Cmd, bool) {
	current := m.menu
	switch value {
	case "up", "ctrl+p":
		current.cursor = max(0, current.cursor-1)
	case "down", "ctrl+n":
		current.cursor = min(len(current.items)-1, current.cursor+1)
	case "esc":
		m.dismissed, m.menu = m.editor.Value(), nil
	case "tab", "enter":
		chosen := current.items[current.cursor]
		switch {
		case current.kind == fileMenu:
			m.complete(chosen.label)
			m.refreshMenu()
		case value == "tab":
			m.editor.SetValue(chosen.label + " ")
			m.refreshMenu()
		default:
			m.editor.SetValue(chosen.label)
			m.menu = nil
			next, cmd := m.submit()
			return next, cmd, true
		}
	default:
		return m, nil, false
	}
	return m, nil, true
}

// ----------------------------------------------------------------------------
// ENVIAR
// ----------------------------------------------------------------------------

// submit envía lo escrito: un comando propio se ejecuta aquí; lo demás va a Pi, como encargo
// o, con un turno en marcha, a su cola.
func (m Model) submit() (Model, tea.Cmd) {
	prompt := strings.TrimSpace(m.editor.Value())
	if prompt == "" {
		return m, nil
	}
	m.editor.Reset()
	m.menu, m.dismissed = nil, "\x00"
	for _, own := range m.ownCommands() {
		if prompt == own.label {
			return m.runOwn(own.own)
		}
	}
	// /movimiento admite el nivel al que ir.
	if level, ok := strings.CutPrefix(prompt, "/"+m.w.cmdMotion+" "); ok {
		return m.setMotion(strings.TrimSpace(level))
	}
	// El panel de modelos de Pi no cruza por RPC: quien lo pide por su nombre llega al de aquí.
	if prompt == "/nein:models" {
		return m.runOwn("model")
	}
	if last := len(m.history) - 1; last < 0 || m.history[last] != prompt {
		m.history = append(m.history, prompt)
	}
	m.recall, m.scroll = len(m.history), 0
	session := m.engine
	if m.working() {
		m.sent = append(m.sent, prompt)
		return m, func() tea.Msg {
			_, err := session.Steer(prompt)
			return orderMsg{err}
		}
	}
	return m.startTurn(prompt, nil)
}

// startTurn abre un turno con ese encargo; accepted, si se da, recibe si Pi lo aceptó.
func (m Model) startTurn(prompt string, accepted func(error)) (Model, tea.Cmd) {
	session := m.engine
	m.turnAt, m.turnFailed, m.turnOutput = len(m.entries), false, m.rail.stats.Output
	m.entries = append(m.entries, entry{kind: userEntry, text: prompt})
	m.echo++
	m.phase, m.since = thinking, m.now()
	return m, func() tea.Msg {
		disposition, err := session.Prompt(prompt)
		if accepted != nil {
			accepted(err)
		}
		return promptedMsg{disposition, err}
	}
}

func (m Model) runOwn(name string) (Model, tea.Cmd) {
	session := m.engine
	switch name {
	case "quit":
		next, cmd := m.quit()
		return next.(Model), cmd
	case "model":
		return m, m.askModel()
	case "motion":
		return m.setMotion("")
	case "sessions":
		if m.working() {
			m.say("warning", m.w.busyFirst)
			return m, nil
		}
		return m, m.loadSessions()
	case "compact":
		// El resultado, también si falla, llega como evento de compactación.
		return m, func() tea.Msg { _ = session.Compact(); return nil }
	}
	if m.working() {
		m.say("warning", m.w.busyFirst)
		return m, nil
	}
	return m, func() tea.Msg {
		fresh, err := session.NewSession()
		return freshMsg{fresh, err}
	}
}

// reset deja la interfaz como recién abierta: es otra conversación.
func (m *Model) reset() {
	m.entries, m.message, m.tools, m.turnAt = nil, 0, map[string]int{}, 0
	m.painted.clear()
	m.scroll, m.focus, m.queue, m.sent, m.echo = 0, false, nil, nil, 0
	m.changes, m.models, m.picker, m.help, m.search, m.marking = false, nil, nil, false, nil, nil
	m.route = engine.Route{}
}

// remember recorre lo ya enviado; lo que se estaba escribiendo espera al volver abajo.
func (m *Model) remember(step int) {
	if m.recall == len(m.history) {
		m.draft = m.editor.Value()
	}
	m.recall = min(max(0, m.recall+step), len(m.history))
	if m.recall == len(m.history) {
		m.editor.SetValue(m.draft)
		return
	}
	m.editor.SetValue(m.history[m.recall])
}

// editorKey atiende las teclas con el foco en la entrada.
func (m Model) editorKey(msg tea.KeyPressMsg) (Model, tea.Cmd) {
	value := msg.String()
	if m.menu != nil {
		if next, cmd, handled := m.menuKey(value); handled {
			return next, cmd
		}
	}
	switch value {
	case "?":
		// Con la entrada vacía es la ayuda; con algo escrito, una letra más.
		if m.editor.Value() == "" {
			m.help, m.helpTop = true, 0
			return m, nil
		}
	case "esc":
		if !m.working() || m.stopping {
			return m, nil
		}
		m.stopping = true
		session := m.engine
		// Lo que espera en la cola vuelve al editor: si no, Pi lo entregaría tras el corte.
		return m, func() tea.Msg {
			texts, err := session.Unqueue()
			if abort := session.Abort(); err == nil {
				err = abort
			}
			return unqueuedMsg{texts, err}
		}
	case "enter":
		return m.submit()
	case "ctrl+p", "ctrl+n":
		if value == "ctrl+p" && m.recall > 0 {
			m.remember(-1)
		} else if value == "ctrl+n" && m.recall < len(m.history) {
			m.remember(1)
		}
		m.refreshMenu()
		return m, nil
	case "up", "down":
		// Una sola línea de texto puede ocupar varias filas al ancho actual del editor.
		m.editor.SetWidth(m.total())
		row := m.editor.LineInfo()
		if value == "up" && m.editor.Line() == 0 && row.RowOffset == 0 {
			m.scrollBy(1)
			return m, nil
		}
		if value == "down" && m.editor.Line() == m.editor.LineCount()-1 && row.RowOffset+1 >= row.Height {
			m.scrollBy(-1)
			return m, nil
		}
	}
	var cmd tea.Cmd
	m.editor, cmd = m.editor.Update(msg)
	m.refreshMenu()
	return m, cmd
}

func (m *Model) paste(content string) {
	m.editor.InsertString(termtext.Clean(strings.ReplaceAll(content, "\r\n", "\n")))
	m.refreshMenu()
}

// ----------------------------------------------------------------------------
// PINTURA
// ----------------------------------------------------------------------------

// editorLines pinta la entrada; con el foco en otra parte queda apagada y sin cursor.
func (m Model) editorLines(width int) []string {
	editor := m.editor
	editor.SetWidth(width)
	switch {
	case m.working():
		editor.SetStyles(editorStyles(m.p, false))
		editor.Placeholder = m.w.redirect
	case len(m.entries) == 0:
		editor.Placeholder = m.w.invite
	}
	if !m.editing() {
		editor.Blur()
	}
	var lines []string
	for _, line := range strings.Split(editor.View(), "\n") {
		lines = append(lines, strings.TrimRight(ansi.Truncate(line, width, ""), " "))
	}
	return lines
}

// editing dice si las teclas van a la entrada.
func (m Model) editing() bool {
	return m.top() == nil && !m.focus && !m.closing && m.gone == nil
}

func (m Model) menuLines(width, rows int) []string {
	p, current := m.p, m.menu
	labels := 0
	for _, item := range current.items {
		labels = max(labels, ansi.StringWidth(item.label))
	}
	labels = min(labels, max(8, width/2))
	rows = max(1, min(rows, menuRows))
	start := min(max(0, current.cursor-rows/2), max(0, len(current.items)-rows))
	var lines []string
	for index := start; index < min(len(current.items), start+rows); index++ {
		item := current.items[index]
		label := ansi.Truncate(item.label, labels, "…")
		note := ""
		if item.note != "" {
			label += strings.Repeat(" ", labels-ansi.StringWidth(label))
			note = "  " + ansi.Truncate(oneLine(item.note), max(0, width-2-labels-2), "…")
		}
		if index != current.cursor {
			lines = append(lines, "  "+p.Fg(brand.Muted, label)+p.Fg(brand.Faint, note))
			continue
		}
		line := p.Fg(brand.Yellow, "▸") + " " + p.Bold(p.Fg(brand.Concrete, label)) + p.Fg(brand.Faint, note)
		if p.Color {
			line = p.Bg(brand.FocusBand, line+strings.Repeat(" ", max(0, width-ansi.StringWidth(line))))
		}
		lines = append(lines, line)
	}
	return lines
}
