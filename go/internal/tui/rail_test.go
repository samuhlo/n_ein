package tui

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/engine"
	"n_ein/internal/workdoc"
)

var surveyed = survey{
	doc:       true,
	objective: "el aviso de versión nueva cabe en 80 columnas sin mover el menú",
	tasks: []workdoc.Task{
		{State: workdoc.Done, Text: "T1 · reproducir en 80 columnas — test rojo"},
		{State: workdoc.Done, Text: "T2 · test del recorte — verde"},
		{State: workdoc.Open, Text: "T3 · partir el aviso — lo que entrega. Blocked by: T2."},
		{State: workdoc.Open, Text: "T4 · notas de versión — texto. Blocked by: T3."},
		{State: workdoc.Dropped, Text: "T5 · otra cosa — descartada: no hace falta"},
	},
	changes: []change{{path: "go/cmd/n-ein/ui.go", added: 9, removed: 3}, {path: "go/cmd/n-ein/ui_test.go", added: 14}},
	branch:  "feat/aviso-80col",
	stats:   engine.Stats{Model: "nein/auto", Thinking: "medium", ContextPercent: 38.2, ContextWindow: 272000},
}

// wide abre una sesión ancha con el carril ya informado.
func wide(t *testing.T, width, height int, data survey) *harness {
	t.Helper()
	h := open(t, width, height)
	h.model.inspect = func() survey { h.surveys++; return data }
	h.send(surveyMsg{data})
	return h
}

func TestRailShowsJobChangesAndSession(t *testing.T) {
	h := wide(t, 120, 34, surveyed)
	h.typeText("que parta en dos líneas sin mover el menú")
	h.key(tea.KeyEnter, 0)
	h.event(
		engine.Route{Model: "openai-codex/gpt-6-sol", Thinking: "medium", Class: "ordinario"},
		engine.Status{Key: "nein-usage", Text: "Codex 5h 23% · sem 40% │ Claude 5h 82% (2h 0m)"},
		engine.TextDelta{Text: "El aviso se compone en renderHome como una sola fila centrada."},
		engine.MessageDone{Stop: "toolUse", Blocks: []engine.Block{{Text: "El aviso se compone en renderHome como una sola fila centrada."}}},
		engine.ToolStarted{ID: "a", Name: "bash", Args: map[string]any{"command": "go test ./cmd/n-ein/ -run TestHome"}},
	)
	h.now = h.now.Add(6 * time.Second)
	h.expectScreen(`
  n_ein   sesión                                                                                    proyecto · preview

  ▏ que parta en dos líneas sin mover el menú                                      │  // 001  ENCARGO
                                                                                   │
  El aviso se compone en renderHome como una sola fila centrada.                   │  el aviso de versión nueva cabe
                                                                                   │  en 80 columnas sin mover el menú
  ▸ ejecuta   go test ./cmd/n-ein/ -run TestHome                                   │
                                                                                   │  ✓ T1 reproducir en 80 columnas
                                                                                   │  ✓ T2 test del recorte
                                                                                   │  ▸ T3 partir el aviso
                                                                                   │    T4 notas de versión
                                                                                   │
                                                                                   │  // 002  CAMBIOS
                                                                                   │
                                                                                   │  go/cmd/n-ein/ui.go       +9   −3
                                                                                   │  go/cmd/n-ein/ui_test.go +14
                                                                                   │
                                                                                   │  // 003  SESIÓN
                                                                                   │
                                                                                   │  modelo    gpt-6-sol · medium
                                                                                   │  rama      feat/aviso-80col
                                                                                   │
                                                                                   │  contexto   38% ━━━━──────
                                                                                   │  codex 5h   23% ━━────────
                                                                                   │  codex sem  40% ━━━━──────
                                                                                   │  claude 5h  82% ━━━━━━━━── 2h 0m
                                                                                   │
   u   testing…  6 s · esc interrumpe                                              │
                                                                                   │
  ──────────────────────────────────────────────────────────────────────────────   │
  ▸ escribe para redirigir a ein · enter lo encola                                 │
                                                                                   │
  enter encola · esc interrumpe · tab bloques · ? ayuda · ctrl+c salir
`)
}

func TestRailHidesWithCtrlBAndInNarrowTerminals(t *testing.T) {
	h := wide(t, 120, 34, surveyed)
	if !strings.Contains(h.model.screen(), "// 001  ENCARGO") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.key('b', tea.ModCtrl)
	screen := h.model.screen()
	if strings.Contains(screen, "ENCARGO") || strings.Contains(screen, "│") {
		t.Fatalf("ctrl+b debía ocultar el carril:\n%s", screen)
	}
	// Sin carril, la conversación recupera el ancho.
	rule := ""
	for _, line := range h.screen() {
		if strings.HasPrefix(strings.TrimSpace(line), "──") {
			rule = strings.TrimSpace(line)
		}
	}
	if ansi.StringWidth(rule) != 116 {
		t.Fatalf("regla sin carril: %q", rule)
	}
	h.key('b', tea.ModCtrl)
	if !strings.Contains(h.model.screen(), "// 001  ENCARGO") {
		t.Fatal("ctrl+b debía volver a mostrarlo")
	}
	h.send(tea.WindowSizeMsg{Width: 100, Height: 30})
	screen = h.model.screen()
	if strings.Contains(screen, "ENCARGO") || strings.Contains(screen, "ctrl+b") {
		t.Fatalf("en 100 columnas no cabe el carril ni se ofrece:\n%s", screen)
	}
}

func TestRailWithoutWorkDocumentOrChanges(t *testing.T) {
	h := wide(t, 120, 30, survey{branch: "main", stats: engine.Stats{Model: "openai-codex/gpt-6-luna", Thinking: "high", ContextPercent: -1}})
	screen := h.model.screen()
	for _, want := range []string{
		"│  // 001  ENCARGO\n", "│  sin documento de trabajo\n", "│  sin cambios\n",
		"│  modelo    gpt-6-luna · high\n", "│  rama      main\n", "│  contexto     –\n",
	} {
		if !strings.Contains(screen, want) {
			t.Fatalf("falta %q:\n%s", want, screen)
		}
	}
}

func TestRailIsSurveyedAfterEachToolAndTurn(t *testing.T) {
	h := wide(t, 120, 34, surveyed)
	h.typeText("hola")
	h.key(tea.KeyEnter, 0)
	before := h.surveys
	h.send(eventMsg{engine.ToolStarted{ID: "a", Name: "edit", Args: map[string]any{"path": "a.go"}}})
	if h.surveys != before {
		t.Fatal("empezar una herramienta no cambia nada que medir")
	}
	h.send(eventMsg{engine.ToolFinished{ID: "a", Name: "edit", Ran: true}})
	if h.surveys != before+1 {
		t.Fatalf("tras la herramienta: %d medidas", h.surveys-before)
	}
	h.send(eventMsg{engine.Settled{}})
	if h.surveys != before+2 {
		t.Fatalf("tras el turno: %d medidas", h.surveys-before)
	}
}

func TestRailFitsWhenTheJobIsLong(t *testing.T) {
	long := surveyed
	long.tasks = nil
	for i := 1; i <= 30; i++ {
		state := workdoc.Open
		if i < 18 {
			state = workdoc.Done
		}
		long.tasks = append(long.tasks, workdoc.Task{State: state, Text: "T" + strings.Repeat("1", i%3+1) + " · tarea número " + strings.Repeat("x", i)})
	}
	for i := 0; i < 40; i++ {
		long.changes = append(long.changes, change{path: "src/" + strings.Repeat("dir/", i%5) + "fichero.go", added: i})
	}
	for _, size := range [][2]int{{120, 24}, {140, 34}, {220, 60}} {
		h := wide(t, size[0], size[1], long)
		lines := h.screen()
		if len(lines) != size[1] {
			t.Fatalf("%v: %d líneas", size, len(lines))
		}
		for _, line := range lines {
			if got := ansi.StringWidth(line); got > size[0] {
				t.Fatalf("%v: línea de %d: %q", size, got, line)
			}
		}
		screen := strings.Join(lines, "\n")
		// Por largo que sea, se ve la tarea en curso y las tres secciones.
		for _, want := range []string{"▸ T", "// 002  CAMBIOS", "// 003  SESIÓN", "contexto"} {
			if !strings.Contains(screen, want) {
				t.Fatalf("%v: falta %q:\n%s", size, want, screen)
			}
		}
	}
}

func TestQuotaStatusBecomesMeters(t *testing.T) {
	got := quotas("Codex 5h 23% · sem 40% │ Claude 5h 82% (2h 0m) · uso extra")
	want := []quota{{"codex 5h", 23, ""}, {"codex sem", 40, ""}, {"claude 5h", 82, "2h 0m"}}
	if len(got) != len(want) {
		t.Fatalf("cuotas: %+v", got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("cuota %d: %+v, esperada %+v", i, got[i], want[i])
		}
	}
	if len(quotas("texto que no es de cuotas")) != 0 || len(quotas("")) != 0 {
		t.Fatal("un estado ilegible no produce medidores")
	}
}

// La medida real: lo modificado frente a HEAD, lo nuevo y el documento de la rama.
func TestLookReadsGitAndTheWorkDocument(t *testing.T) {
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
		full := filepath.Join(project, path)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	git("init", "-q", "-b", "feat/carril")
	write("a.txt", "uno\ndos\ntres\n")
	write("docs/work/2026-12-11-carril.md", "# Carril\n\nEstado: activo · Rama: feat/carril\nObjetivo: ver el encargo\x1b[2J sin preguntar.\n\n## Tareas\n\n- [x] T1 · Medir\x1b]52;c;aGk=\x07 — hecho\n- [ ] T2 · Pintar — lo que entrega. Blocked by: T1.\n")
	git("add", "-A")
	git("commit", "-qm", "base")
	write("a.txt", "uno\nDOS\ntres\ncuatro\n")
	write("nuevo.txt", "x\ny\nz\n")

	h := open(t, 120, 34)
	h.model.options.Project = project
	found := h.model.look()
	if !found.doc || found.objective != "ver el encargo sin preguntar." || len(found.tasks) != 2 || found.branch != "feat/carril" {
		t.Fatalf("documento: %+v", found)
	}
	// El documento es texto del disco: sus secuencias de control no llegan a la pantalla.
	if found.tasks[0].Text != "T1 · Medir — hecho" {
		t.Fatalf("tarea sin limpiar: %q", found.tasks[0].Text)
	}
	want := []change{{path: "a.txt", added: 2, removed: 1}, {path: "nuevo.txt", added: 3}}
	if len(found.changes) != 2 || found.changes[0] != want[0] || found.changes[1] != want[1] {
		t.Fatalf("cambios: %+v", found.changes)
	}
}

// Con sitio de sobra no se esconde nada: todos los cambios y todas las tareas.
func TestRailShowsEverythingThatFits(t *testing.T) {
	data := surveyed
	data.changes = []change{{path: "a.go", added: 1}, {path: "b.go", added: 2}, {path: "c.go", added: 3}, {path: "d.go", added: 4}, {path: "e.go", added: 5}}
	h := wide(t, 120, 34, data)
	screen := h.model.screen()
	if strings.Contains(screen, "más") || !strings.Contains(screen, "│  e.go") || !strings.Contains(screen, "T4 notas de versión") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	// Con el alto justo, los cambios ceden hasta tres filas y la tarea en curso sigue a la vista.
	h.send(tea.WindowSizeMsg{Width: 120, Height: 26})
	screen = h.model.screen()
	if !strings.Contains(screen, "▸ T3 partir el aviso") || !strings.Contains(screen, "… 3 más") || !strings.Contains(screen, "│  b.go") {
		t.Fatalf("pantalla en 26 filas:\n%s", screen)
	}
}

// Al medir el carril la interfaz dice qué sesión tiene abierta, para que el launcher sepa después
// que se usó aquí. Sin sesión todavía, o sin quien lo apunte, no pasa nada.
func TestSurveyReportsTheSessionInUse(t *testing.T) {
	h := open(t, 120, 30)
	var seen []string
	h.model.options.Remember = func(id string) { seen = append(seen, id) }
	h.model.look()
	if len(seen) != 0 {
		t.Fatalf("sin sesión no hay nada que apuntar: %q", seen)
	}
	h.engine.stats.Session = "01a27406-8026-7120-9106-a82129ff49c3"
	h.model.look()
	if len(seen) != 1 || seen[0] != "01a27406-8026-7120-9106-a82129ff49c3" {
		t.Fatalf("apuntado: %q", seen)
	}
	h.model.options.Remember = nil
	h.model.look()
}

// Un medidor avisa con su color cuando queda poco: amarillo desde el 75 % y rojo desde el 90 %,
// los mismos umbrales que la barra de estado de Claude.
func TestMetersWarnAsTheyFill(t *testing.T) {
	m := colored(t)
	for percent, want := range map[int]string{38: "gris", 74: "gris", 75: "clave", 89: "clave", 90: "rojo", 100: "rojo"} {
		if got := tagged(m.meter("contexto", percent, "")); !strings.Contains(got, fmt.Sprintf("[%s:%3d%% ]", want, percent)) {
			t.Errorf("%d %%: %s", percent, got)
		}
	}
}

// El acento sigue a lo que está vivo: con ein trabajando lo llevan el recibo y la pala, y la
// marca de la entrada lo cede hasta que vuelve a ser el turno de escribir.
func TestThePromptMarkYieldsTheAccentWhileWorking(t *testing.T) {
	m := colored(t)
	accent, clear := "38;2;255;202;64m▸", "38;2;250;243;240m▸"
	if got := m.editorLines(40)[0]; !strings.Contains(got, accent) {
		t.Errorf("en reposo: %q", got)
	}
	m.phase = thinking
	if got := m.editorLines(40)[0]; strings.Contains(got, accent) || !strings.Contains(got, clear) {
		t.Errorf("trabajando: %q", got)
	}
}

// railText es lo que se ve del carril, fila a fila.
func railText(h *harness) string {
	var rows []string
	for _, line := range h.screen() {
		// La regla que separa el carril engorda donde va la barra de posición.
		if _, rail, found := strings.Cut(strings.ReplaceAll(line, "┃", "│"), "│  "); found {
			rows = append(rows, rail)
		}
	}
	return strings.Join(rows, "\n")
}

// Cuando el carril no cabe, la rueda con el puntero sobre él lo desplaza a él y no a la
// conversación; con el puntero sobre la conversación, al revés.
func TestTheRailScrollsOnItsOwn(t *testing.T) {
	h := wide(t, 120, 18, surveyed)
	tall(h)
	if rail := railText(h); !strings.HasPrefix(rail, "// 001  ENCARGO") || strings.Contains(rail, "contexto") || !strings.HasSuffix(rail, "↓ 5 más") {
		t.Fatalf("carril sin desplazar:\n%s", rail)
	}
	h.send(tea.MouseWheelMsg{X: 100, Y: 8, Button: tea.MouseWheelDown})
	if rail := railText(h); !strings.HasPrefix(rail, "↑ 4 más") || !strings.HasSuffix(rail, "↓ 2 más") || h.model.scroll != 0 {
		t.Fatalf("la rueda sobre el carril debía bajarlo sin mover la conversación (%d):\n%s", h.model.scroll, rail)
	}
	// Al final no hay más que bajar, y subir lo devuelve al principio.
	h.send(tea.MouseWheelMsg{X: 100, Y: 8, Button: tea.MouseWheelDown})
	h.send(tea.MouseWheelMsg{X: 100, Y: 8, Button: tea.MouseWheelDown})
	if rail := railText(h); !strings.HasPrefix(rail, "↑ 5 más") || !strings.HasSuffix(rail, "contexto   38% ━━━━──────") || h.model.scroll != 0 {
		t.Fatalf("el final del carril (%d):\n%s", h.model.scroll, rail)
	}
	h.send(tea.MouseWheelMsg{X: 100, Y: 8, Button: tea.MouseWheelUp})
	h.send(tea.MouseWheelMsg{X: 100, Y: 8, Button: tea.MouseWheelUp})
	if rail := railText(h); !strings.HasPrefix(rail, "// 001  ENCARGO") || h.model.scroll != 0 {
		t.Fatalf("de vuelta arriba (%d):\n%s", h.model.scroll, rail)
	}
	before := railText(h)
	h.send(tea.MouseWheelMsg{X: 10, Y: 8, Button: tea.MouseWheelUp})
	if h.model.scroll != 3 || railText(h) != before {
		t.Fatalf("la rueda sobre la conversación es suya: %d\n%s", h.model.scroll, railText(h))
	}
}

// Si el carril cabe entero no hay nada que desplazar en él: la rueda sigue moviendo la conversación.
func TestTheWheelOverARailThatFitsMovesTheConversation(t *testing.T) {
	h := wide(t, 120, 34, surveyed)
	tall(h)
	before := railText(h)
	h.send(tea.MouseWheelMsg{X: 100, Y: 8, Button: tea.MouseWheelUp})
	if h.model.scroll != 3 || railText(h) != before || strings.Contains(before, "más") {
		t.Fatalf("carril entero: %d\n%s", h.model.scroll, railText(h))
	}
}

// manyTasks es un encargo con más tareas de las que caben plegadas, y títulos que no caben en una fila.
func manyTasks() survey {
	data := surveyed
	data.tasks = nil
	for i := 1; i <= 16; i++ {
		state := workdoc.Open
		if i < 6 {
			state = workdoc.Done
		}
		data.tasks = append(data.tasks, workdoc.Task{State: state, Text: fmt.Sprintf("T%d · tarea %d con un título largo de verdad — lo que entrega", i, i)})
	}
	return data
}

// Las tareas del carril van plegadas: una fila por tarea, el título cortado y, si no caben,
// cuántas faltan. alt+t las despliega todas con su título entero, y otra vez las pliega.
func TestTasksUnfoldInTheRail(t *testing.T) {
	h := wide(t, 120, 34, manyTasks())
	folded := railText(h)
	if !strings.Contains(folded, "▸ T6 tarea 6 con un título larg…") || !strings.Contains(folded, "… 4 más · alt+t") || strings.Contains(folded, "T16") {
		t.Fatalf("plegadas:\n%s", folded)
	}
	h.key('t', tea.ModAlt)
	h.send(tea.MouseWheelMsg{X: 100, Y: 8, Button: tea.MouseWheelUp})
	h.send(tea.MouseWheelMsg{X: 100, Y: 8, Button: tea.MouseWheelUp})
	h.send(tea.MouseWheelMsg{X: 100, Y: 8, Button: tea.MouseWheelUp})
	open := railText(h)
	for _, want := range []string{"✓ T1 tarea 1 con un título largo\n  de verdad", "▸ T6 tarea 6 con un título largo\n  de verdad", "  T7 tarea 7 con un título largo\n  de verdad"} {
		if !strings.Contains(open, want) {
			t.Fatalf("falta %q desplegadas:\n%s", want, open)
		}
	}
	// Todas no caben en pantalla: el carril se desplaza hasta la última, que dice cómo plegar.
	if !strings.Contains(open, "↓ ") || strings.Contains(open, "· alt+t") {
		t.Fatalf("desplegadas, el carril debía desplazarse:\n%s", open)
	}
	for range 12 {
		h.send(tea.MouseWheelMsg{X: 100, Y: 8, Button: tea.MouseWheelDown})
	}
	if end := railText(h); !strings.Contains(end, "  T16 tarea 16 con un título\n  largo de verdad\nalt+t pliega") || !strings.Contains(end, "contexto") {
		t.Fatalf("el final del carril:\n%s", end)
	}
	h.key('t', tea.ModAlt)
	if railText(h) != folded {
		t.Fatalf("plegadas otra vez:\n%s", railText(h))
	}
	// La tecla no escribe en la entrada.
	if h.input() != "" {
		t.Fatalf("entrada: %q", h.input())
	}
}

// Al desplegar con la tecla, el carril se coloca donde está la tarea en curso.
func TestUnfoldingTasksShowsTheCurrentOne(t *testing.T) {
	data := manyTasks()
	for index := range data.tasks {
		if index < 14 {
			data.tasks[index].State = workdoc.Done
		}
	}
	h := wide(t, 120, 24, data)
	h.key('t', tea.ModAlt)
	if rail := railText(h); !strings.Contains(rail, "▸ T15 tarea 15 con un título\n  largo de verdad") || !strings.HasPrefix(rail, "↑ ") {
		t.Fatalf("la tarea en curso debía quedar a la vista:\n%s", rail)
	}
}

// Un clic en las tareas hace lo mismo que la tecla, y en un fichero sigue abriendo su diff.
func TestClickingTheTasksUnfoldsThem(t *testing.T) {
	h := wide(t, 120, 34, manyTasks())
	row, column := rowOf(h, "… 4 más · alt+t")
	h.click(row, column+3)
	if rail := railText(h); !strings.Contains(rail, "✓ T1 tarea 1 con un título largo\n  de verdad") || h.model.changes {
		t.Fatalf("el clic debía desplegar:\n%s", rail)
	}
	row, column = rowOf(h, "de verdad")
	h.click(row, column+1)
	if rail := railText(h); !strings.Contains(rail, "… 4 más · alt+t") {
		t.Fatalf("el clic debía plegar:\n%s", rail)
	}
	row, column = rowOf(h, "go/cmd/n-ein/ui_test.go")
	h.click(row, column+2)
	if !h.model.changes || h.model.picked != 1 {
		t.Fatalf("el clic en un fichero abre su diff: %v %d", h.model.changes, h.model.picked)
	}
}

// Sin tareas no hay nada que desplegar, y con el carril oculto la tecla lo trae; en una
// terminal estrecha, donde no cabe, lo dice.
func TestUnfoldingTasksWithoutARail(t *testing.T) {
	h := wide(t, 120, 34, survey{})
	h.key('t', tea.ModAlt)
	if !strings.Contains(h.model.screen(), "sin tareas que desplegar") {
		t.Fatalf("sin tareas:\n%s", h.model.screen())
	}
	h = wide(t, 120, 34, manyTasks())
	h.key('b', tea.ModCtrl)
	h.key('t', tea.ModAlt)
	if rail := railText(h); !strings.Contains(rail, "de verdad") {
		t.Fatalf("la tecla debía traer el carril desplegado:\n%s", h.model.screen())
	}
	h = wide(t, 90, 34, manyTasks())
	h.key('t', tea.ModAlt)
	if !strings.Contains(h.model.screen(), "las tareas se ven en el carril, desde 110 columnas") {
		t.Fatalf("estrecha:\n%s", h.model.screen())
	}
}

// En una pantalla grande la conversación ocupa lo que haya y el carril crece con ella, pegado
// al borde derecho: no queda media pantalla vacía a su lado.
func TestWideScreenIsFilledByConversationAndRail(t *testing.T) {
	ruleOf := func(h *harness) (int, int) {
		for _, line := range h.screen() {
			if strings.HasPrefix(strings.TrimSpace(line), "──") {
				// Hasta la línea del carril, si la hay, va la regla de la entrada.
				rule, _, _ := strings.Cut(strings.TrimSpace(line), " ")
				return ansi.StringWidth(rule), ansi.StringWidth(strings.TrimRight(line, " "))
			}
		}
		t.Fatal("sin regla de entrada")
		return 0, 0
	}
	for _, c := range []struct{ width, chat, rail int }{{120, 78, 32}, {160, 110, 40}, {240, 174, 56}, {400, 334, 56}} {
		h := wide(t, c.width, 34, surveyed)
		if got := h.model.railWidth(); got != c.rail {
			t.Fatalf("carril en %d columnas: %d, se esperaba %d", c.width, got, c.rail)
		}
		if chat, _ := ruleOf(h); chat != c.chat {
			t.Fatalf("conversación en %d columnas: %d, se esperaba %d", c.width, chat, c.chat)
		}
		// Sin carril, toda la pantalla es conversación.
		h.key('b', tea.ModCtrl)
		if chat, _ := ruleOf(h); chat != c.width-4 {
			t.Fatalf("sin carril en %d columnas: %d, se esperaba %d", c.width, chat, c.width-4)
		}
	}
}

// El reinicio acompaña siempre a su medidor y el carril más estrecho no se desborda por él.
func TestQuotaResetFitsTheNarrowestRail(t *testing.T) {
	h := wide(t, 110, 34, surveyed)
	h.event(engine.Status{Key: "nein-usage", Text: "Claude 5h 8% (4h 12m) · sem 97% (23h 59m)"})
	screen := h.model.screen()
	for _, want := range []string{"claude 5h   8% ━───────── 4h 12m\n", "claude sem 97% ━━━━━━━━━━ 23h59m\n"} {
		if !strings.Contains(screen, want) {
			t.Fatalf("falta %q:\n%s", want, screen)
		}
	}
	for _, line := range h.screen() {
		if ansi.StringWidth(line) > 110 {
			t.Fatalf("línea más ancha que la pantalla (%d): %q", ansi.StringWidth(line), line)
		}
	}
}
