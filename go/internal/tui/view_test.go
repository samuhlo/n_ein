package tui

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
)

func toolEvents(id, name string, args, details map[string]any, output string) []engine.Event {
	return []engine.Event{
		engine.ToolStarted{ID: id, Name: name, Args: args},
		engine.ToolFinished{ID: id, Name: name, Output: output, Details: details, Ran: true},
	}
}

// Desplegado, un recibo enseña lo que de verdad hizo la herramienta, con su color: el diff de una
// edición y el fichero leído o escrito, resaltado según su extensión.
func TestUnfoldedReceiptsShowWhatTheToolDid(t *testing.T) {
	m := colored(t)
	show := func(e entry) string {
		e.kind, e.done, e.ran, e.open = toolEntry, true, true, true
		return tagged(strings.Join(m.block(e, 70)[1:], "\n"))
	}
	for name, c := range map[string]struct {
		entry entry
		want  string
	}{
		"edición": {
			entry{tool: "edit", args: map[string]any{"path": "launcher/aviso.go"}, output: "Successfully replaced text in launcher/aviso.go.",
				details: map[string]any{"diff": " 11 func Notice() {\n-12 \treturn old\n+12 \treturn fresh\n    ..."}},
			"  [regla:│] [gris: 11 func Notice() {]\n  [regla:│] [rojo:-12     return old]\n  [regla:│] [verde:+12     return fresh]\n  [regla:│] [gris:    ...]",
		},
		"lectura": {
			entry{tool: "read", args: map[string]any{"path": "/p/launcher/aviso.go"}, output: "package launcher // aviso\n"},
			"  [regla:│] [clave:package] [texto:launcher] [coment:// aviso]",
		},
		"escritura": {
			entry{tool: "write", args: map[string]any{"path": "notas.py", "content": "x = 1  # uno\n"}, output: "Successfully wrote 12 bytes"},
			"  [regla:│] [texto:x] [signo:=] [numero:1]  [coment:# uno]",
		},
		"búsqueda": {
			entry{tool: "grep", args: map[string]any{"pattern": "Notice"}, output: "launcher/aviso.go:12:func Notice() {\nsin formato"},
			"  [regla:│] [tenue:launcher/aviso.go:12:][texto:func Notice() {]\n  [regla:│] [gris:sin formato]",
		},
		// Lo demás, y una edición que no trae diff, sigue en el tono de la salida.
		"comando": {
			entry{tool: "bash", args: map[string]any{"command": "go test"}, output: "ok  \tpkg\t0.1s"},
			"  [regla:│] [gris:ok      pkg    0.1s]",
		},
		"edición sin diff": {
			entry{tool: "edit", args: map[string]any{"path": "a.go"}, output: "Successfully replaced text"},
			"  [regla:│] [gris:Successfully replaced text]",
		},
		"fichero sin lenguaje": {
			entry{tool: "read", args: map[string]any{"path": "notas.txt"}, output: "it's texto # 3"},
			"  [regla:│] [gris:it's texto # 3]",
		},
	} {
		if got := show(c.entry); got != c.want {
			t.Errorf("%s:\n  visto:    %s\n  esperado: %s", name, got, c.want)
		}
	}
	// Sin color se lee lo mismo, con su signo delante.
	mono := New(newFake(), Options{Lang: "es"}, brand.Painter{})
	got := strings.Join(mono.block(entry{kind: toolEntry, done: true, ran: true, open: true, tool: "edit",
		details: map[string]any{"diff": "-1 a\n+1 b"}}, 70)[1:], "\n")
	if got != "  │ -1 a\n  │ +1 b" {
		t.Fatalf("sin color: %q", got)
	}
	// Una salida larga se sigue cortando, también la de un diff.
	long := entry{kind: toolEntry, done: true, ran: true, open: true, tool: "edit", details: map[string]any{"diff": strings.Repeat("+1 x\n", 60)}}
	if lines := mono.block(long, 70); len(lines) != 1+outputLimit+1 || !strings.Contains(lines[len(lines)-1], "20") {
		t.Fatalf("%d líneas, última %q", len(lines), lines[len(lines)-1])
	}
}

// ctrl+o despliega todos los recibos a la vez, como en Pi, y otra vez los pliega; el que se abrió
// a mano sigue abierto.
func TestCtrlOUnfoldsEveryReceipt(t *testing.T) {
	h := long(t)
	// La conversación entera, no solo lo que cabe en pantalla.
	whole := func() string { return strings.Join(h.model.body(h.model.total()).lines, "\n") }
	if strings.Contains(whole(), "│ salida") {
		t.Fatalf("plegados al principio:\n%s", whole())
	}
	h.key('o', tea.ModCtrl)
	for _, part := range []string{"│ salida 1\n  │ segunda línea", "│ salida 2", "│ salida 3"} {
		if !strings.Contains(whole(), part) {
			t.Fatalf("falta %q:\n%s", part, whole())
		}
	}
	if !strings.Contains(h.model.screen(), "│ salida 3") {
		t.Fatalf("lo último desplegado se ve en pantalla:\n%s", h.model.screen())
	}
	h.key('o', tea.ModCtrl)
	if strings.Contains(whole(), "│ salida") {
		t.Fatalf("ctrl+o debía plegarlos:\n%s", whole())
	}
	h.key(tea.KeyTab, 0)
	// Del último bloque al primer recibo hay cinco pasos: tres recibos y dos respuestas entre ellos.
	h.typeText("kkkkk")
	h.key(tea.KeyEnter, 0)
	h.key(tea.KeyTab, 0)
	h.key('o', tea.ModCtrl)
	h.key('o', tea.ModCtrl)
	if got := whole(); !strings.Contains(got, "│ salida 1") || strings.Contains(got, "│ salida 2") {
		t.Fatalf("el abierto a mano sigue abierto y los demás no:\n%s", got)
	}
	// Lo que se escribe no se pierde ni se envía.
	if h.input() != "" || len(h.engine.prompts) != 1 {
		t.Fatalf("entrada %q, encargos %q", h.input(), h.engine.prompts)
	}
}

// ctrl+t oculta y enseña el razonamiento, como en Pi; quien abre la interfaz guarda la preferencia.
func TestCtrlTHidesTheThinking(t *testing.T) {
	h := open(t, 72, 24)
	var saved []bool
	h.model.options.SaveHideThinking = func(hide bool) { saved = append(saved, hide) }
	h.typeText("hazlo")
	h.key(tea.KeyEnter, 0)
	h.event(
		engine.ThinkingDelta{Block: 0, Text: "Miro el aviso antes de tocarlo."},
		engine.MessageDone{Stop: "toolUse", Blocks: []engine.Block{{Index: 0, Thinking: true, Text: "Miro el aviso antes de tocarlo."}}},
	)
	h.event(toolEvents("a", "bash", map[string]any{"command": "ls"}, nil, "x\n")...)
	h.event(
		engine.ThinkingDelta{Block: 0, Text: "Ya está claro."},
		engine.TextDelta{Block: 1, Text: "Hecho."},
		engine.MessageDone{Stop: "stop", Blocks: []engine.Block{{Index: 0, Thinking: true, Text: "Ya está claro."}, {Index: 1, Text: "Hecho."}}},
		engine.Settled{},
	)
	if screen := h.model.screen(); !strings.Contains(screen, "Miro el aviso antes de tocarlo.") || !strings.Contains(screen, "Ya está claro.") {
		t.Fatalf("a la vista al principio:\n%s", screen)
	}
	h.key('t', tea.ModCtrl)
	screen := h.model.screen()
	// Cada bloque queda en una línea, pegada a los recibos; la respuesta no se toca.
	if strings.Contains(screen, "Miro el aviso") || strings.Contains(screen, "Ya está claro") || !strings.Contains(screen, "Hecho.") ||
		!strings.Contains(screen, "  · razonamiento oculto · ctrl+t lo muestra\n  ✓ ejecuta   ls  · 1 línea\n  · razonamiento oculto · ctrl+t lo muestra\n\n  Hecho.") {
		t.Fatalf("oculto:\n%s", screen)
	}
	if len(saved) != 1 || !saved[0] {
		t.Fatalf("preferencia guardada: %v", saved)
	}
	// El razonamiento que llega estando oculto tampoco se ve.
	h.typeText("otra")
	h.key(tea.KeyEnter, 0)
	h.event(engine.ThinkingDelta{Block: 0, Text: "Pienso en secreto."})
	if strings.Contains(h.model.screen(), "Pienso en secreto") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.key('t', tea.ModCtrl)
	if screen := h.model.screen(); !strings.Contains(screen, "Pienso en secreto.") || !strings.Contains(screen, "Miro el aviso antes de tocarlo.") || strings.Contains(screen, "razonamiento oculto") {
		t.Fatalf("a la vista otra vez:\n%s", screen)
	}
	if len(saved) != 2 || saved[1] {
		t.Fatalf("preferencia guardada: %v", saved)
	}
	// Quien lo dejó oculto lo encuentra oculto al abrir.
	hidden := New(newFake(), Options{Lang: "es", HideThinking: true}, brand.Painter{})
	if got := strings.Join(hidden.block(entry{kind: thinkingEntry, text: "secreto"}, 60), "\n"); got != "· razonamiento oculto · ctrl+t lo muestra" {
		t.Fatalf("al abrir: %q", got)
	}
}
