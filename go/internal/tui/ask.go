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
	folded   bool
	cursor   int
	text     string
	// deadline es cuándo Pi la dará por cancelada; cero si espera sin plazo.
	deadline time.Time
	// since es cuándo pasó a ser la pregunta que se ve.
	since time.Time
	// tool es la herramienta por la que Pi pregunta, cuando se sabe: al terminar ella, la
	// pregunta ya no espera respuesta.
	tool string
}

type choice struct {
	label, note string
	answer      engine.Answer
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
	// select de Pi reúne el encabezado y el comando en title, sin campo message.
	if title, body, ok := strings.Cut(q.Title, "\n"); ok && title == guardTitle && q.Method == engine.AskSelect {
		q.Title, q.Message = title, body
	}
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
		m.animate(spinFor)
	}
}

// reply cierra la pregunta en curso con una respuesta.
func (m Model) reply(answer engine.Answer) (Model, tea.Cmd) {
	current := m.asks[0]
	id := current.question.ID
	m.asks = m.asks[1:]
	m.front()
	session := m.engine
	return m, func() tea.Msg { return orderMsg{session.Answer(id, answer)} }
}

// dismiss retira las preguntas de una herramienta que ya terminó: Pi las dio por cerradas sin
// avisar, y contestarlas ahora no haría nada.
func (m Model) dismiss(tool string) (Model, tea.Cmd) {
	var cmds []tea.Cmd
	kept := m.asks[:0:0]
	for _, a := range m.asks {
		if a.tool != tool {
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
	// Lo anterior se sigue leyendo con la pregunta abierta.
	if m.scrollKey(value) {
		return m, nil
	}
	// esc es siempre la respuesta segura: no espera.
	if value == "esc" {
		return m.reply(engine.Cancel())
	}
	if value == "tab" {
		current.folded = !current.folded
		m.scroll = min(m.scroll, m.maxScroll())
		return m, nil
	}
	if current.folded {
		switch value {
		case "up":
			m.scrollBy(1)
		case "down":
			m.scrollBy(-1)
		}
		return m, nil
	}
	if m.now().Sub(current.since) < askGrace {
		return m, nil
	}
	switch current.question.Method {
	case engine.AskConfirm, engine.AskSelect:
		choices := m.choices(current.question)
		// BLINDAJE -> En una confirmación solo mueven las flechas: una «j» de lo que se estaba
		// escribiendo no puede dejar el cursor sobre «ejecutar».
		if (current.question.Method == engine.AskConfirm || current.question.Title == guardTitle) && (value == "j" || value == "k") {
			return m, nil
		}
		switch value {
		case "j", "down":
			current.cursor = min(current.cursor+1, max(0, len(choices)-1))
		case "k", "up":
			current.cursor = max(current.cursor-1, 0)
		case "enter":
			if len(choices) == 0 {
				return m.reply(engine.Cancel())
			}
			return m.reply(choices[current.cursor].answer)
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
	if current.folded {
		return
	}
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
// opciones ni las teclas. Devuelve también la línea que sigue a su regla.
func (m Model) panel(width, rows int) ([]string, int) {
	p, current := m.p, m.asks[0]
	q := current.question
	remaining := ""
	if !current.deadline.IsZero() {
		left := int(current.deadline.Sub(m.now()).Seconds() + 0.999)
		remaining = " · " + m.w.seconds(max(0, left))
	}
	if current.folded {
		label := m.w.unfoldQuestion + remaining + " · " + strings.Join(strings.Fields(q.Title), " ")
		return []string{p.Fg(brand.Yellow, ansi.Truncate(label, width, "…"))}, 1
	}
	head, question := m.heading(q.Title)
	title := p.Heading(m.spin(current.since, 1), head)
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

	var controls []string
	// at y size son las líneas de la opción elegida dentro de los controles.
	at, size := m.asks[0].cursor, 1
	keys := m.w.keysChoose
	switch q.Method {
	case engine.AskConfirm, engine.AskSelect:
		choices := m.choices(q)
		labels := 0
		for _, c := range choices {
			labels = max(labels, ansi.StringWidth(c.label))
		}
		// Las etiquetas cortas comparten columna con sitio, como en la maqueta.
		labels = min(max(labels, 16), max(8, width/2))
		// Si alguna explicación no cabe junto a su opción, todas van debajo, enteras: quien elige
		// tiene que poder leerlas.
		stacked := false
		for _, c := range choices {
			stacked = stacked || ansi.StringWidth(c.note) > width-2-labels-2
		}
		for index, c := range choices {
			focus := index == current.cursor
			if focus {
				at = len(controls)
			}
			label, note := ansi.Truncate(c.label, labels, "…"), ""
			switch {
			case stacked:
				label = ansi.Truncate(c.label, max(1, width-2), "…")
			case c.note != "":
				label += strings.Repeat(" ", labels-ansi.StringWidth(label))
				note = "  " + p.Fg(brand.Faint, ansi.Truncate(c.note, max(0, width-2-labels-2), "…"))
			}
			line := "  " + p.Fg(brand.Muted, label) + note
			if focus {
				line = p.Fg(brand.Yellow, "▸") + " " + p.Bold(p.Fg(brand.Concrete, label)) + note
				if p.Color {
					line = p.Bg(brand.FocusBand, line+strings.Repeat(" ", max(0, width-ansi.StringWidth(line))))
				}
			}
			controls = append(controls, strings.TrimRight(line, " "))
			if stacked && c.note != "" {
				for _, wrapped := range m.wrapped(c.note, max(1, width-4)) {
					controls = append(controls, "    "+p.Fg(brand.Faint, wrapped))
				}
			}
			if focus {
				size = len(controls) - at
			}
		}
		switch {
		case q.Title == guardTitle:
			keys = m.w.keysGuard
		case q.Method == engine.AskConfirm:
			keys = m.w.keysConfirm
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
	keys += remaining + " · " + m.w.foldQuestion

	// Regla, encabezado y teclas con sus respiros son fijos. Después mandan los controles: de
	// una lista larga se ve la ventana que contiene la opción elegida, y de un editor, el final.
	// El texto de la pregunta ocupa lo que quede.
	// (Con sitio, una línea en blanco separa además la conversación de la regla.)
	const frame = 7
	if room := max(1, rows-frame); len(controls) > room {
		start := len(controls) - room
		if q.Method != engine.AskEditor {
			// La opción elegida se ve entera si cabe, centrada cuando sobra sitio.
			start = min(max(0, at-max(0, room-size)/2), start)
		}
		controls = controls[start : start+room]
	}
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
	lines = append(lines, "", p.Fg(brand.Faint, fitKeys(keys, width)), "")
	if len(lines) < rows {
		return append([]string{""}, lines...), 2
	}
	return lines, 1
}

func limitRunes(text string, limit int) string {
	if utf8.RuneCountInString(text) <= limit {
		return text
	}
	return string([]rune(text)[:limit])
}
