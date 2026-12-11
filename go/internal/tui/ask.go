package tui

// =============================================================================
// [AUTH] PREGUNTAS DE LAS EXTENSIONES
// Una extensión que pregunta (la guarda de comandos destructivos, nein_ask, un
// selector) detiene la sesión hasta que se contesta. La pregunta ocupa el sitio
// de la entrada como un panel propio. Lo seguro va primero y es lo que se
// obtiene con esc, con el plazo vencido o saliendo: nada se ejecuta sin que
// alguien lo elija.
// =============================================================================

import (
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
	"n_ein/internal/termtext"
)

// guardTitle es el título con el que pregunta pi-package/extensions/guard.ts.
const guardTitle = "Comando destructivo"

const headingLimit = 40

// askGrace es el instante tras aparecer una pregunta de Pi en el que las teclas no cuentan:
// quien venía escribiendo no la contesta con lo que ya tenía en los dedos.
const askGrace = 600 * time.Millisecond

var headingPrefix = regexp.MustCompile(`^//\s*\d+\s+`)

// ask es una pregunta abierta y lo que el usuario lleva elegido o escrito en ella.
type ask struct {
	question engine.Question
	cursor   int
	text     string
	// deadline es cuándo Pi la dará por cancelada; cero si espera sin plazo.
	deadline time.Time
	// since es cuándo pasó a ser la pregunta que se ve.
	since time.Time
	// tool es la herramienta por la que Pi pregunta, cuando se sabe: al terminar ella, la
	// pregunta ya no espera respuesta.
	tool string
	// local atiende un panel de la propia interfaz, que Pi no ha preguntado: recibe la
	// opción elegida, o -1 si se cancela.
	local func(m Model, chosen int) (Model, tea.Cmd)
}

type choice struct {
	label, note string
	answer      engine.Answer
	// index es su posición entre todas las opciones, que es lo que recibe un panel propio.
	index int
}

// filterable dice si la lista se estrecha escribiendo: las de la propia interfaz, que pueden
// ser largas. En las de Pi las letras se quedan para moverse.
func (a ask) filterable() bool {
	return a.local != nil && a.question.Method == engine.AskSelect
}

// shown son las opciones que se ven: todas, o las que contienen lo escrito en una lista que filtra.
func (m Model) shown(a ask) []choice {
	all := m.choices(a.question)
	for index := range all {
		all[index].index = index
	}
	if !a.filterable() || a.text == "" {
		return all
	}
	query := strings.ToLower(a.text)
	var kept []choice
	for _, c := range all {
		if strings.Contains(strings.ToLower(c.label+" "+c.note), query) {
			kept = append(kept, c)
		}
	}
	return kept
}

func (m Model) choices(q engine.Question) []choice {
	switch q.Method {
	case engine.AskConfirm:
		no, yes := choice{label: m.w.no, answer: engine.Confirm(false)}, choice{label: m.w.yes, answer: engine.Confirm(true)}
		if q.Title == guardTitle {
			no.label, no.note = m.w.dontRun, m.w.dontRunNote
			yes.label, yes.note = m.w.run, m.w.runNote
		}
		return []choice{no, yes}
	case engine.AskSelect:
		var list []choice
		for _, option := range q.Options {
			// nein_ask escribe «opción — explicación»; se contesta con la línea entera.
			label, note, _ := strings.Cut(option, " — ")
			list = append(list, choice{label: label, note: note, answer: engine.Value(option)})
		}
		return list
	}
	return nil
}

func (m *Model) open(q engine.Question) {
	next := ask{question: q}
	if q.Method == engine.AskEditor {
		next.text = q.Prefill
	}
	if q.Timeout > 0 {
		next.deadline = m.now().Add(q.Timeout)
	}
	// La guarda pregunta por el comando en marcha y nein_ask es él mismo una herramienta: si es
	// la única, la pregunta es suya y se irá con ella.
	if len(m.tools) == 1 {
		for id, index := range m.tools {
			name := m.entries[index].tool
			if name == "nein_ask" || (q.Title == guardTitle && (name == "bash" || name == "nein_job")) {
				next.tool = id
			}
		}
	}
	m.asks = append(m.asks, next)
	m.front()
}

// front apunta cuándo empieza a verse la pregunta que queda delante.
func (m *Model) front() {
	if len(m.asks) > 0 && m.asks[0].since.IsZero() {
		m.asks[0].since = m.now()
	}
}

// reply cierra la pregunta en curso con una respuesta.
func (m Model) reply(answer engine.Answer) (Model, tea.Cmd) {
	current := m.asks[0]
	id := current.question.ID
	m.asks = m.asks[1:]
	m.front()
	if current.local != nil {
		chosen := -1
		if answer != engine.Cancel() {
			chosen = current.cursor
		}
		return current.local(m, chosen)
	}
	session := m.engine
	return m, func() tea.Msg { return orderMsg{session.Answer(id, answer)} }
}

// dismiss retira las preguntas de una herramienta que ya terminó: Pi las dio por cerradas sin
// avisar, y contestarlas ahora no haría nada.
func (m Model) dismiss(tool string) (Model, tea.Cmd) {
	var cmds []tea.Cmd
	kept := m.asks[:0:0]
	for _, a := range m.asks {
		if a.tool != tool || a.local != nil {
			kept = append(kept, a)
			continue
		}
		session, id := m.engine, a.question.ID
		cmds = append(cmds, func() tea.Msg { _ = session.Answer(id, engine.Cancel()); return nil })
	}
	m.asks = kept
	m.front()
	return m, tea.Batch(cmds...)
}

// expire retira las preguntas cuyo plazo venció: Pi ya las dio por canceladas.
func (m Model) expire() (Model, tea.Cmd) {
	var cmds []tea.Cmd
	kept := m.asks[:0:0]
	for _, a := range m.asks {
		if a.deadline.IsZero() || m.now().Before(a.deadline) {
			kept = append(kept, a)
			continue
		}
		m.note("warning", a.question.Title+" · "+m.w.expired)
		session, id := m.engine, a.question.ID
		cmds = append(cmds, func() tea.Msg { return orderMsg{session.Answer(id, engine.Cancel())} })
	}
	m.asks = kept
	m.front()
	return m, tea.Batch(cmds...)
}

func (m Model) askKey(key tea.KeyPressMsg) (tea.Model, tea.Cmd) {
	current := &m.asks[0]
	value := key.String()
	// esc es siempre la respuesta segura: no espera.
	if value == "esc" {
		return m.reply(engine.Cancel())
	}
	if current.local == nil && m.now().Sub(current.since) < askGrace {
		return m, nil
	}
	switch current.question.Method {
	case engine.AskConfirm, engine.AskSelect:
		choices := m.shown(*current)
		// BLINDAJE -> En una confirmación solo mueven las flechas: una «j» de lo que se estaba
		// escribiendo no puede dejar el cursor sobre «ejecutar».
		if current.question.Method == engine.AskConfirm && (value == "j" || value == "k") {
			return m, nil
		}
		// En una lista que filtra, las letras son el filtro y solo mueven las flechas.
		if current.filterable() {
			switch {
			case value == "backspace":
				if current.text != "" {
					_, size := utf8.DecodeLastRuneInString(current.text)
					current.text, current.cursor = current.text[:len(current.text)-size], 0
				}
				return m, nil
			case value == "ctrl+u":
				current.text, current.cursor = "", 0
				return m, nil
			case key.Text != "":
				current.text, current.cursor = limitRunes(current.text+termtext.Clean(key.Text), 80), 0
				return m, nil
			}
		}
		switch value {
		case "j", "down":
			current.cursor = min(current.cursor+1, max(0, len(choices)-1))
		case "k", "up":
			current.cursor = max(current.cursor-1, 0)
		case "enter":
			switch {
			case len(choices) == 0 && current.filterable():
				return m, nil
			case len(choices) == 0:
				return m.reply(engine.Cancel())
			}
			// Un panel propio recibe la posición de la opción entre todas, no entre las filtradas.
			chosen := choices[current.cursor]
			current.cursor = chosen.index
			return m.reply(chosen.answer)
		}
	case engine.AskInput, engine.AskEditor:
		multiline := current.question.Method == engine.AskEditor
		switch {
		case value == "enter" && !multiline, value == "ctrl+s" && multiline:
			return m.reply(engine.Value(current.text))
		case value == "enter":
			current.text += "\n"
		case value == "backspace":
			if current.text != "" {
				_, size := utf8.DecodeLastRuneInString(current.text)
				current.text = current.text[:len(current.text)-size]
			}
		case value == "ctrl+u":
			current.text = ""
		case key.Text != "":
			current.text = limitRunes(current.text+termtext.Clean(key.Text), inputLimit)
		}
	}
	return m, nil
}

func (m *Model) askPaste(content string) {
	current := &m.asks[0]
	switch current.question.Method {
	case engine.AskInput:
		content = strings.ReplaceAll(content, "\n", " ")
	case engine.AskEditor:
	default:
		return
	}
	current.text = limitRunes(current.text+termtext.Clean(content), inputLimit)
}

// heading separa el título del panel de lo que se pregunta: un título corto es el encabezado;
// una pregunta entera va debajo, con un encabezado genérico.
func (m Model) heading(title string) (string, string) {
	name := headingPrefix.ReplaceAllString(strings.TrimSpace(title), "")
	if name == "" || strings.ContainsAny(name, "?¿\n") || utf8.RuneCountInString(name) > headingLimit {
		return m.w.decision, title
	}
	return strings.ToUpper(name), ""
}

// panel pinta la pregunta en curso. Si no cabe en rows líneas se recorta su texto, nunca las
// opciones ni las teclas.
func (m Model) panel(width, rows int) []string {
	p, current := m.p, m.asks[0]
	q := current.question
	head, question := m.heading(q.Title)
	title := p.Heading(1, head)
	if len(m.asks) > 1 {
		title += p.Fg(brand.Faint, "  · "+m.w.position(1, len(m.asks)))
	}

	var text []string
	for _, paragraph := range []string{question, q.Message} {
		for _, line := range strings.Split(paragraph, "\n") {
			if strings.TrimSpace(line) != "" {
				text = append(text, m.wrapped(line, width)...)
			}
		}
	}

	// lead son las líneas fijas sobre los controles: lo escrito en una lista que filtra.
	var controls, lead []string
	keys := m.w.keysChoose
	switch q.Method {
	case engine.AskConfirm, engine.AskSelect:
		choices := m.shown(current)
		labels := 0
		for _, c := range choices {
			labels = max(labels, ansi.StringWidth(c.label))
		}
		// Las etiquetas cortas comparten columna con sitio, como en la maqueta.
		labels = min(max(labels, 16), max(8, width/2))
		for index, c := range choices {
			label := ansi.Truncate(c.label, labels, "…")
			label += strings.Repeat(" ", labels-ansi.StringWidth(label))
			note := ""
			if c.note != "" {
				note = ansi.Truncate(c.note, max(0, width-2-labels-2), "…")
			}
			if index != current.cursor {
				controls = append(controls, strings.TrimRight("  "+p.Fg(brand.Muted, label)+"  "+p.Fg(brand.Faint, note), " "))
				continue
			}
			line := p.Fg(brand.Yellow, "▸") + " " + p.Bold(p.Fg(brand.Concrete, label)) + "  " + p.Fg(brand.Faint, note)
			if p.Color {
				line = p.Bg(brand.FocusBand, line+strings.Repeat(" ", max(0, width-ansi.StringWidth(line))))
			}
			controls = append(controls, strings.TrimRight(line, " "))
		}
		switch {
		case q.Title == guardTitle:
			keys = m.w.keysGuard
		case q.Method == engine.AskConfirm:
			keys = m.w.keysConfirm
		case current.filterable():
			keys = m.w.keysFilter
			if len(choices) == 0 {
				controls = []string{p.Fg(brand.Faint, m.w.noMatches)}
			}
			if current.text != "" {
				lead = []string{m.field(current.text, "", width), ""}
			}
		}
	case engine.AskInput:
		keys = m.w.keysAnswer
		controls = []string{m.field(current.text, q.Placeholder, width)}
	case engine.AskEditor:
		keys = m.w.keysEditor
		lines := strings.Split(current.text, "\n")
		for index, line := range lines {
			shown := p.Fg(brand.Concrete, ansi.Truncate(line, width-1, "…"))
			if index == len(lines)-1 {
				shown += m.cursor()
			}
			controls = append(controls, shown)
		}
	}
	if !current.deadline.IsZero() {
		left := int(current.deadline.Sub(m.now()).Seconds() + 0.999)
		keys += " · " + m.w.seconds(max(0, left))
	}

	// Regla, encabezado y teclas con sus respiros son fijos. Después mandan los controles: de
	// una lista larga se ve la ventana que contiene la opción elegida, y de un editor, el final.
	// El texto de la pregunta ocupa lo que quede.
	// (Con sitio, una línea en blanco separa además la conversación de la regla.)
	const frame = 7
	if room := max(1, rows-frame-len(lead)); len(controls) > room {
		start := len(controls) - room
		if q.Method != engine.AskEditor {
			start = min(max(0, current.cursor-room/2), start)
		}
		controls = controls[start : start+room]
	}
	controls = append(lead, controls...)
	if room := rows - frame - len(controls) - 1; len(text) > max(0, room) {
		text = text[:max(0, room)]
	}
	lines := []string{p.Fg(brand.Structure, strings.Repeat("─", width)), "", title, ""}
	if len(text) > 0 {
		for _, line := range text {
			lines = append(lines, p.Fg(brand.Concrete, line))
		}
		lines = append(lines, "")
	}
	lines = append(lines, controls...)
	lines = append(lines, "", p.Fg(brand.Faint, ansi.Truncate(keys, width, "…")), "")
	if len(lines) < rows {
		lines = append([]string{""}, lines...)
	}
	return lines
}

func limitRunes(text string, limit int) string {
	if utf8.RuneCountInString(text) <= limit {
		return text
	}
	return string([]rune(text)[:limit])
}
