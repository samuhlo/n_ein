package tui

import (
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
		"│ head := wrapParts(strings.Split(title…",
		"",
		"▏ una cita",
		"",
		"────────────────────────────────────────",
		"| a | b |",
		"|---|---|",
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

func TestMarkdownColours(t *testing.T) {
	m := New(newFake(), Options{Lang: "es"}, brand.Painter{Color: true})
	lines := m.markdown("usa **wrapParts** y `total`", 60)
	p := m.p
	if len(lines) != 1 || ansi.Strip(lines[0]) != "usa wrapParts y total" {
		t.Fatalf("texto: %q", lines)
	}
	// La negrita y el código llevan su tono; con color, el código pierde las comillas.
	for _, piece := range []string{p.Bold(p.Fg(brand.Concrete, "wrapParts")), p.Fg(brand.Muted, "total"), p.Fg(brand.Concrete, "usa")} {
		if !strings.Contains(lines[0], piece) {
			t.Fatalf("falta %q en %q", piece, lines[0])
		}
	}
}
