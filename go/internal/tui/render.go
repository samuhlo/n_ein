package tui

// =============================================================================
// [UI] PINTURA DE LA SESIÓN
// Funciones puras: del modelo y el tamaño sale la pantalla. Arriba la cabecera,
// en medio la conversación (su final, o el tramo que se esté leyendo) y abajo
// la línea de trabajo, la entrada y las teclas, siempre en el mismo sitio.
// =============================================================================

import (
	"fmt"
	"regexp"
	"strings"

	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
)

const (
	minWidth = 20
	// Por debajo de este tamaño no cabe ni la entrada con su regla: se dice y se espera.
	smallestWidth, smallestHeight = 40, 10
	// wheelLines es lo que desplaza un paso de rueda o una flecha con mayúsculas.
	wheelLines = 3
	// askSmallest es lo menos que ocupa una pregunta: su marco y una línea de opciones.
	askSmallest = 8
	// outputLimit acota la salida desplegada de un recibo.
	outputLimit = 40
	// causeLines acota la causa de una caída, que puede traer la salida entera del lanzador.
	causeLines = 6
)

// total es el ancho de la conversación: el de la terminal menos el margen y, si está, el carril.
func (m Model) total() int {
	width := m.width
	if width <= 0 {
		width = 80
	}
	if m.railShown() {
		width -= m.railWidth() + railGap
	}
	return max(minWidth, width-4)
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
		mark := "✓"
		glyph, live = p.Fg(brand.Added, mark), false
		if m.bad(e) {
			mark = "×"
			glyph = p.Fg(brand.Removed, mark)
		}
		meta = "  · " + oneLine(m.outcome(e))
		// Recién terminado, su marca gira hasta el visto y sigue con el tono de lo vivo.
		if m.settleStep(e.ended) >= 0 {
			glyph, live = m.settling(e.ended, mark, glyph), true
		}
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
		// El encargo es el ancla del turno: una banda del tono de las palas que cruza la conversación.
		for _, line := range m.wrapped(e.text, width-2) {
			row := p.Fg(brand.Faint, "▏") + " " + p.Fg(brand.Concrete, line)
			if p.Color {
				row = p.Bg(brand.TileCard, row+strings.Repeat(" ", max(0, width-ansi.StringWidth(row))))
			}
			lines = append(lines, row)
		}
	case closeEntry:
		parts := []string{m.w.seconds(e.took)}
		if e.used > 0 {
			parts = append(parts, m.w.tools(e.used))
		}
		if e.context >= 0 {
			parts = append(parts, fmt.Sprintf("ctx %d%%", e.context))
		}
		lines = []string{p.Fg(brand.Structure, "✓") + " " + p.Fg(brand.Faint, ansi.Truncate(strings.Join(parts, " · "), max(1, width-2), "…"))}
	case textEntry:
		if strings.TrimSpace(e.text) != "" {
			lines = m.markdown(e.text, width)
		}
	case thinkingEntry:
		switch {
		case strings.TrimSpace(e.text) == "":
		case m.hideThinking:
			lines = []string{p.Fg(brand.Faint, ansi.Truncate("· "+m.w.thinkingHidden, width, "…"))}
		default:
			lines = m.rendered(strings.TrimSpace(e.text), width, true)
		}
	case toolEntry:
		lines = []string{m.receiptLine(e, width)}
		if e.open || m.unfolded {
			output := m.toolOutput(e)
			hidden := len(output) - outputLimit
			if hidden > 0 {
				output = output[:outputLimit]
			}
			for _, line := range output {
				lines = append(lines, "  "+p.Fg(brand.Structure, "│")+" "+ansi.Truncate(line, max(1, width-4), "…"))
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

// ownBand reconoce el fondo que una línea trae puesto: dónde empieza y dónde acaba.
var ownBand = regexp.MustCompile(`\x1b\[4(?:8;2;\d+;\d+;\d+|9)m`)

var grepHit = regexp.MustCompile(`^([^:\s][^:]*:\d+:)(.*)$`)

// toolOutput son las líneas, ya pintadas, de lo que hizo una herramienta: el diff de una edición,
// el fichero leído o escrito con su resaltado, dónde encontró algo una búsqueda. De lo demás, su
// salida tal cual.
func (m Model) toolOutput(e entry) []string {
	p := m.p
	split := func(text string) []string {
		return strings.Split(strings.ReplaceAll(strings.TrimRight(text, "\n"), "\t", "    "), "\n")
	}
	code := func(content string) []string {
		lang, comment := languageOf(rawPath(e.args)), false
		var lines []string
		for _, line := range split(content) {
			// Un fichero que no es código conocido va en el tono de cualquier salida.
			if lang == nil {
				lines = append(lines, p.Fg(brand.Muted, line))
				continue
			}
			lines = append(lines, m.highlight(lang, line, &comment))
		}
		return lines
	}
	var lines []string
	switch diff := text(e.details["diff"]); {
	case e.tool == "edit" && strings.TrimSpace(diff) != "":
		for _, line := range split(diff) {
			lines = append(lines, m.diffLine(line))
		}
	case e.tool == "read" && !e.failed:
		lines = code(e.output)
	case e.tool == "write" && !e.failed && text(e.args["content"]) != "":
		lines = code(text(e.args["content"]))
	case e.tool == "grep":
		for _, line := range split(e.output) {
			if hit := grepHit.FindStringSubmatch(line); hit != nil {
				lines = append(lines, p.Fg(brand.Faint, hit[1])+p.Fg(brand.Concrete, hit[2]))
				continue
			}
			lines = append(lines, p.Fg(brand.Muted, line))
		}
	default:
		for _, line := range split(e.output) {
			lines = append(lines, p.Fg(brand.Muted, line))
		}
	}
	return lines
}

// blockAt pinta la entrada que ocupa el sitio index. El texto del mensaje en curso sigue
// llegando: de él se compone solo el final.
func (m Model) blockAt(index int, e entry, width int) []string {
	live := (e.kind == textEntry || e.kind == thinkingEntry) && e.message == m.message
	if !live {
		delete(m.painted.streams, index)
		return m.block(e, width)
	}
	// Con todo el movimiento, de lo que llegó a ráfagas se ve solo lo ya enseñado.
	source, paced := e.text, m.pacing(&e)
	if paced {
		source = source[:min(e.seen, len(source))]
	}
	switch text := strings.TrimSpace(source); {
	case e.kind == thinkingEntry && m.hideThinking:
		return m.block(e, width)
	case text == "":
		return nil
	case e.kind == thinkingEntry:
		return m.streamed(index, text, width, true)
	}
	lines := m.streamed(index, source, width, false)
	// Un bloque recién abierto, sin lenguaje, no ocupa ninguna línea todavía.
	if !paced || len(lines) == 0 || ansi.StringWidth(lines[len(lines)-1]) >= width {
		return lines
	}
	// Una marca dice dónde se escribe. Las líneas son de lo ya compuesto: se copian antes de tocarlas.
	lines = append([]string{}, lines...)
	lines[len(lines)-1] += m.p.Fg(brand.Muted, "▍")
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
	m.walk(func(index, end, count int) {
		e := m.entries[index]
		var block []string
		// Lo que se asienta o se enseña a ritmo cambia solo con el tiempo: no se guarda.
		settled := (e.kind != toolEntry || e.done) && m.settleStep(e.ended) < 0 && !m.pacing(&e)
		if kept, ok := m.painted.entries[index]; ok && settled && kept.rev == e.rev && kept.width == width && kept.style == m.style && kept.fold == count {
			block = kept.lines
		} else {
			if count > 0 {
				block = []string{m.foldLine(index, end, count, width)}
			} else {
				block = m.blockAt(index, e, width)
			}
			if settled {
				m.painted.entries[index] = paintedEntry{rev: e.rev, width: width, style: m.style, fold: count, lines: block}
			}
		}
		if len(block) == 0 {
			return
		}
		// Los recibos y los avisos seguidos van juntos; lo demás respira.
		// El razonamiento oculto es una línea más entre ellos.
		kind := e.kind
		if kind == thinkingEntry && m.hideThinking {
			kind = noteEntry
		}
		tight := (kind == toolEntry || kind == noteEntry) && (previous == toolEntry || previous == noteEntry)
		if len(out.lines) > 0 && !tight {
			out.lines = append(out.lines, "")
		}
		out.starts[index], out.sizes[index] = len(out.lines), len(block)
		out.lines = append(out.lines, block...)
		previous = kind
	})
	return out
}

// workingLine es la fila sobre la entrada: qué hace ein mientras trabaja y, a su lado o sola,
// el aviso pasajero que haya.
func (m Model) workingLine() string {
	line, said := m.workLine(), m.toastLine()
	switch {
	case line == "":
		return said
	case said == "":
		return line
	}
	return line + "   " + said
}

func (m Model) workLine() string {
	p := m.p
	if m.closing {
		return p.Fg(brand.Muted, m.w.closing)
	}
	if !m.working() && !m.compacting {
		return ""
	}
	elapsed := m.now().Sub(m.since).Seconds()
	word := map[phase]string{thinking: m.w.thinking, writing: m.w.writing, running: m.activity, retrying: m.w.retrying}[m.phase]
	took := m.w.seconds(int(elapsed))
	// Lo que el modelo lleva escrito en el turno, desde la última medida.
	if written := m.rail.stats.Output - m.turnOutput; written > 0 {
		took += " · ↓ " + m.w.tokens(written)
	}
	rest := took + " · " + m.w.stops
	switch {
	case m.stopping:
		word, rest = m.w.stopping, took
	case m.compacting:
		word = m.w.compacting
		if !m.working() {
			elapsed, rest = float64(m.now().UnixMilli()%60000)/1000, ""
		}
	}
	flap := p.Flap(elapsed)
	// Sin movimiento la pala se queda en la marca: se reconoce el estado y no gira nada.
	if m.motion == MotionOff {
		flap = p.Fg(brand.Yellow, "_")
		if p.Color {
			flap = p.Bg(brand.TileCard, flap)
		}
	}
	if p.Color {
		flap = p.Bg(brand.TileCard, " ") + flap + p.Bg(brand.TileCard, " ")
	} else {
		flap = " " + flap + " "
	}
	line := flap + "  " + m.shimmer(word+"…", elapsed)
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

// field pinta la entrada de una línea de un panel: `▸`, lo escrito y el cursor, o su texto de ayuda.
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

// foot compone lo que va bajo la conversación: la línea de trabajo, lo que espera en la cola,
// la regla, el editor con su lista si la hay y las teclas. Devuelve también en qué línea
// empieza el editor, para colocar el cursor.
func (m Model) foot(total, height int) ([]string, int) {
	lines, offset := m.footLines(total, height)
	// Con el carril plegado, su resumen cierra la pantalla bajo las teclas.
	if status := m.statusLines(total); len(status) > 0 && len(lines) > 0 {
		lines = append(append(lines[:len(lines)-1:len(lines)-1], status...), "")
	}
	return lines, offset
}

// asking dice si hay una pregunta que contestar en pantalla; al salir o con Pi caído ya no.
func (m Model) asking() bool {
	return len(m.asks) > 0 && !m.closing && m.gone == nil
}

func (m Model) footLines(total, height int) ([]string, int) {
	p := m.p
	// Las teclas no comparten fila con el carril: tienen la pantalla entera.
	across := total
	if m.railShown() {
		across += railGap + m.railWidth()
	}
	// Una pregunta abierta ocupa el sitio de la entrada; si no, la búsqueda o la vista que haya.
	if m.asking() {
		return askLayer{}.foot(m, total, across, height)
	}
	if m.search != nil {
		return searchLayer{}.foot(m, total, across, height)
	}
	if open := m.view(); open != nil {
		return open.foot(m, total, across, height)
	}
	lines := []string{ansi.Truncate(m.workingLine(), total, "…")}
	for _, queued := range m.queue {
		lines = append(lines, p.Fg(brand.Faint, "· "+m.w.queued+"  ")+p.Fg(brand.Muted, ansi.Truncate(oneLine(queued), max(1, total-len(m.w.queued)-4), "…")))
	}
	lines = append(lines, "", p.Fg(brand.Structure, strings.Repeat("─", total)))
	offset := len(lines)
	lines = append(lines, m.editorLines(total)...)
	keys := m.keys()
	if m.menu != nil && m.editing() {
		lines = append(lines, m.menuLines(total, height-len(lines)-6)...)
		keys = m.w.keysSlash
		if m.menu.kind == fileMenu {
			keys = m.w.keysFile
		}
	}
	return append(lines, "", p.Fg(brand.Faint, fitKeys(keys, across)), ""), offset
}

// fitKeys deja las teclas que caben en width. Van de más a menos necesaria y ceden enteras por
// el final: una tecla a medias no dice nada. Si no cabe ni la primera, esa se recorta.
func fitKeys(keys string, width int) string {
	if ansi.StringWidth(keys) <= width {
		return keys
	}
	parts := strings.Split(keys, " · ")
	for len(parts) > 1 {
		parts = parts[:len(parts)-1]
		if kept := strings.Join(parts, " · "); ansi.StringWidth(kept) <= width {
			return kept
		}
	}
	return ansi.Truncate(parts[0], max(0, width), "…")
}

// thumbRows dice qué filas de la conversación ocupa lo que se ve, de first a last, cuando hay
// más de lo que cabe: room filas a la vista de total, la primera de ellas en top. Con todo a la
// vista no hay tramo y last es menor que first.
func thumbRows(top, room, total int) (first, last int) {
	if room <= 0 || total <= room {
		return 0, -1
	}
	size := max(1, room*room/total)
	first = top * (room - size) / (total - room)
	return first, first + size - 1
}

func (m Model) keys() string {
	w := m.w
	switch {
	case m.gone != nil && m.options.Reopen != nil:
		return w.keysReopen
	case m.gone != nil:
		return w.keysGone
	case m.focus:
		return w.keysFocus + " · " + w.keysQuit
	}
	parts := []string{w.keysIdle}
	if m.working() {
		parts = []string{w.keysQueue, w.keysWorking}
	}
	if len(m.tools) > 0 || len(m.stops()) > 0 {
		parts = append(parts, w.tabHint)
	}
	// Lo demás está en la ayuda: el pie lleva solo las teclas del momento.
	parts = append(parts, w.helpKey)
	return strings.Join(append(parts, w.keysQuit), " · ")
}

// goneLines es lo que se añade a la conversación cuando Pi se cae: que se cayó y por qué.
func (m Model) goneLines(total int) []string {
	p := m.p
	lines := []string{"", p.Fg(brand.Removed, "× "+m.w.gone)}
	// De una causa larga se enseña cómo terminó y lo último que dejó dicho.
	cause := m.wrapped(m.gone.Error(), total-2)
	if len(cause) > causeLines {
		cause = append([]string{cause[0], "…"}, cause[len(cause)-causeLines+2:]...)
	}
	for _, line := range cause {
		lines = append(lines, "  "+p.Fg(brand.Muted, line))
	}
	return lines
}

// screen compone la pantalla entera, con tantas líneas como alto tiene la terminal.
func (m Model) screen() string {
	p, total := m.p, m.total()
	height := m.height
	if height <= 0 {
		height = 24
	}
	if m.width > 0 && (m.width < smallestWidth || height < smallestHeight) {
		lines := []string{"", "  " + ansi.Truncate(m.w.tooSmall, max(1, m.width-2), "…"), "  " + ansi.Truncate(fmt.Sprintf("%d×%d", smallestWidth, smallestHeight), max(1, m.width-2), "…")}
		for len(lines) < height {
			lines = append(lines, "")
		}
		return strings.Join(lines[:height], "\n")
	}
	// La cabecera cruza la pantalla entera, también sobre el carril.
	across := total
	if m.railShown() {
		across += railGap + m.railWidth()
	}
	title, open := m.w.session, m.view()
	if open != nil {
		title = open.title(m)
	}
	left := p.Wordmark() + "   " + p.Fg(brand.Muted, title)
	right := ansi.Truncate(m.place(), max(0, across-ansi.StringWidth(left)-2), "…")
	header := left + strings.Repeat(" ", max(1, across-ansi.StringWidth(left)-ansi.StringWidth(right))) + p.Fg(brand.Faint, right)

	content := m.body(total)
	body := content.lines
	// El recibo elegido se marca en el margen, que es donde el revisor pone su cursor.
	marked := -1
	if m.focus {
		if start, ok := content.starts[m.anchored()]; ok {
			marked = start
		}
	}
	if m.gone != nil {
		body = append(append([]string{}, body...), m.goneLines(total)...)
	}

	// Una pregunta abierta ocupa el sitio de la entrada.
	foot, ruleAt := m.foot(total, height)
	ruleAt--
	asking := m.asking()
	room := max(0, height-2-len(foot))
	// Una vista ocupa el sitio de la conversación mientras no haya que contestar nada.
	viewing := open != nil && !asking && m.gone == nil
	if viewing {
		body, marked = open.body(m, total, room)
	} else if m.search != nil && len(m.search.hits) > 0 && !asking && m.gone == nil {
		// La coincidencia en curso lleva la marca del foco.
		marked = m.search.hits[m.search.at]
	}
	if !viewing && m.welcoming() {
		body = m.welcome(total, room)
	}
	scroll := 0
	if !viewing && m.gone == nil {
		scroll = min(m.scroll, max(0, len(body)-room))
	}
	// La regla dice cuánto queda por debajo o, estando al final, que hay más arriba y cómo
	// llegar: en pantalla alterna la terminal no lo enseña con su propio historial.
	hint := ""
	switch {
	case scroll > 0:
		hint = " " + m.w.below(scroll)
	case !viewing && m.gone == nil && len(body) > room && !m.options.NoMouse:
		hint = " " + m.w.above
	case !viewing && m.gone == nil && len(body) > room:
		hint = " " + m.w.aboveKeys
	}
	if hint != "" && ansi.StringWidth(hint) < total && !(asking && m.asks[0].folded) {
		foot[ruleAt] = p.Fg(brand.Structure, strings.Repeat("─", total-ansi.StringWidth(hint))) + p.Fg(brand.Faint, hint)
	}
	top := max(0, len(body)-room-scroll)
	if viewing {
		top = 0
	}
	window := body[top:min(len(body), top+room)]
	// La barra de posición solo acompaña a la conversación: los paneles llevan su propio cursor.
	thumbFirst, thumbLast := 0, -1
	if !viewing && m.gone == nil {
		thumbFirst, thumbLast = thumbRows(top, room, len(body))
	}
	lines := []string{"  " + header, ""}
	for offset, line := range window {
		line = m.marked(line, top+offset)
		switch {
		case top+offset == marked:
			// La línea con el foco lleva una sola banda: si traía la suya, como un encargo, la cede.
			line = p.Fg(brand.Yellow, "▸") + " " + ownBand.ReplaceAllString(line, "")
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
	if m.railShown() {
		// El carril ocupa desde la primera línea de la conversación hasta la última con contenido;
		// las teclas quedan libres debajo.
		rail, chosen := m.railLines(max(0, len(lines)-4))
		edge := 2 + total + railGap/2
		for index := 2; index < len(lines)-2; index++ {
			rule := p.Fg(brand.Structure, "│")
			if at := index - 2; at >= thumbFirst && at <= thumbLast {
				rule = p.Fg(brand.Muted, "┃")
			}
			line := lines[index] + strings.Repeat(" ", max(0, edge-ansi.StringWidth(lines[index]))) + rule
			switch at := index - 2; {
			case at == chosen && at < len(rail):
				picked := p.Fg(brand.Yellow, "▸") + " " + rail[at]
				if p.Color {
					picked = p.Bg(brand.FocusBand, picked+strings.Repeat(" ", max(0, m.railWidth()+2-ansi.StringWidth(picked))))
				}
				line += picked
			case at < len(rail) && rail[at] != "":
				line += "  " + rail[at]
			}
			lines[index] = line
		}
	} else if edge := 2 + total + 1; thumbLast >= thumbFirst && edge < max(m.width, 80) {
		// Sin carril no hay regla que engordar: el tramo va solo, en la última columna.
		for at := thumbFirst; at <= thumbLast && 2+at < len(lines); at++ {
			line := lines[2+at]
			lines[2+at] = line + strings.Repeat(" ", max(0, edge-ansi.StringWidth(line))) + p.Fg(brand.Muted, "┃")
		}
	}
	return strings.Join(lines, "\n")
}
