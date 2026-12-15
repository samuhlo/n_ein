package tui

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
)

func plain(t *testing.T, text string, width int) string {
	t.Helper()
	m := New(newFake(), Options{Lang: "es"}, brand.Painter{})
	lines := m.markdown(text, width)
	for _, line := range lines {
		if got := ansi.StringWidth(line); got > width {
			t.Fatalf("línea de %d en ancho %d: %q", got, width, line)
		}
	}
	return strings.Join(lines, "\n")
}

func TestMarkdownBlocks(t *testing.T) {
	got := plain(t, strings.Join([]string{
		"## Qué cambia",
		"",
		"El aviso se parte con **wrapParts**, que ya usa",
		"la línea de `lo que trae`.",
		"",
		"- primera cosa, que es larga y tiene que continuar en la línea siguiente",
		"- segunda",
		"  1. anidada",
		"",
		"```go",
		"head := wrapParts(strings.Split(title, \" · \"), \" · \", total-4)",
		"```",
		"",
		"> una cita",
		"",
		"---",
		"| a | b |",
		"|---|---|",
	}, "\n"), 40)
	want := strings.Join([]string{
		"Qué cambia",
		"",
		"El aviso se parte con wrapParts, que ya",
		"usa la línea de `lo que trae`.",
		"",
		"· primera cosa, que es larga y tiene que",
		"  continuar en la línea siguiente",
		"· segunda",
		"  1. anidada",
		"",
		"┌─ go",
		"│ head := wrapParts(strings.Split(title…",
		"",
		"▏ una cita",
		"",
		"────────────────────────────────────────",
		"a │ b",
	}, "\n")
	if got != want {
		t.Fatalf("visto:\n%s\n\nesperado:\n%s", got, want)
	}
}

// Mientras llega, el markdown puede estar a medias: nada se pierde ni se rompe.
func TestMarkdownHalfWritten(t *testing.T) {
	for text, want := range map[string]string{
		"un **negrita sin cerr":             "un **negrita sin cerr",
		"un `código sin cerr":               "un `código sin cerr",
		"```\nlínea de código":              "│ línea de código",
		"2 * 3 * 4 y snake_case_largo":      "2 * 3 * 4 y snake_case_largo",
		"[enlace](https://ejemplo.dev)":     "enlace (https://ejemplo.dev)",
		"*cursiva* y _otra_":                "cursiva y otra",
		"palabra" + strings.Repeat("x", 30): "palabra" + strings.Repeat("x", 23) + "\n" + strings.Repeat("x", 7),
		"\n\n\nsolo\n\n\n\nesto\n\n":        "solo\n\nesto",
	} {
		if got := plain(t, text, 30); got != want {
			t.Errorf("%q:\n  visto:    %q\n  esperado: %q", text, got, want)
		}
	}
}

// Con color, la respuesta lleva los tonos del tema ein de Pi: se lee igual en las dos interfaces.
func TestMarkdownColours(t *testing.T) {
	m := colored(t)
	see := func(text string) string { return tagged(strings.Join(m.markdown(text, 60), "\n")) }
	for text, want := range map[string]string{
		// La negrita va en su tono y el código, en amarillo y sin comillas.
		"usa **wrapParts** y `total`":  "[texto:usa][texto: ]<b>[texto:wrapParts]</b>[texto: ][texto:y][texto: ][clave:total]",
		"## Qué cambia":                "<b>[clave:Qué]</b>[texto: ]<b>[clave:cambia]</b>",
		"- uno\n- dos":                 "[clave:·] [texto:uno]\n[clave:·] [texto:dos]",
		"1. primero":                   "[clave:1.] [texto:primero]",
		"> una cita":                   "[clave:▏] [gris:una][texto: ][gris:cita]",
		"[guía](https://x.dev/g)":      "[numero:guía][texto: ][tenue:(https://x.dev/g)]",
		"---":                          "[regla:" + strings.Repeat("─", 60) + "]",
		"```go\nfunc f() {} // x\n```": "[regla:┌─] [tenue:go]\n[regla:│] [clave:func] [texto:f][signo:(][signo:)] [signo:{][signo:}] [coment:// x]",
		"```diff\n+a\n-b\n c\n```":     "[regla:┌─] [tenue:diff]\n[regla:│] [verde:+a]\n[regla:│] [rojo:-b]\n[regla:│] [gris: c]",
		// Un bloque sin lenguaje no se adivina.
		"```\nit's raw # 3\n```": "[regla:│] [texto:it's raw # 3]",
	} {
		if got := see(text); got != want {
			t.Errorf("%q:\n  visto:    %s\n  esperado: %s", text, got, want)
		}
	}
	// Un bloque largo se recorta al ancho sin romper los colores.
	for _, line := range m.markdown("```go\n"+strings.Repeat(`x := "muy largo" + `, 8)+"\n```", 40)[1:] {
		if ansi.StringWidth(line) > 40 || !strings.HasSuffix(ansi.Strip(line), "…") {
			t.Fatalf("línea: %q", ansi.Strip(line))
		}
	}
}

// Un título de sección escrito sin su marca de Markdown («// 001 Qué cambia») se pinta como título:
// el modelo no siempre pone los «##», y sin ellos las barras salían del color del texto.
func TestSectionHeadingsAreHeadingsWithoutTheirMark(t *testing.T) {
	data, err := os.ReadFile("../../../tests/fixtures/section-headings.json")
	if err != nil {
		t.Fatal(err)
	}
	var shared struct {
		Casos []struct {
			Linea  string  `json:"linea"`
			Titulo *string `json:"titulo"`
		} `json:"casos"`
	}
	if err := json.Unmarshal(data, &shared); err != nil || len(shared.Casos) == 0 {
		t.Fatalf("casos compartidos: %v", err)
	}
	for _, c := range shared.Casos {
		title, ok := sectionHeading(c.Linea)
		if want := c.Titulo; ok != (want != nil) || (want != nil && title != *want) {
			t.Errorf("%q: visto %q (%v), esperado %v", c.Linea, title, ok, want)
		}
	}
	m := colored(t)
	see := func(text string) string { return tagged(strings.Join(m.markdown(text, 60), "\n")) }
	marked := see("## // 001 Qué cambia")
	if got := see("// 001 Qué cambia"); got != marked || !strings.HasPrefix(got, "<b>[clave://]</b>") {
		t.Fatalf("sin marca:  %s\ncon marca: %s", got, marked)
	}
	if got := see("**// 001 Qué cambia**"); got != marked {
		t.Fatalf("en negrita: %s\ncon marca:  %s", got, marked)
	}
	// Pegado a un párrafo sigue siendo un título, y el párrafo no se lo come.
	if got := plain(t, "Antes.\n// 002 Después\nTexto.", 40); got != "Antes.\n// 002 Después\nTexto." {
		t.Fatalf("pegado: %q", got)
	}
	// Dentro de un bloque de código es un comentario, no un título.
	if got := see("```go\n// 001 un comentario\n```"); !strings.Contains(got, "[coment:// 001 un comentario]") {
		t.Fatalf("en código: %s", got)
	}
}

// Una tabla sale con sus columnas alineadas; si no cabe, las celdas anchas se parten.
func TestMarkdownTables(t *testing.T) {
	table := strings.Join([]string{
		"| Si quieres… | Lo montaría así |",
		"|---|:---:|",
		"| **Un correo** | Probaría primero la suscripción de GitHub |",
		"| Un mensaje de `Telegram` | Añadiría un envío |",
	}, "\n")
	if got, want := plain(t, table, 70), strings.Join([]string{
		"Si quieres…              │ Lo montaría así",
		"─────────────────────────┼──────────────────────────────────────────",
		"Un correo                │ Probaría primero la suscripción de GitHub",
		"Un mensaje de `Telegram` │ Añadiría un envío",
	}, "\n"); got != want {
		t.Fatalf("visto:\n%s\n\nesperado:\n%s", got, want)
	}
	// Estrecha, la columna ancha cede y su celda ocupa varias líneas; una regla separa las filas.
	if got, want := plain(t, table, 44), strings.Join([]string{
		"Si quieres…          │ Lo montaría así",
		"─────────────────────┼──────────────────────",
		"Un correo            │ Probaría primero la",
		"                     │ suscripción de GitHub",
		"─────────────────────┼──────────────────────",
		"Un mensaje de        │ Añadiría un envío",
		"`Telegram`           │",
	}, "\n"); got != want {
		t.Fatalf("estrecha, visto:\n%s\n\nesperado:\n%s", got, want)
	}
	// La cabecera va en negrita y el formato de las celdas se respeta.
	m := colored(t)
	head := tagged(m.markdown(table, 70)[0])
	if !strings.HasPrefix(head, "<b>[texto:Si]</b>") || !strings.Contains(tagged(strings.Join(m.markdown(table, 70), "\n")), "[clave:Telegram]") {
		t.Fatalf("cabecera: %s", head)
	}
	// Texto antes y después: la tabla no se come lo que la rodea, ni una tabla a medio llegar se pierde.
	if got := plain(t, "antes\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\ndespués", 30); got != "antes\n\na │ b\n──┼──\n1 │ 2\n\ndespués" {
		t.Fatalf("rodeada: %q", got)
	}
	if got := plain(t, "| a | b |\n|--", 30); !strings.Contains(got, "a │ b") {
		t.Fatalf("a medias: %q", got)
	}
	// Con más columnas de las que caben, se deja como llegó.
	wide := "| " + strings.Repeat("col | ", 12)
	if got := plain(t, wide, 30); !strings.HasPrefix(got, "| col | col") {
		t.Fatalf("demasiadas columnas: %q", got)
	}
}

// Los modelos titulan su razonamiento en negrita: se lee sin los asteriscos, y apagado entero.
func TestThinkingIsDimMarkdown(t *testing.T) {
	mono := New(newFake(), Options{Lang: "es"}, brand.Painter{})
	got := strings.Join(mono.block(entry{kind: thinkingEntry, text: "**Inspecting the final diff**\n\nMiro `aviso.go` antes de editar."}, 60), "\n")
	if got != "Inspecting the final diff\n\nMiro `aviso.go` antes de editar." {
		t.Fatalf("razonamiento: %q", got)
	}
	colour := New(newFake(), Options{Lang: "es"}, brand.Painter{Color: true})
	lines := colour.block(entry{kind: thinkingEntry, text: "**Título** y texto"}, 60)
	p := colour.p
	if len(lines) != 1 || !strings.Contains(lines[0], p.Bold(p.Fg(brand.Faint, "Título"))) || !strings.Contains(lines[0], p.Fg(brand.Faint, "texto")) || strings.Contains(lines[0], p.Fg(brand.Concrete, "texto")) {
		t.Fatalf("razonamiento con color: %q", lines)
	}
}

// Un bloque de código dice su lenguaje en la línea que lo abre; sin lenguaje, no hay línea de más.
func TestCodeBlockNamesItsLanguage(t *testing.T) {
	for text, want := range map[string]string{
		"```bash\ngo test ./...\n```":   "┌─ bash\n│ go test ./...",
		"```diff\n-a\n+b\n```":          "┌─ diff\n│ -a\n│ +b",
		"```\nsin lenguaje\n```":        "│ sin lenguaje",
		"```TypeScript title=x\n1\n```": "┌─ typescript\n│ 1",
		// Mientras llega, la etiqueta no espera al cierre del bloque.
		"antes\n\n```go\nfunc":          "antes\n\n┌─ go\n│ func",
	} {
		if got := plain(t, text, 40); got != want {
			t.Errorf("%q:\n%s\n--- esperado\n%s", text, got, want)
		}
	}
	// La etiqueta va apagada: es estructura, no código.
	m := colored(t)
	if got := tagged(m.markdown("```go\nx\n```", 40)[0]); got != "[regla:┌─] [tenue:go]" {
		t.Errorf("con color: %s", got)
	}
}
