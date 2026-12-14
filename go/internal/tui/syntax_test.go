package tui

import (
	"strings"
	"testing"

	"n_ein/internal/brand"
)

// tagged deja ver en un test qué color lleva cada trozo: «[amarillo:func]».
func tagged(text string) string {
	names := map[string]string{
		brand.Yellow: "clave", brand.Added: "verde", brand.Removed: "rojo", brand.YellowDim: "numero",
		brand.SyntaxComment: "coment", brand.SyntaxType: "tipo", brand.SyntaxPunct: "signo", brand.Concrete: "texto",
		brand.Muted: "gris", brand.Faint: "tenue", brand.Structure: "regla",
	}
	p := brand.Painter{Color: true}
	for hex, name := range names {
		open := strings.SplitN(p.Fg(hex, "\x00"), "\x00", 2)[0]
		text = strings.ReplaceAll(text, open, "["+name+":")
	}
	text = strings.ReplaceAll(text, "\x1b[39m", "]")
	text = strings.ReplaceAll(strings.ReplaceAll(text, "\x1b[1m", "<b>"), "\x1b[22m", "</b>")
	return text
}

func colored(t *testing.T) Model {
	t.Helper()
	return New(newFake(), Options{Lang: "es"}, brand.Painter{Color: true})
}

func TestHighlightTellsCodeApart(t *testing.T) {
	m := colored(t)
	block := false
	for _, c := range []struct{ lang, line, want string }{
		{"go", `func Notice(total int) string { // corta`, "[clave:func] [texto:Notice][signo:(][texto:total] [tipo:int][signo:)] [tipo:string] [signo:{] [coment:// corta]"},
		{"go", `	return "a // no es comentario" + 'x'`, "\t[clave:return] [verde:\"a // no es comentario\"] [signo:+] [verde:'x']"},
		{"ts", "const n = 0x1F + 2.5;", "[clave:const] [texto:n] [signo:=] [numero:0x1F] [signo:+] [numero:2.5][signo:;]"},
		{"python", `def area(r):  # radio`, "[clave:def] [texto:area][signo:(][texto:r][signo:)][signo::]  [coment:# radio]"},
		{"bash", `echo "$#" && curl https://x.y/#ancla`, "[texto:echo] [verde:\"$#\"] [signo:&][signo:&] [texto:curl] [texto:https][signo::][signo:/][signo:/][texto:x][signo:.][texto:y][signo:/][signo:#][texto:ancla]"},
		{"sql", `SELECT id FROM t -- todo`, "[clave:SELECT] [texto:id] [clave:FROM] [texto:t] [coment:-- todo]"},
		{"json", `{"ok": true, "n": 3}`, "[signo:{][verde:\"ok\"][signo::] [clave:true][signo:,] [verde:\"n\"][signo::] [numero:3][signo:}]"},
		// Una cadena sin cerrar llega hasta el final de la línea, sin perder texto.
		{"go", `x := "sin cerrar`, "[texto:x] [signo::][signo:=] [verde:\"sin cerrar]"},
	} {
		if got := tagged(m.highlight(languageOf(c.lang), c.line, &block)); got != c.want {
			t.Errorf("%s: %s\n  quiero %s", c.lang, got, c.want)
		}
	}
	// Un comentario de bloque sigue en la línea siguiente hasta que se cierra.
	got := []string{}
	for _, line := range []string{"a /* empieza", "sigue", "acaba */ b"} {
		got = append(got, tagged(m.highlight(languageOf("c"), line, &block)))
	}
	if want := "[texto:a] [coment:/* empieza]|[coment:sigue]|[coment:acaba */] [texto:b]"; strings.Join(got, "|") != want {
		t.Fatalf("bloque: %s", strings.Join(got, "|"))
	}
}

func TestHighlightLeavesTheUnknownAlone(t *testing.T) {
	m, block := colored(t), false
	// Un lenguaje que no se conoce, o ninguno, no se adivina.
	for _, lang := range []string{"", "texto", "markdown", "mermaid"} {
		if got := tagged(m.highlight(languageOf(lang), `it's "raro" # 3`, &block)); got != `[texto:it's "raro" # 3]` {
			t.Errorf("%q: %s", lang, got)
		}
	}
	// Por el nombre del fichero también se sabe.
	for path, known := range map[string]bool{"go/cmd/n-ein/ui.go": true, "Dockerfile": true, "a/b/Makefile": true, "notas.md": false, "LICENSE": false} {
		if (languageOf(path) != nil) != known {
			t.Errorf("%s: conocido = %v", path, !known)
		}
	}
	// Sin color no se toca nada: el texto sale tal cual.
	plain := New(newFake(), Options{Lang: "es"}, brand.Painter{})
	if got := plain.highlight(languageOf("go"), `func f() {} // x`, &block); got != `func f() {} // x` {
		t.Fatalf("sin color: %q", got)
	}
}

func TestDiffLinesTakeTheirSign(t *testing.T) {
	m := colored(t)
	got := []string{}
	for _, line := range []string{"+12 nueva", "-12 vieja", " 13 igual", "   ...", "@@ -1 +1 @@", "+++ b/x"} {
		got = append(got, tagged(m.diffLine(line)))
	}
	if want := "[verde:+12 nueva]|[rojo:-12 vieja]|[gris: 13 igual]|[gris:   ...]|[tenue:@@ -1 +1 @@]|[gris:+++ b/x]"; strings.Join(got, "|") != want {
		t.Fatalf("diff: %s", strings.Join(got, "|"))
	}
}
