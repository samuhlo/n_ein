package tui

// =============================================================================
// [UI] MARKDOWN DE LA RESPUESTA
// Lo justo para leer lo que escribe el modelo con el estilo de n_ein: párrafos,
// títulos, listas, código, citas y énfasis. Se pinta mientras llega, así que un
// énfasis o un bloque sin cerrar se enseña tal cual, sin perder texto.
// =============================================================================

import (
	"regexp"
	"strings"

	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
)

var (
	headingLine = regexp.MustCompile(`^#{1,6}\s+(.*)$`)
	itemLine    = regexp.MustCompile(`^(\s*)([-*+]|\d+[.)])\s+(.*)$`)
	ruleLine    = regexp.MustCompile(`^\s*(-{3,}|\*{3,}|_{3,})\s*$`)
	// Énfasis cerrado y pegado a su texto; un `*` suelto o un `_` dentro de un nombre no lo son.
	inline = regexp.MustCompile("`[^`]+`|\\*\\*[^\\s*](?:[^*]*[^\\s*])?\\*\\*|__[^\\s_](?:[^_]*[^\\s_])?__|\\*[^\\s*](?:[^*]*[^\\s*])?\\*|\\b_[^\\s_](?:[^_]*[^\\s_])?_\\b|\\[[^\\]]+\\]\\([^)\\s]+\\)")
	link   = regexp.MustCompile(`^\[([^\]]+)\]\(([^)\s]+)\)$`)
)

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
			if parts[1] == parts[2] {
				out = append(out, span{text: parts[1]})
			} else {
				out = append(out, span{text: parts[1] + " (" + parts[2] + ")"})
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
	// dim apaga el trozo entero: es el tono del razonamiento.
	dim bool
}

func (m Model) paint(s span, text string) string {
	switch {
	case s.dim && s.bold:
		return m.p.Bold(m.p.Fg(brand.Faint, text))
	case s.dim:
		return m.p.Fg(brand.Faint, text)
	case s.code:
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
				words = append(words, word{span: span{text: trimmed, bold: s.bold, code: s.code, dim: s.dim}})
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
	fenced := false
	for _, raw := range strings.Split(text, "\n") {
		trimmed := strings.TrimSpace(raw)
		if strings.HasPrefix(trimmed, "```") {
			close()
			fenced = !fenced
			continue
		}
		if fenced {
			lines = append(lines, p.Fg(brand.Structure, "│")+" "+p.Fg(brand.Muted, ansi.Truncate(strings.ReplaceAll(raw, "\t", "    "), max(1, width-2), "…")))
			continue
		}
		switch {
		case trimmed == "":
			close()
			blank()
		case ruleLine.MatchString(raw):
			close()
			lines = append(lines, p.Fg(brand.Structure, strings.Repeat("─", width)))
		case headingLine.MatchString(trimmed):
			close()
			title := headingLine.FindStringSubmatch(trimmed)[1]
			lines = append(lines, m.flow(tone([]span{{text: title, bold: true}}), width, "", "")...)
		case strings.HasPrefix(trimmed, "|"):
			close()
			lines = append(lines, p.Fg(brand.Concrete, ansi.Truncate(trimmed, width, "…")))
		case strings.HasPrefix(trimmed, ">"):
			close()
			quote := strings.TrimSpace(strings.TrimPrefix(trimmed, ">"))
			bar := p.Fg(brand.Structure, "▏") + " "
			lines = append(lines, m.flow(tone([]span{{text: quote, code: true}}), width, bar, bar)...)
		case itemLine.MatchString(raw):
			close()
			parts := itemLine.FindStringSubmatch(raw)
			indent := strings.Repeat(" ", min(len(parts[1]), 8))
			marker := parts[2]
			if len(marker) == 1 {
				marker = "·"
			}
			first = indent + p.Fg(brand.Muted, marker) + " "
			rest = indent + strings.Repeat(" ", ansi.StringWidth(marker)+1)
			paragraph = []string{parts[3]}
		default:
			paragraph = append(paragraph, trimmed)
		}
	}
	close()
	for len(lines) > 0 && lines[len(lines)-1] == "" {
		lines = lines[:len(lines)-1]
	}
	return lines
}
