package termtext

import "testing"

func TestCleanRemovesWhatWouldDriveTheTerminal(t *testing.T) {
	for input, want := range map[string]string{
		"texto normal\ncon salto":             "texto normal\ncon salto",
		"borra\x1b[2J pantalla":               "borra pantalla",
		"\x1b[38;2;154;154;154mrama \x1b[39m": "rama ",
		"portapapeles\x1b]52;c;aGk=\x07":      "portapapeles",
		"tab\tulado y retorno\r":              "tab    ulado y retorno",
		"bidi ‮oculto⁩":                       "bidi oculto",
		"inválido \xff":                       "inválido �",
	} {
		if got := Clean(input); got != want {
			t.Errorf("Clean(%q) = %q, esperado %q", input, got, want)
		}
	}
}
