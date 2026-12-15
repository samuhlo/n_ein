package tui

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/difftext"
	"n_ein/internal/engine"
)

func num(n int) *int { return &n }

var uiDiff = []difftext.Row{
	{Kind: "hunk", Text: "func renderHome(s screen) string {"},
	{Kind: "same", Text: `	keys := "u actualizar"`, Before: num(358), After: num(358)},
	{Kind: "removed", Text: "	inline := width(title) <= total", Before: num(359)},
	{Kind: "added", Text: "	head := wrapParts(title)", After: num(359)},
	{Kind: "added", Text: "	inline := len(head) == 1", After: num(360)},
	{Kind: "same", Text: "	if inline {", Before: num(360), After: num(361)},
}

// changing abre la vista de cambios sobre el carril de prueba, con un diff por fichero.
func changing(t *testing.T, width, height int) *harness {
	t.Helper()
	h := wide(t, width, height, surveyed)
	h.model.diff = func(path string) []difftext.Row {
		h.diffs = append(h.diffs, path)
		if path == "go/cmd/n-ein/ui.go" {
			return uiDiff
		}
		return difftext.Added("package main\n\nfunc TestHome(t *testing.T) {}\n")
	}
	h.key(tea.KeyTab, 0)
	return h
}

func TestChangesViewShowsTheDiffOfTheChosenFile(t *testing.T) {
	h := changing(t, 120, 26)
	h.expectScreen(`
  n_ein   cambios                                                                                   proyecto · preview

  go/cmd/n-ein/ui.go   +9 −3   1 de 2                                              │  // 001  ENCARGO
                                                                                   │
  @@ func renderHome(s screen) string {                                            │  el aviso de versión nueva cabe
▸  358     keys := "u actualizar"                                                  │  en 80 columnas sin mover el menú
   359 −   inline := width(title) <= total                                         │
   359 +   head := wrapParts(title)                                                │  ✓ T1 reproducir en 80 columnas
   360 +   inline := len(head) == 1                                                │  ✓ T2 test del recorte
   361     if inline {                                                             │  ▸ T3 partir el aviso
                                                                                   │    T4 notas de versión
                                                                                   │
                                                                                   │  // 002  CAMBIOS
                                                                                   │
                                                                                   │▸ go/cmd/n-ein/ui.go       +9   −3
                                                                                   │  go/cmd/n-ein/ui_test.go +14
                                                                                   │
                                                                                   │  // 003  SESIÓN
                                                                                   │
                                                                                   │  modelo    auto · medium
                                                                                   │  rama      feat/aviso-80col
  ──────────────────────────────────────────────────────────────────────────────   │
    la conversación sigue debajo · esc vuelve a ella                               │  contexto   38% ━━━━──────
                                                                                   │
  j/k fichero · ↑↓ línea · enter abre en $EDITOR · c comenta la línea · esc conversación
`)
}

func TestChangesViewMovesBetweenFilesAndLines(t *testing.T) {
	h := changing(t, 120, 26)
	h.typeText("j")
	screen := h.model.screen()
	if !strings.Contains(screen, "go/cmd/n-ein/ui_test.go   +14   2 de 2") || !strings.Contains(screen, "▸    1 + package main") || !strings.Contains(screen, "│▸ go/cmd/n-ein/ui_test.go") {
		t.Fatalf("j debía pasar al segundo fichero:\n%s", screen)
	}
	h.typeText("jjk")
	h.key(tea.KeyDown, 0)
	h.key(tea.KeyDown, 0)
	h.key(tea.KeyDown, 0)
	h.key(tea.KeyUp, 0)
	// De vuelta en el primero; la cabecera de bloque no es una línea donde pararse.
	if !strings.Contains(h.model.screen(), "▸  359 +   head := wrapParts(title)") {
		t.Fatalf("la línea elegida debía ser la 359 añadida:\n%s", h.model.screen())
	}
	if h.input() != "" || len(h.engine.prompts) != 0 {
		t.Fatalf("las teclas de la vista llegaron al editor: %q", h.input())
	}
	h.key(tea.KeyEscape, 0)
	screen = h.model.screen()
	if strings.Contains(screen, "cambios  ") || !strings.Contains(screen, "n_ein   sesión") || strings.Contains(screen, "│▸") {
		t.Fatalf("esc debía volver a la conversación:\n%s", screen)
	}
}

// En la vista de cambios la rueda mueve la línea elegida, que es lo que desplaza el diff.
func TestWheelMovesTheDiffLine(t *testing.T) {
	h := changing(t, 120, 26)
	start := h.model.line
	h.send(tea.MouseWheelMsg{Button: tea.MouseWheelDown})
	if h.model.line != start+3 || h.model.scroll != 0 || !h.model.changes {
		t.Fatalf("línea %d → %d, scroll %d", start, h.model.line, h.model.scroll)
	}
	h.send(tea.MouseWheelMsg{Button: tea.MouseWheelUp})
	h.send(tea.MouseWheelMsg{Button: tea.MouseWheelUp})
	if h.model.line != start {
		t.Fatalf("línea %d, quería %d", h.model.line, start)
	}
}

// re pág y av pág recorren el diff que se está viendo, no la conversación que queda debajo.
func TestPagingMovesTheDiffLine(t *testing.T) {
	h := changing(t, 120, 26)
	start := h.model.line
	h.key(tea.KeyPgDown, 0)
	if h.model.line <= start || h.model.scroll != 0 || !h.model.changes {
		t.Fatalf("av pág: línea %d → %d, scroll %d", start, h.model.line, h.model.scroll)
	}
	h.key(tea.KeyPgUp, 0)
	if h.model.line != start {
		t.Fatalf("re pág: línea %d, quería %d", h.model.line, start)
	}
	// Las teclas que desplazan la conversación no la mueven mientras no se ve.
	h.key(tea.KeyHome, 0)
	h.key(tea.KeyUp, tea.ModShift)
	if h.model.scroll != 0 || h.model.line != start {
		t.Fatalf("scroll %d, línea %d", h.model.scroll, h.model.line)
	}
}

func TestCommentTakesTheLineToTheDraft(t *testing.T) {
	h := changing(t, 120, 24)
	h.key(tea.KeyDown, 0)
	h.key(tea.KeyDown, 0)
	h.typeText("c")
	if want := "go/cmd/n-ein/ui.go:359 `head := wrapParts(title)`\n"; h.input() != want {
		t.Fatalf("borrador: %q, esperado %q", h.input(), want)
	}
	if !strings.Contains(h.model.screen(), "n_ein   sesión") {
		t.Fatalf("tras comentar se vuelve a la conversación, a escribir:\n%s", h.model.screen())
	}
	// Una línea vacía se cita solo por su sitio.
	blank := changing(t, 120, 24)
	blank.typeText("j")
	blank.key(tea.KeyDown, 0)
	blank.typeText("c")
	if blank.input() != "go/cmd/n-ein/ui_test.go:2\n" {
		t.Fatalf("borrador de una línea vacía: %q", blank.input())
	}
	h.typeText("usa strings.Cut")
	h.key(tea.KeyEnter, 0)
	if len(h.engine.prompts) != 1 || h.engine.prompts[0] != "go/cmd/n-ein/ui.go:359 `head := wrapParts(title)`\nusa strings.Cut" {
		t.Fatalf("enviado: %q", h.engine.prompts)
	}
}

func TestEnterOpensTheEditorAtTheLine(t *testing.T) {
	h := changing(t, 120, 24)
	t.Setenv("VISUAL", "")
	t.Setenv("EDITOR", "nvim -u NONE")
	h.key(tea.KeyDown, 0)
	h.key(tea.KeyDown, 0)
	cmd := h.model.editorCommand()
	if cmd == nil || strings.Join(cmd.Args, " ") != "nvim -u NONE +359 /home/samu/proyecto/go/cmd/n-ein/ui.go" {
		t.Fatalf("orden del editor: %v", cmd)
	}
	t.Setenv("EDITOR", "")
	if got := strings.Join(h.model.editorCommand().Args, " "); got != "vi +359 /home/samu/proyecto/go/cmd/n-ein/ui.go" {
		t.Fatalf("sin EDITOR: %q", got)
	}
}

func TestDiffIsReloadedAfterATool(t *testing.T) {
	h := changing(t, 120, 24)
	loaded := len(h.diffs)
	h.send(eventMsg{engine.ToolFinished{ID: "x", Name: "edit", Ran: true}})
	if len(h.diffs) != loaded+1 || h.diffs[len(h.diffs)-1] != "go/cmd/n-ein/ui.go" {
		t.Fatalf("diffs cargados: %q", h.diffs)
	}
}

func TestTabCyclesEditorReceiptsAndChanges(t *testing.T) {
	h := changing(t, 120, 24)
	// Sin recibos, el primer tab ya abrió los cambios; el siguiente vuelve al editor.
	h.key(tea.KeyTab, 0)
	h.typeText("x")
	if h.input() != "x" {
		t.Fatalf("tab debía volver al editor: %q", h.input())
	}
	h.key('u', tea.ModCtrl)
	h.event(
		engine.ToolStarted{ID: "t", Name: "bash", Args: map[string]any{"command": "ls"}},
		engine.ToolFinished{ID: "t", Name: "bash", Output: "a\n", Ran: true},
	)
	h.key(tea.KeyTab, 0)
	if !strings.Contains(h.model.screen(), "▸ ✓ ejecuta   ls") {
		t.Fatalf("con recibos, tab va primero a ellos:\n%s", h.model.screen())
	}
	h.key(tea.KeyTab, 0)
	if !strings.Contains(h.model.screen(), "n_ein   cambios") {
		t.Fatalf("y después a los cambios:\n%s", h.model.screen())
	}
}

func TestChangesViewWithoutChangesIsNotOffered(t *testing.T) {
	h := wide(t, 120, 24, survey{})
	h.key(tea.KeyTab, 0)
	if strings.Contains(h.model.screen(), "n_ein   cambios") {
		t.Fatalf("sin cambios no hay vista que abrir:\n%s", h.model.screen())
	}
}

func TestChangesViewFitsWithoutTheRail(t *testing.T) {
	for _, size := range [][2]int{{60, 16}, {100, 30}} {
		h := changing(t, size[0], size[1])
		lines := h.screen()
		if len(lines) != size[1] {
			t.Fatalf("%v: %d líneas", size, len(lines))
		}
		for _, line := range lines {
			if got := ansi.StringWidth(line); got > size[0] {
				t.Fatalf("%v: línea de %d: %q", size, got, line)
			}
		}
		if !strings.Contains(strings.Join(lines, "\n"), "go/cmd/n-ein/ui.go   +9 −3   1 de 2") {
			t.Fatalf("%v: sin carril, la vista sigue diciendo qué fichero es:\n%s", size, strings.Join(lines, "\n"))
		}
	}
}

// El diff real: lo modificado frente a HEAD y un fichero nuevo entero.
func TestGitDiffRows(t *testing.T) {
	project := t.TempDir()
	git := func(args ...string) {
		t.Helper()
		cmd := exec.Command("git", append([]string{"-C", project, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"}, args...)...)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
	}
	write := func(path, content string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(project, path), []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	git("init", "-q")
	write("a.txt", "uno\ndos\ntres\n")
	git("add", "-A")
	git("commit", "-qm", "base")
	write("a.txt", "uno\nDOS\ntres\n")
	write("nuevo.txt", "x\ny\n")
	rows := gitDiff(project, "a.txt")
	var got []string
	for _, row := range rows {
		got = append(got, row.Kind+":"+row.Text)
	}
	if strings.Join(got, " ") != "hunk:1 same:uno removed:dos added:DOS same:tres" {
		t.Fatalf("filas de a.txt: %q", got)
	}
	if rows := gitDiff(project, "nuevo.txt"); len(rows) != 2 || rows[0].Kind != "added" || rows[1].Text != "y" {
		t.Fatalf("filas del fichero nuevo: %+v", rows)
	}
}
