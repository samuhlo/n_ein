package tui

// =============================================================================
// [UI] SESIÓN VACÍA
// Antes del primer encargo no hay conversación que pintar: en su sitio van la
// marca, ya asentada, y las teclas que no se adivinan. El estado del proyecto
// no se repite aquí: lo llevan el carril o su línea plegada.
// =============================================================================

import (
	"strings"

	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
)

// welcome pinta la sesión vacía en rows filas como mucho. La marca cede primero y, si no caben
// ni las teclas, no se pinta nada.
func (m Model) welcome(width, rows int) []string {
	p := m.p
	var keys []string
	for _, hint := range m.w.welcome {
		key := hint[0] + strings.Repeat(" ", max(1, 9-ansi.StringWidth(hint[0])))
		keys = append(keys, p.Fg(brand.Muted, key)+p.Fg(brand.Faint, ansi.Truncate(hint[1], max(1, width-ansi.StringWidth(key)), "…")))
	}
	if rows < len(keys) {
		return nil
	}
	if width < brand.LargeWidth || rows < brand.LargeHeight+1+len(keys) {
		return keys
	}
	// La marca se asienta una vez, al abrir; después, y sin movimiento, está quieta.
	at := brand.IntroSeconds
	if m.opening() {
		at = m.now().Sub(m.opened).Seconds()
	}
	return append(append(p.Large(at), ""), keys...)
}

// welcoming dice si toca pintar la sesión vacía: no hay nada dicho ni preguntado y, si la sesión se reanudó,
// ya se sabe que venía sin historia.
func (m Model) welcoming() bool {
	return len(m.entries) == 0 && m.gone == nil && !m.asking() && (!m.options.Resumed || m.loaded)
}
