package tui

// =============================================================================
// [UI] MARKDOWN DE LA RESPUESTA
// Lo justo para leer lo que escribe el modelo con el estilo de n_ein: párrafos,
// títulos, listas, tablas, código, citas y énfasis, con los colores del tema
// ein de Pi. Se pinta mientras llega, así que un énfasis o un bloque sin cerrar
// se enseña tal cual, sin perder texto. El razonamiento va todo en su tono
// apagado, sin colores.
// =============================================================================

import (
	"regexp"
	"strings"

	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
)

var (
	headingLine = regexp.MustCompile(`^#{1,6}\s+(.*)$`)
	// sectionLine es un título de sección de n_ein: dos barras y dos o tres cifras.
	sectionLine = regexp.MustCompile(`^//\s?\d{2,3}(?:\W|$)`)
	itemLine    = regexp.MustCompile(`^(\s*)([-*+]|\d+[.)])\s+(.*)$`)
	ruleLine    = regexp.MustCompile(`^\s*(-{3,}|\*{3,}|_{3,})\s*$`)
	// Énfasis cerrado y pegado a su texto; un `*` suelto o un `_` dentro de un nombre no lo son.
	inline = regexp.MustCompile("`[^`]+`|\\*\\*[^\\s*](?:[^*]*[^\\s*])?\\*\\*|__[^\\s_](?:[^_]*[^\\s_])?__|\\*[^\\s*](?:[^*]*[^\\s*])?\\*|\\b_[^\\s_](?:[^_]*[^\\s_])?_\\b|\\[[^\\]]+\\]\\([^)\\s]+\\)")
	link   = regexp.MustCompile(`^\[([^\]]+)\]\(([^)\s]+)\)$`)
)

// sectionHeading reconoce un título de sección escrito sin su marca de Markdown («// 001 Qué
// cambia») y lo devuelve limpio: el modelo no siempre pone los «##», y a veces lo deja en negrita.
// Los casos, compartidos con Pi, están en tests/fixtures/section-headings.json.
func sectionHeading(raw string) (string, bool) {
	indent := len(raw) - len(strings.TrimLeft(raw, " "))
	// Con cuatro espacios o un tabulador es código.
	if indent > 3 {
		return "", false
	}
	line := strings.TrimRight(raw[indent:], " \t")
	for _, mark := range []string{"**", "__"} {
		if strings.HasPrefix(line, mark) {
			line = strings.TrimSpace(strings.Replace(line[len(mark):], mark, "", 1))
		}
	}
	return line, sectionLine.MatchString(line)
}

func (m Model) spans(text string) []span {
	var out []span
	for {
		at := inline.FindStringIndex(text)
		if at == nil {
			break
		}
		if at[0] > 0 {
			out = append(out, span{text: text[:at[0]]})
		}
		token := text[at[0]:at[1]]
		switch {
		case token[0] == '`':
			// Sin color, las comillas son lo único que distingue el código.
			if m.p.Color {
				token = token[1 : len(token)-1]
			}
			out = append(out, span{text: token, code: true})
		case strings.HasPrefix(token, "**"), strings.HasPrefix(token, "__"):
			out = append(out, span{text: token[2 : len(token)-2], bold: true})
		case token[0] == '[':
			parts := link.FindStringSubmatch(token)
			out = append(out, span{text: parts[1], link: true})
			if parts[1] != parts[2] {
				out = append(out, span{text: " (" + parts[2] + ")", url: true})
			}
		default:
			out = append(out, span{text: token[1 : len(token)-1]})
		}
		text = text[at[1]:]
	}
	if text != "" {
		out = append(out, span{text: text})
	}
	return out
}

type span struct {
	text       string
	bold, code bool
	// head es un título; link, el texto de un enlace y url, su dirección; quote, una cita.
	head, link, url, quote bool
	// dim apaga el trozo entero: es el tono del razonamiento.
	dim bool
}

func (m Model) paint(s span, text string) string {
	switch {
	case s.dim && s.bold:
		return m.p.Bold(m.p.Fg(brand.Faint, text))
	case s.dim:
		return m.p.Fg(brand.Faint, text)
	case s.head:
		return m.p.Bold(m.p.Fg(brand.Yellow, text))
	case s.code:
		return m.p.Fg(brand.Yellow, text)
	case s.link:
		return m.p.Fg(brand.YellowDim, text)
	case s.url:
		return m.p.Fg(brand.Faint, text)
	case s.quote:
		return m.p.Fg(brand.Muted, text)
	case s.bold:
		return m.p.Bold(m.p.Fg(brand.Concrete, text))
	}
	return m.p.Fg(brand.Concrete, text)
}

// flow reparte los trozos en líneas de ancho width; las siguientes a la primera llevan sangría.
func (m Model) flow(spans []span, width int, first, rest string) []string {
	dim := len(spans) > 0 && spans[0].dim
	type word struct {
		span
		space bool
	}
	var words []word
	for _, s := range spans {
		for _, field := range strings.SplitAfter(s.text, " ") {
			trimmed := strings.TrimRight(field, " ")
			if trimmed != "" {
				piece := s
				piece.text = trimmed
				words = append(words, word{span: piece})
			}
			if trimmed != field {
				words = append(words, word{span: s, space: true})
			}
		}
	}
	var lines []string
	line, used, prefix := "", 0, first
	room := func() int { return max(1, width-ansi.StringWidth(prefix)) }
	flush := func() {
		lines = append(lines, strings.TrimRight(prefix+line, " "))
		line, used, prefix = "", 0, rest
	}
	pending := ""
	for _, w := range words {
		if w.space {
			if used > 0 {
				pending = " "
			}
			continue
		}
		text := w.text
		for {
			size := ansi.StringWidth(text)
			if used+len(pending)+size <= room() {
				line += m.paint(span{dim: dim}, pending) + m.paint(w.span, text)
				used += len(pending) + size
				break
			}
			if used > 0 {
				flush()
				pending = ""
				continue
			}
			// Una palabra más larga que la línea se parte.
			head := ansi.Truncate(text, room(), "")
			line, used = m.paint(w.span, head), ansi.StringWidth(head)
			text = text[len(head):]
			flush()
			if text == "" {
				break
			}
		}
		pending = ""
	}
	if used > 0 || len(lines) == 0 {
		flush()
	}
	return lines
}

// markdown pinta el texto en líneas de ancho width.
func (m Model) markdown(text string, width int) []string {
	return m.rendered(text, width, false)
}

// rendered pinta markdown; con dim, todo en el tono apagado del razonamiento.
func (m Model) rendered(text string, width int, dim bool) []string {
	p := m.p
	tone := func(spans []span) []span {
		for index := range spans {
			spans[index].dim = dim
		}
		return spans
	}
	var lines []string
	var paragraph []string
	first, rest := "", ""
	close := func() {
		if len(paragraph) == 0 {
			return
		}
		lines = append(lines, m.flow(tone(m.spans(strings.Join(paragraph, " "))), width, first, rest)...)
		paragraph, first, rest = nil, "", ""
	}
	blank := func() {
		if len(lines) > 0 && lines[len(lines)-1] != "" {
			lines = append(lines, "")
		}
	}
	fenced, comment := false, false
	var lang *syntax
	patch := false
	var table []string
	closeTable := func() {
		if len(table) > 0 {
			lines = append(lines, m.table(table, width, dim)...)
			table = nil
		}
	}
	for _, raw := range strings.Split(text, "\n") {
		trimmed := strings.TrimSpace(raw)
		if strings.HasPrefix(trimmed, "```") {
			close()
			closeTable()
			fenced, comment = !fenced, false
			// Del rótulo cuenta la primera palabra: lo demás son atributos del bloque.
			tag := ""
			if fields := strings.Fields(strings.ToLower(strings.TrimLeft(trimmed, "`"))); len(fields) > 0 {
				tag = fields[0]
			}
			lang, patch = languageOf(tag), tag == "diff" || tag == "patch"
			// El bloque se abre diciendo su lenguaje, apagado: es estructura, no código.
			if fenced && tag != "" {
				lines = append(lines, p.Fg(brand.Structure, "┌─")+" "+p.Fg(brand.Faint, ansi.Truncate(tag, max(1, width-3), "…")))
			}
			continue
		}
		if fenced {
			code := strings.ReplaceAll(raw, "\t", "    ")
			switch {
			case dim:
				code = p.Fg(brand.Faint, code)
			case patch:
				code = m.diffLine(code)
			default:
				code = m.highlight(lang, code, &comment)
			}
			lines = append(lines, p.Fg(brand.Structure, "│")+" "+ansi.Truncate(code, max(1, width-2), "…"))
			continue
		}
		if strings.HasPrefix(trimmed, "|") {
			close()
			table = append(table, trimmed)
			continue
		}
		closeTable()
		section, isSection := sectionHeading(raw)
		switch {
		case trimmed == "":
			close()
			blank()
		case ruleLine.MatchString(raw):
			close()
			lines = append(lines, p.Fg(brand.Structure, strings.Repeat("─", width)))
		case headingLine.MatchString(trimmed), isSection:
			close()
			title := section
			if !isSection {
				title = headingLine.FindStringSubmatch(trimmed)[1]
			}
			lines = append(lines, m.flow(tone([]span{{text: title, bold: true, head: true}}), width, "", "")...)
		case strings.HasPrefix(trimmed, ">"):
			close()
			quote := strings.TrimSpace(strings.TrimPrefix(trimmed, ">"))
			edge := brand.Yellow
			if dim {
				edge = brand.Structure
			}
			bar := p.Fg(edge, "▏") + " "
			lines = append(lines, m.flow(tone([]span{{text: quote, quote: true}}), width, bar, bar)...)
		case itemLine.MatchString(raw):
			close()
			parts := itemLine.FindStringSubmatch(raw)
			indent := strings.Repeat(" ", min(len(parts[1]), 8))
			marker := parts[2]
			if len(marker) == 1 {
				marker = "·"
			}
			bullet := brand.Yellow
			if dim {
				bullet = brand.Faint
			}
			first = indent + p.Fg(bullet, marker) + " "
			rest = indent + strings.Repeat(" ", ansi.StringWidth(marker)+1)
			paragraph = []string{parts[3]}
		default:
			paragraph = append(paragraph, trimmed)
		}
	}
	close()
	closeTable()
	for len(lines) > 0 && lines[len(lines)-1] == "" {
		lines = lines[:len(lines)-1]
	}
	return lines
}

// ----------------------------------------------------------------------------
// TABLAS
// ----------------------------------------------------------------------------

var tableRule = regexp.MustCompile(`^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$`)

// cells parte una fila `| a | b |` en sus celdas.
func cells(row string) []string {
	row = strings.TrimSuffix(strings.TrimPrefix(strings.TrimSpace(row), "|"), "|")
	parts := strings.Split(strings.ReplaceAll(row, `\|`, "\x00"), "|")
	for index := range parts {
		parts[index] = strings.TrimSpace(strings.ReplaceAll(parts[index], "\x00", "|"))
	}
	return parts
}

// table pinta una tabla con sus columnas alineadas. Cada columna ocupa lo que pide su celda más
// ancha; si la tabla no cabe, las columnas anchas ceden y sus celdas se parten en líneas.
func (m Model) table(rows []string, width int, dim bool) []string {
	p := m.p
	var grid [][][]span
	header := false
	columns := 0
	for index, row := range rows {
		if tableRule.MatchString(row) {
			header = header || index == 1
			continue
		}
		var parsed [][]span
		for _, cell := range cells(row) {
			spans := m.spans(cell)
			for at := range spans {
				spans[at].dim = dim
				spans[at].bold = spans[at].bold || (len(grid) == 0 && index == 0)
			}
			parsed = append(parsed, spans)
		}
		columns = max(columns, len(parsed))
		grid = append(grid, parsed)
	}
	const gap = 3
	room := width - gap*(columns-1)
	// Con demasiadas columnas para el ancho, la tabla se deja como llegó: partirla no la aclara.
	if columns == 0 || room < columns*4 {
		var raw []string
		for _, row := range rows {
			raw = append(raw, p.Fg(brand.Concrete, ansi.Truncate(row, width, "…")))
		}
		return raw
	}
	widths := make([]int, columns)
	for _, row := range grid {
		for column, cell := range row {
			size := 0
			for _, s := range cell {
				size += ansi.StringWidth(s.text)
			}
			widths[column] = max(widths[column], size, 1)
		}
	}
	// La columna más ancha cede de uno en uno hasta que la tabla cabe.
	for total := 0; ; {
		total = 0
		widest := 0
		for column, size := range widths {
			total += size
			if size > widths[widest] {
				widest = column
			}
		}
		if total <= room || widths[widest] <= 4 {
			break
		}
		widths[widest]--
	}
	edge := brand.Structure
	bar := " " + p.Fg(edge, "│") + " "
	var lines []string
	wrapped := false
	for index, row := range grid {
		var block [][]string
		height := 1
		for column := range widths {
			var cell []span
			if column < len(row) {
				cell = row[column]
			}
			flowed := m.flow(cell, widths[column], "", "")
			block = append(block, flowed)
			height = max(height, len(flowed))
		}
		wrapped = wrapped || height > 1
		for line := range height {
			var parts []string
			for column, flowed := range block {
				text := ""
				if line < len(flowed) {
					text = flowed[line]
				}
				parts = append(parts, text+strings.Repeat(" ", max(0, widths[column]-ansi.StringWidth(text))))
			}
			lines = append(lines, strings.TrimRight(strings.Join(parts, bar), " "))
		}
		// Bajo la cabecera, y entre filas cuando alguna ocupa varias líneas, va una regla.
		if index < len(grid)-1 && ((index == 0 && header) || wrapped) {
			var parts []string
			for _, size := range widths {
				parts = append(parts, strings.Repeat("─", size))
			}
			lines = append(lines, p.Fg(edge, strings.Join(parts, "─┼─")))
		}
	}
	return lines
}
