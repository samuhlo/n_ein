package tui

// =============================================================================
// [UI] PINTURA DE LA SESIÓN
// Funciones puras: del modelo y el tamaño sale la pantalla. Arriba la cabecera,
// en medio la conversación (su final, o el tramo que se esté leyendo) y abajo
// la línea de trabajo, la entrada y las teclas, siempre en el mismo sitio.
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
	// footRows son las líneas fijas bajo la conversación: trabajo, regla, entrada y teclas con sus respiros.
	footRows = 7
	// outputLimit acota la salida desplegada de un recibo.
	outputLimit = 40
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
		if m.bad(e) {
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

// block pinta una entrada en líneas de ancho width.
func (m Model) block(e entry, width int) []string {
	p := m.p
	var lines []string
	switch e.kind {
	case userEntry:
		for _, line := range m.wrapped(e.text, width-2) {
			lines = append(lines, p.Fg(brand.Structure, "▏")+" "+p.Fg(brand.Muted, line))
		}
	case textEntry:
		if strings.TrimSpace(e.text) != "" {
			lines = m.markdown(e.text, width)
		}
	case thinkingEntry:
		if strings.TrimSpace(e.text) != "" {
			for _, line := range m.wrapped(strings.TrimSpace(e.text), width) {
				lines = append(lines, p.Fg(brand.Faint, line))
			}
		}
	case toolEntry:
		lines = []string{m.receiptLine(e, width)}
		if e.open {
			output := strings.Split(strings.TrimRight(e.output, "\n"), "\n")
			hidden := len(output) - outputLimit
			if hidden > 0 {
				output = output[:outputLimit]
			}
			for _, line := range output {
				lines = append(lines, "  "+p.Fg(brand.Structure, "│")+" "+p.Fg(brand.Muted, ansi.Truncate(line, max(1, width-4), "…")))
			}
			if hidden > 0 {
				lines = append(lines, "  "+p.Fg(brand.Faint, m.w.more(hidden)))
			}
		}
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
			lines = append(lines, p.Fg(color, prefix+line))
		}
	}
	return lines
}

// page es la conversación ya compuesta: sus líneas y dónde cae cada entrada.
type page struct {
	lines  []string
	starts map[int]int
	sizes  map[int]int
}

// body compone la conversación entera en líneas de ancho width. Una entrada que no ha
// cambiado reutiliza sus líneas; un recibo en marcha se pinta siempre, porque su glifo
// depende de si se pregunta por él.
func (m Model) body(width int) page {
	out := page{starts: map[int]int{}, sizes: map[int]int{}}
	previous := entryKind(-1)
	for index, e := range m.entries {
		var block []string
		settled := e.kind != toolEntry || e.done
		if kept, ok := m.painted.entries[index]; ok && settled && kept.rev == e.rev && kept.width == width {
			block = kept.lines
		} else {
			block = m.block(e, width)
			if settled {
				m.painted.entries[index] = paintedEntry{rev: e.rev, width: width, lines: block}
			}
		}
		if len(block) == 0 {
			continue
		}
		// Los recibos y los avisos seguidos van juntos; lo demás respira.
		tight := (e.kind == toolEntry || e.kind == noteEntry) && (previous == toolEntry || previous == noteEntry)
		if len(out.lines) > 0 && !tight {
			out.lines = append(out.lines, "")
		}
		out.starts[index], out.sizes[index] = len(out.lines), len(block)
		out.lines = append(out.lines, block...)
		previous = e.kind
	}
	return out
}

func (m Model) workingLine() string {
	p := m.p
	if m.closing {
		return p.Fg(brand.Muted, m.w.closing)
	}
	if !m.working() && !m.compacting {
		return ""
	}
	elapsed := m.now().Sub(m.since).Seconds()
	word := map[phase]string{thinking: m.w.thinking, writing: m.w.writing, running: m.w.running, retrying: m.w.retrying}[m.phase]
	rest := m.w.seconds(int(elapsed)) + " · " + m.w.stops
	switch {
	case m.stopping:
		word, rest = m.w.stopping, m.w.seconds(int(elapsed))
	case m.compacting:
		word = m.w.compacting
		if !m.working() {
			elapsed, rest = float64(m.now().UnixMilli()%60000)/1000, ""
		}
	}
	flap := p.Flap(elapsed)
	if p.Color {
		flap = p.Bg(brand.TileCard, " ") + flap + p.Bg(brand.TileCard, " ")
	} else {
		flap = " " + flap + " "
	}
	line := flap + "  " + p.Fg(brand.Concrete, word+"…")
	if rest != "" {
		line += "  " + p.Fg(brand.Faint, rest)
	}
	return line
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
	if m.focus {
		// Con el foco en los recibos, la entrada espera apagada.
		return m.p.Fg(brand.Structure, "▸") + " " + m.p.Fg(brand.Faint, ansi.Truncate(m.input, max(1, width-3), "…"))
	}
	return m.field(m.input, placeholder, width)
}

func (m Model) keys() string {
	w := m.w
	switch {
	case m.gone != nil:
		return w.keysGone
	case m.focus:
		return w.keysFocus + " · " + w.keysQuit
	}
	parts := []string{w.keysIdle}
	if m.working() {
		parts = []string{w.keysWorking}
	}
	if len(m.tools) > 0 || len(m.receipts()) > 0 {
		parts = append(parts, w.tabHint)
	}
	return strings.Join(append(parts, w.keysQuit), " · ")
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

	content := m.body(total)
	body := content.lines
	// El recibo elegido se marca en el margen, que es donde el revisor pone su cursor.
	marked := -1
	if m.focus {
		if start, ok := content.starts[m.selected]; ok {
			marked = start
		}
	}
	if m.gone != nil {
		body = append(append([]string{}, body...), "", p.Fg(brand.Removed, "× "+m.w.gone))
		for _, line := range m.wrapped(m.gone.Error(), total-2) {
			body = append(body, "  "+p.Fg(brand.Muted, line))
		}
	}

	rule := p.Fg(brand.Structure, strings.Repeat("─", total))
	foot := []string{m.workingLine(), "", rule, m.inputLine(total), "", p.Fg(brand.Faint, ansi.Truncate(m.keys(), total, "…")), ""}
	// Una pregunta abierta ocupa el sitio de la entrada; al salir o con Pi caído ya no se contesta.
	asking := len(m.asks) > 0 && !m.closing && m.gone == nil
	if asking {
		foot = m.panel(total, max(0, height-2))
	}
	room := max(0, height-2-len(foot))
	scroll := 0
	if !asking && m.gone == nil {
		scroll = min(m.scroll, max(0, len(body)-room))
	}
	if scroll > 0 {
		// Cuánto queda por debajo se dice en la regla, sin mover nada.
		hint := " " + m.w.below(scroll)
		foot[2] = p.Fg(brand.Structure, strings.Repeat("─", max(0, total-ansi.StringWidth(hint)))) + p.Fg(brand.Faint, hint)
	}
	top := max(0, len(body)-room-scroll)
	window := body[top:min(len(body), top+room)]
	lines := []string{"  " + header, ""}
	for offset, line := range window {
		switch {
		case top+offset == marked:
			line = p.Fg(brand.Yellow, "▸") + " " + line
			if p.Color {
				line = p.Bg(brand.FocusBand, line+strings.Repeat(" ", max(0, total+2-ansi.StringWidth(line))))
			}
		case line != "":
			line = "  " + line
		}
		lines = append(lines, line)
	}
	for len(lines) < 2+room {
		lines = append(lines, "")
	}
	for _, line := range foot {
		if line != "" {
			line = "  " + line
		}
		lines = append(lines, line)
	}
	if len(lines) > height {
		lines = lines[len(lines)-height:]
	}
	return strings.Join(lines, "\n")
}
