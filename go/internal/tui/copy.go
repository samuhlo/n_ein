package tui

// =============================================================================
// [UI] COPIAR
// Por SSH el único portapapeles que llega a la máquina de quien mira es el de
// la terminal (OSC 52). Con el foco en un bloque, `y` copia la respuesta tal
// como la escribió el modelo, o la salida de un recibo, y `c`, solo el código.
// Donde la terminal no lo deja pasar, lo copiado va a un fichero.
// =============================================================================

import (
	"os"
	"strings"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"
)

// clipboard devuelve cómo se copia en esta sesión: al portapapeles de la terminal o, si se
// pidió, a un fichero que solo lee su dueño.
func clipboard(options Options) func(text string) tea.Cmd {
	if options.CopyTo == "" {
		return tea.SetClipboard
	}
	return func(text string) tea.Cmd {
		return func() tea.Msg {
			if !strings.HasSuffix(text, "\n") {
				text += "\n"
			}
			return orderMsg{os.WriteFile(options.CopyTo, []byte(text), 0o600)}
		}
	}
}

// codeBlocks devuelve lo que hay dentro de cada bloque de código de un markdown, sin sus
// vallas. Un bloque que no se cerró cuenta hasta el final.
func codeBlocks(markdown string) []string {
	var blocks []string
	var current []string
	fenced := false
	for _, line := range strings.Split(markdown, "\n") {
		if strings.HasPrefix(strings.TrimSpace(line), "```") {
			if fenced {
				blocks = append(blocks, strings.Join(current, "\n"))
			}
			fenced, current = !fenced, nil
			continue
		}
		if fenced {
			current = append(current, line)
		}
	}
	if fenced && len(current) > 0 {
		blocks = append(blocks, strings.Join(current, "\n"))
	}
	return blocks
}

// copyable es lo que se copia del bloque elegido: de una respuesta, su texto; de un recibo, su
// salida o, si no dejó ninguna, lo que se ve de él.
func (m Model) copyable(index int) string {
	e := m.entries[index]
	if e.kind == textEntry {
		return strings.TrimSpace(e.text)
	}
	// De una racha plegada lo que hay es su fila: la salida de su primer recibo no es la suya.
	if output := strings.TrimRight(e.output, "\n"); output != "" && !m.foldedAt(index) {
		return output
	}
	body := m.body(m.total())
	start, size := body.starts[index], body.sizes[index]
	return ansi.Strip(strings.Join(body.lines[start:start+size], "\n"))
}

// yank copia text y lo dice; con nada que copiar dice eso.
func (m Model) yank(text, nothing string) (tea.Model, tea.Cmd) {
	if text == "" {
		m.say("warning", nothing)
		return m, nil
	}
	lines := strings.Count(text, "\n") + 1
	if m.options.CopyTo != "" {
		m.say("info", m.w.copiedTo(m.options.CopyTo, lines))
	} else {
		m.say("info", m.w.copied(lines))
	}
	return m, m.copy(text)
}
