package tui

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/engine"
)

// copied sustituye el portapapeles de la terminal por una lista, para ver qué se habría copiado.
func copied(h *harness) *[]string {
	var sent []string
	h.model.copy = func(text string) tea.Cmd {
		sent = append(sent, text)
		return nil
	}
	return &sent
}

const answered = "Lo parto así:\n\n```go\nfunc a() {}\n```\n\ny después:\n\n```bash\ngo test ./...\n```\n\nListo."

// talked deja un turno cerrado: un recibo con salida y una respuesta con dos bloques de código.
func talked(t *testing.T) (*harness, *[]string) {
	h := open(t, 72, 30)
	sent := copied(h)
	h.typeText("parte el aviso")
	h.key(tea.KeyEnter, 0)
	h.event(toolEvents("a", "bash", map[string]any{"command": "go vet ./..."}, nil, "sin avisos\nok")...)
	h.event(engine.TextDelta{Text: answered}, engine.MessageDone{Stop: "stop", Blocks: []engine.Block{{Text: answered}}}, engine.Settled{})
	return h, sent
}

// tab lleva el foco a lo último que hay, que suele ser la respuesta: `tab y` la copia tal como
// la escribió el modelo, y `c`, solo su código.
func TestTheFocusedAnswerIsCopied(t *testing.T) {
	h, sent := talked(t)
	h.key(tea.KeyTab, 0)
	if line := h.screen()[6]; !strings.HasPrefix(line, "▸ Lo parto así:") {
		t.Fatalf("el foco debía ir a la respuesta: %q\n%s", line, strings.Join(h.screen(), "\n"))
	}
	h.key('y', 0)
	if len(*sent) != 1 || (*sent)[0] != answered {
		t.Fatalf("copiado: %q", *sent)
	}
	if !strings.Contains(h.model.screen(), "· copiado · 13 líneas") {
		t.Fatalf("falta decir que se copió:\n%s", h.model.screen())
	}
	h.key('c', 0)
	if len(*sent) != 2 || (*sent)[1] != "func a() {}\n\ngo test ./..." {
		t.Fatalf("código copiado: %q", *sent)
	}
	// Las teclas del foco no escriben en la entrada ni envían nada.
	if h.input() != "" || len(h.engine.prompts) != 1 {
		t.Fatalf("entrada %q, encargos %q", h.input(), h.engine.prompts)
	}
}

// De un recibo se copia su salida; sin código que copiar, se dice.
func TestTheFocusedReceiptIsCopied(t *testing.T) {
	h, sent := talked(t)
	h.key(tea.KeyTab, 0)
	h.key('k', 0)
	if line := h.screen()[4]; !strings.HasPrefix(line, "▸ ✓ ejecuta   go vet ./...") {
		t.Fatalf("k sube al recibo: %q", line)
	}
	h.key('y', 0)
	if len(*sent) != 1 || (*sent)[0] != "sin avisos\nok" {
		t.Fatalf("salida copiada: %q", *sent)
	}
	h.key('c', 0)
	if len(*sent) != 1 || !strings.Contains(h.model.screen(), "sin código que copiar") {
		t.Fatalf("un recibo no tiene bloques de código: %q\n%s", *sent, h.model.screen())
	}
}

// Donde la terminal no deja pasar el portapapeles, lo copiado va a un fichero y se dice cuál.
func TestCopyingFallsBackToAFile(t *testing.T) {
	h := open(t, 100, 30)
	h.model.options.CopyTo = filepath.Join(t.TempDir(), "copiado.txt")
	h.model.copy = clipboard(h.model.options)
	h.typeText("hola")
	h.key(tea.KeyEnter, 0)
	h.event(engine.TextDelta{Text: "Una línea."}, engine.MessageDone{Stop: "stop", Blocks: []engine.Block{{Text: "Una línea."}}}, engine.Settled{})
	h.key(tea.KeyTab, 0)
	h.key('y', 0)
	data, err := os.ReadFile(h.model.options.CopyTo)
	if err != nil || string(data) != "Una línea.\n" {
		t.Fatalf("fichero: %q, %v", data, err)
	}
	if info, _ := os.Stat(h.model.options.CopyTo); info.Mode().Perm() != 0o600 {
		t.Fatalf("permisos: %v", info.Mode().Perm())
	}
	if !strings.Contains(h.model.screen(), "copiado en "+h.model.options.CopyTo[:20]) {
		t.Fatalf("falta decir dónde:\n%s", h.model.screen())
	}
}

func TestCodeBlocksAreFound(t *testing.T) {
	for text, want := range map[string]string{
		answered:                         "func a() {}|go test ./...",
		"sin bloques":                    "",
		"```\nuno\n\ndos\n```":           "uno\n\ndos",
		"```go\nsin cerrar\ntodavía":     "sin cerrar\ntodavía",
		"   ```sh title=x\n   a\n   ```": "   a",
	} {
		if got := strings.Join(codeBlocks(text), "|"); got != want {
			t.Errorf("%q: %q", text, got)
		}
	}
}
