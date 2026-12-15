package tui

// =============================================================================
// [UI] RESPUESTA QUE LLEGA
// Una respuesta llega por trozos y cada trozo la repinta. Componer su markdown
// entero cada vez cuesta en proporción a lo ya escrito; aquí se compone una vez
// lo que ya no puede cambiar y, en cada trozo, solo el final.
// =============================================================================

import "strings"

// stream es lo ya compuesto de una respuesta a medias: las líneas de su principio, hasta un
// corte tras el que el markdown empieza de cero.
type stream struct {
	width, style int
	dim          bool
	// source es el principio ya compuesto, tal como llegó: si el texto deja de empezar así, no vale.
	source string
	lines  []string
}

// settledCut busca en text el último sitio donde el markdown no arrastra nada: tras una línea en
// blanco completa, fuera de un bloque de código. Lo anterior se pinta igual llegue lo que llegue
// después. Devuelve cero si no hay ninguno.
func settledCut(text string) int {
	cut, at, fenced := 0, 0, false
	for {
		end := strings.IndexByte(text[at:], '\n')
		// Una línea sin terminar todavía puede cambiar.
		if end < 0 {
			return cut
		}
		line := strings.TrimSpace(text[at : at+end])
		at += end + 1
		switch {
		case strings.HasPrefix(line, "```"):
			fenced = !fenced
		case line == "" && !fenced:
			cut = at
		}
	}
}

// joined une dos tramos de markdown ya compuestos con la línea en blanco que los separa.
func joined(above, below []string) []string {
	switch {
	case len(above) == 0:
		return below
	case len(below) == 0:
		return above
	}
	return append(append(append(make([]string, 0, len(above)+1+len(below)), above...), ""), below...)
}

// streamed compone el markdown de la entrada index reutilizando su principio ya compuesto.
// Da las mismas líneas que rendered con el texto entero.
func (m Model) streamed(index int, text string, width int, dim bool) []string {
	kept := m.painted.streams[index]
	if kept == nil || kept.width != width || kept.style != m.style || kept.dim != dim || !strings.HasPrefix(text, kept.source) {
		kept = &stream{width: width, style: m.style, dim: dim}
		m.painted.streams[index] = kept
	}
	done := len(kept.source)
	if cut := settledCut(text[done:]); cut > 0 {
		kept.lines = joined(kept.lines, m.rendered(text[done:done+cut], width, dim))
		kept.source = text[:done+cut]
		done += cut
	}
	return joined(kept.lines, m.rendered(text[done:], width, dim))
}
