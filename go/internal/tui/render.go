package tui

// =============================================================================
// [UI] PINTURA DE LA SESIÓN
// Funciones puras: del modelo y el tamaño sale la pantalla. Arriba la cabecera,
// en medio el final de la conversación y abajo la línea de trabajo, la entrada
// y las teclas, siempre en el mismo sitio.
// =============================================================================

import (
	"strings"

	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
)

const (
	textWidth = 100
	minWidth  = 20
)

// total es el ancho útil: el de la terminal menos el margen, con tope para que el texto no se estire.
func (m Model) total() int {
	width := m.width
	if width <= 0 {
		width = 80
	}
	return max(minWidth, min(width-4, textWidth))
}

func (m Model) wrapped(text string, width int) []string {
	return strings.Split(ansi.Wrap(strings.TrimRight(text, "\n"), width, ""), "\n")
}

// awaiting dice si el recibo es el del comando por el que pregunta la guarda: el único en marcha.
func (m Model) awaiting(e entry) bool {
	if e.done || len(m.asks) == 0 || m.asks[0].question.Method != engine.AskConfirm {
		return false
	}
	return len(m.tools) == 1
}

func (m Model) receiptLine(e entry, width int) string {
	p := m.p
	glyph, live := p.Fg(brand.Yellow, "▸"), true
	if m.awaiting(e) {
		glyph = p.Fg(brand.Yellow, "?")
	}
	meta := ""
	if e.done {
		glyph, live = p.Fg(brand.Added, "✓"), false
		if e.failed {
			glyph = p.Fg(brand.Removed, "×")
		}
		meta = "  · " + oneLine(m.outcome(e))
	}
	label, target := m.receipt(e.tool, e.args)
	label = ansi.Truncate(label, labelWidth-1, "…")
	label += strings.Repeat(" ", labelWidth-ansi.StringWidth(label))
	fixed := 2 + labelWidth + 1
	// El objeto es lo que se recorta: el verbo y el resultado se leen de un vistazo.
	meta = ansi.Truncate(meta, max(0, min(ansi.StringWidth(meta), width-fixed-12)), "…")
	target = ansi.Truncate(target, max(0, width-fixed-ansi.StringWidth(meta)), "…")
	color := brand.Muted
	if live {
		color = brand.Concrete
	}
	return glyph + " " + p.Fg(brand.Muted, label) + " " + p.Fg(color, target) + p.Fg(brand.Faint, meta)
}

// body pinta la conversación entera en líneas de ancho width.
func (m Model) body(width int) []string {
	var lines []string
	previous := entryKind(-1)
	for index, e := range m.entries {
		var block []string
		switch e.kind {
		case userEntry:
			for _, line := range m.wrapped(e.text, width-2) {
				block = append(block, m.p.Fg(brand.Structure, "▏")+" "+m.p.Fg(brand.Muted, line))
			}
		case textEntry, thinkingEntry:
			if strings.TrimSpace(e.text) == "" {
				continue
			}
			color := brand.Concrete
			if e.kind == thinkingEntry {
				color = brand.Faint
			}
			for _, line := range m.wrapped(e.text, width) {
				block = append(block, m.p.Fg(color, line))
			}
		case toolEntry:
			block = []string{m.receiptLine(e, width)}
		case noteEntry:
			glyph, color := "·", brand.Faint
			switch e.level {
			case "warning":
				glyph, color = "?", brand.Yellow
			case "error":
				glyph, color = "×", brand.Removed
			}
			for i, line := range m.wrapped(e.text, width-2) {
				prefix := "  "
				if i == 0 {
					prefix = glyph + " "
				}
				block = append(block, m.p.Fg(color, prefix+line))
			}
		}
		// Los recibos y los avisos seguidos van juntos; lo demás respira.
		tight := (e.kind == toolEntry || e.kind == noteEntry) && (previous == toolEntry || previous == noteEntry)
		if index > 0 && len(lines) > 0 && !tight {
			lines = append(lines, "")
		}
		lines = append(lines, block...)
		previous = e.kind
	}
	return lines
}

func (m Model) workingLine() string {
	p := m.p
	if m.closing {
		return p.Fg(brand.Muted, m.w.closing)
	}
	if !m.working() {
		return ""
	}
	elapsed := m.now().Sub(m.since).Seconds()
	word := map[phase]string{thinking: m.w.thinking, writing: m.w.writing, running: m.w.running}[m.phase]
	rest := m.w.seconds(int(elapsed)) + " · " + m.w.stops
	if m.stopping {
		word, rest = m.w.stopping, m.w.seconds(int(elapsed))
	}
	flap := p.Flap(elapsed)
	if p.Color {
		flap = p.Bg(brand.TileCard, " ") + flap + p.Bg(brand.TileCard, " ")
	} else {
		flap = " " + flap + " "
	}
	return flap + "  " + p.Fg(brand.Concrete, word+"…") + "  " + p.Fg(brand.Faint, rest)
}

func (m Model) cursor() string {
	if m.p.Color {
		return m.p.Bg(brand.Concrete, " ")
	}
	return "█"
}

// field pinta una entrada de una línea: `▸`, lo escrito y el cursor, o su texto de ayuda.
func (m Model) field(value, placeholder string, width int) string {
	p := m.p
	prompt := p.Fg(brand.Yellow, "▸") + " "
	room := max(1, width-3)
	if value == "" && placeholder != "" {
		return prompt + p.Fg(brand.Faint, ansi.Truncate(placeholder, room, "…"))
	}
	// De un texto largo se ve el final, que es donde se escribe.
	if extra := ansi.StringWidth(value) - room; extra > 0 {
		value = "…" + ansi.TruncateLeft(value, extra+1, "")
	}
	return prompt + p.Fg(brand.Concrete, value) + m.cursor()
}

func (m Model) inputLine(width int) string {
	placeholder := ""
	switch {
	case m.working():
		placeholder = m.w.busy
	case len(m.entries) == 0:
		placeholder = m.w.invite
	}
	return m.field(m.input, placeholder, width)
}

// screen compone la pantalla entera, con tantas líneas como alto tiene la terminal.
func (m Model) screen() string {
	p, total := m.p, m.total()
	height := m.height
	if height <= 0 {
		height = 24
	}
	left := p.Wordmark() + "   " + p.Fg(brand.Muted, m.w.session)
	right := ansi.Truncate(m.place(), max(0, total-ansi.StringWidth(left)-2), "…")
	header := left + strings.Repeat(" ", max(1, total-ansi.StringWidth(left)-ansi.StringWidth(right))) + p.Fg(brand.Faint, right)

	body := m.body(total)
	if m.gone != nil {
		body = append(body, "", p.Fg(brand.Removed, "× "+m.w.gone))
		for _, line := range m.wrapped(m.gone.Error(), total-2) {
			body = append(body, "  "+p.Fg(brand.Muted, line))
		}
	}
	keys := m.w.keysIdle
	switch {
	case m.gone != nil:
		keys = m.w.keysGone
	case m.working():
		keys = m.w.keysWorking
	}
	foot := []string{
		m.workingLine(), "",
		p.Fg(brand.Structure, strings.Repeat("─", total)),
		m.inputLine(total), "",
		p.Fg(brand.Faint, ansi.Truncate(keys, total, "…")), "",
	}
	// Una pregunta abierta ocupa el sitio de la entrada; al salir o con Pi caído ya no se contesta.
	if len(m.asks) > 0 && !m.closing && m.gone == nil {
		foot = m.panel(total, max(0, height-2))
	}
	room := max(0, height-2-len(foot))
	if len(body) > room {
		body = body[len(body)-room:]
	}
	for len(body) < room {
		body = append(body, "")
	}
	lines := append([]string{header, ""}, body...)
	lines = append(lines, foot...)
	if len(lines) > height {
		lines = lines[len(lines)-height:]
	}
	for i, line := range lines {
		if line != "" {
			lines[i] = "  " + line
		}
	}
	return strings.Join(lines, "\n")
}
