package reviewer

// =============================================================================
// [AUTH] TEXTO DEL MODELO EN LA TERMINAL
// Títulos, citas y salidas de sondas los escribe el revisor o el código
// revisado. Una secuencia de escape en ellos movería el cursor, borraría la
// pantalla o escribiría en el portapapeles: se quitan antes de pintar, igual
// que la web escapaba el HTML.
// =============================================================================

import (
	"reflect"
	"strings"
	"unicode"

	"github.com/charmbracelet/x/ansi"
)

// cleanText quita secuencias de escape enteras, controles sueltos (salvo el salto de línea)
// y los marcadores bidi que reordenan lo visible.
func cleanText(text string) string {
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

// clean recorre la vista entera: así ningún campo nuevo se pinta sin limpiar.
func clean(view *View) {
	cleanValue(reflect.ValueOf(view).Elem())
}

func cleanValue(value reflect.Value) {
	switch value.Kind() {
	case reflect.String:
		if value.CanSet() {
			value.SetString(cleanText(value.String()))
		}
	case reflect.Pointer:
		if !value.IsNil() {
			cleanValue(value.Elem())
		}
	case reflect.Struct:
		for i := range value.NumField() {
			cleanValue(value.Field(i))
		}
	case reflect.Slice:
		for i := range value.Len() {
			cleanValue(value.Index(i))
		}
	}
}
