package tui

import (
	"os"
	"strings"
	"testing"

	"n_ein/internal/brand"
)

func TestReceiptsSayVerbObjectAndOutcome(t *testing.T) {
	home, _ := os.UserHomeDir()
	m := New(newFake(), Options{Project: "/w/app", Lang: "es"}, brand.Painter{})
	m.width = 124
	for _, c := range []struct {
		name string
		e    entry
		want string
	}{
		{"lectura con rango", entry{tool: "read", args: map[string]any{"path": "/w/app/src/a.go", "offset": 10.0, "limit": 5.0}, done: true, ran: true, output: "1\n2\n3\n"},
			"✓ lee       src/a.go:10-14  · 3 líneas"},
		{"lectura entera fuera del proyecto", entry{tool: "read", args: map[string]any{"path": home + "/notas.md"}, done: true, ran: true, output: "una\n"},
			"✓ lee       ~/notas.md  · 1 línea"},
		{"comando en marcha", entry{tool: "bash", args: map[string]any{"command": "go test\n  ./..."}},
			"▸ ejecuta   go test ./..."},
		{"comando sin salida", entry{tool: "bash", args: map[string]any{"command": "true"}, done: true, ran: true, output: "(no output)"},
			"✓ ejecuta   true  · sin salida"},
		{"comando fallido", entry{tool: "bash", args: map[string]any{"command": "false"}, done: true, ran: true, failed: true, output: "boom\n\nCommand exited with code 2"},
			"× ejecuta   false  · salió con código 2"},
		{"comando interrumpido", entry{tool: "bash", args: map[string]any{"command": "sleep 30"}, done: true, ran: true, failed: true, output: "Command aborted"},
			"× ejecuta   sleep 30  · interrumpido"},
		{"comando detenido por la guarda", entry{tool: "bash", args: map[string]any{"command": "rm -rf x"}, done: true, failed: true, output: "The user declined this command"},
			"× ejecuta   rm -rf x  · no ejecutado"},
		{"edición", entry{tool: "edit", args: map[string]any{"path": "/w/app/a.go"}, done: true, ran: true, output: "ok"},
			"✓ edita     a.go  · editado"},
		{"escritura", entry{tool: "write", args: map[string]any{"path": "b.go", "content": "a\nb\n"}, done: true, ran: true},
			"✓ escribe   b.go  · 2 líneas"},
		{"búsqueda sin resultados", entry{tool: "grep", args: map[string]any{"pattern": "TODO", "path": "/w/app/src"}, done: true, ran: true, output: "No matches found"},
			"✓ busca     TODO · src  · sin resultados"},
		{"exploración", entry{tool: "codegraph_explore", args: map[string]any{"query": "renderHome wrapParts"}, done: true, ran: true, output: "Found 3 symbols"},
			"✓ explora   renderHome wrapParts  · hecho"},
		{"herramienta de n_ein", entry{tool: "nein_set_task", args: map[string]any{"clase": "riesgo", "reason": "toca permisos"}, done: true, ran: true},
			"✓ set task  toca permisos  · hecho"},
		{"fallo sin texto", entry{tool: "edit", args: map[string]any{"path": "a.go"}, done: true, ran: true, failed: true},
			"× edita     a.go  · falló"},
	} {
		if got := m.receiptLine(c.e, 120); got != c.want {
			t.Errorf("%s:\n  visto:    %q\n  esperado: %q", c.name, got, c.want)
		}
	}
}

// El objeto es lo que se recorta: el verbo y el resultado se leen enteros.
func TestLongReceiptKeepsItsOutcome(t *testing.T) {
	m := New(newFake(), Options{Lang: "es"}, brand.Painter{})
	line := m.receiptLine(entry{tool: "bash", args: map[string]any{"command": strings.Repeat("go test ./... ", 10)}, done: true, ran: true, output: "ok\n"}, 50)
	// 12 celdas de glifo y verbo, 27 de objeto y 11 de resultado: las 50 justas.
	if line != "✓ ejecuta   go test ./... go test ./..…  · 1 línea" {
		t.Fatalf("recibo: %q", line)
	}
}
