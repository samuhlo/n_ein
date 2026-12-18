package tui

import (
	"strings"
	"testing"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
)

// answer reúne lo que parte mal si se corta donde no toca: un párrafo en varias líneas, una lista
// con una línea en blanco en medio, código con líneas en blanco dentro, una tabla y un título.
const answer = "## // 001 Qué cambia\n\nEl aviso se parte con **wrapParts**,\nque ya usa la línea.\n\n" +
	"- primera cosa\n- segunda\n\n- tercera, tras un hueco\n\n" +
	"```go\nfunc a() {}\n\n\nfunc b() {}\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n\n\n> una cita\n\n---\nfinal sin cerrar **a medias"

// Mientras una respuesta llega, lo que se ve es lo mismo que si se compusiera entera cada vez:
// componer solo su final no puede cambiar ni una línea.
func TestStreamedAnswerPaintsLikeTheWholeText(t *testing.T) {
	for name, kind := range map[string]entryKind{"respuesta": textEntry, "razonamiento": thinkingEntry} {
		for _, width := range []int{24, 60} {
			m := New(newFake(), Options{Lang: "es"}, brand.Painter{Color: true})
			m.phase = thinking
			for at, r := range answer {
				var event engine.Event = engine.TextDelta{Text: string(r)}
				if kind == thinkingEntry {
					event = engine.ThinkingDelta{Text: string(r)}
				}
				m, _ = m.apply(event)
				got := strings.Join(m.body(width).lines, "\n")
				want := strings.Join(m.block(m.entries[0], width), "\n")
				if got != want {
					t.Fatalf("%s, ancho %d, tras %q:\n--- visto\n%s\n--- entero\n%s", name, width, answer[:at+len(string(r))], got, want)
				}
			}
		}
	}
}

// Lo ya compuesto no sobrevive a lo que lo invalida: otro ancho, y el texto definitivo cuando
// difiere de lo que fue llegando.
func TestStreamedAnswerFollowsWidthAndFinalText(t *testing.T) {
	m := New(newFake(), Options{Lang: "es"}, brand.Painter{})
	m.phase = thinking
	m, _ = m.apply(engine.TextDelta{Text: answer})
	m.body(60)
	if got, want := strings.Join(m.body(30).lines, "\n"), strings.Join(m.block(m.entries[0], 30), "\n"); got != want {
		t.Fatalf("otro ancho:\n%s\n--- entero\n%s", got, want)
	}
	final := "Otra cosa.\n\nDistinta desde el principio."
	m, _ = m.apply(engine.MessageDone{Blocks: []engine.Block{{Text: final}}})
	if got := strings.Join(m.body(30).lines, "\n"); got != "Otra cosa.\n\nDistinta desde el principio." {
		t.Fatalf("texto definitivo: %q", got)
	}
	// Una respuesta terminada no deja nada guardado aparte de sus líneas.
	if len(m.painted.streams) != 0 {
		t.Fatalf("quedan %d respuestas a medias guardadas", len(m.painted.streams))
	}
}
