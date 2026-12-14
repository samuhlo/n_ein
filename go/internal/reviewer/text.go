package reviewer

// =============================================================================
// [AUTH] TEXTO DEL MODELO EN LA TERMINAL
// Títulos, citas y salidas de sondas los escribe el revisor o el código
// revisado. Una secuencia de escape en ellos movería el cursor, borraría la
// pantalla o escribiría en el portapapeles: se quitan antes de pintar, igual
// que la web escapaba el HTML. La limpieza es la de termtext, común a la TUI.
// =============================================================================

import (
	"reflect"

	"n_ein/internal/termtext"
)

// clean recorre la vista entera: así ningún campo nuevo se pinta sin limpiar.
func clean(view *View) {
	cleanValue(reflect.ValueOf(view).Elem())
}

func cleanValue(value reflect.Value) {
	switch value.Kind() {
	case reflect.String:
		if value.CanSet() {
			value.SetString(termtext.Clean(value.String()))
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
