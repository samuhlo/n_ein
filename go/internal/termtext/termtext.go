// Package termtext limpia el texto ajeno antes de pintarlo en la terminal.
package termtext

// =============================================================================
// [AUTH] TEXTO AJENO EN LA TERMINAL
// Lo que escriben el modelo, las herramientas, las extensiones o el código
// revisado puede traer secuencias de escape: moverían el cursor, borrarían la
// pantalla o escribirían en el portapapeles. Se quitan antes de pintar.
// =============================================================================

import (
	"strings"
	"unicode"

	"github.com/charmbracelet/x/ansi"
)

// Clean quita secuencias de escape enteras, controles sueltos (salvo el salto de línea)
// y los marcadores bidi que reordenan lo visible.
func Clean(text string) string {
	text = strings.ToValidUTF8(text, "�")
	if !strings.ContainsFunc(text, unsafeRune) {
		return text
	}
	text = ansi.Strip(text)
	var b strings.Builder
	for _, r := range text {
		switch {
		case r == '\t':
			b.WriteString("    ")
		case unsafeRune(r):
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}

func unsafeRune(r rune) bool {
	if r == '\n' {
		return false
	}
	return unicode.IsControl(r) || (r >= 0x202A && r <= 0x202E) || (r >= 0x2066 && r <= 0x2069)
}
