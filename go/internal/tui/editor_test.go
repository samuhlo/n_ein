package tui

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/engine"
)

func (h *harness) input() string { return h.model.editor.Value() }

// foot son las líneas desde la regla hasta el final, sin espacios de cola.
func (h *harness) foot() string {
	lines := h.screen()
	for index, line := range lines {
		if strings.HasPrefix(strings.TrimSpace(line), "──") {
			var out []string
			for _, kept := range lines[index+1:] {
				out = append(out, strings.TrimRight(kept, " "))
			}
			return strings.TrimRight(strings.Join(out, "\n"), "\n")
		}
	}
	h.t.Fatalf("pantalla sin regla:\n%s", strings.Join(lines, "\n"))
	return ""
}

func (h *harness) settle(prompt string) {
	h.t.Helper()
	h.typeText(prompt)
	h.key(tea.KeyEnter, 0)
	h.event(engine.UserMessage{Text: prompt}, engine.Settled{})
}

func TestEditorWritesSeveralLines(t *testing.T) {
	h := open(t, 72, 24)
	h.typeText("primera línea")
	h.key(tea.KeyEnter, tea.ModAlt)
	h.typeText("segunda")
	if want := "  ▸ primera línea\n    segunda\n\n  enter envía · ? ayuda · ctrl+c salir"; h.foot() != want {
		t.Fatalf("pie:\n%s\n\nesperado:\n%s", h.foot(), want)
	}
	// El cursor de la terminal queda tras lo último escrito: margen, `▸ ` y siete letras.
	view := h.model.View()
	lines := h.screen()
	if view.Cursor == nil || view.Cursor.X != 11 || !strings.Contains(lines[view.Cursor.Y], "segunda") {
		t.Fatalf("cursor: %+v", view.Cursor)
	}
	h.key(tea.KeyEnter, 0)
	if len(h.engine.prompts) != 1 || h.engine.prompts[0] != "primera línea\nsegunda" || h.input() != "" {
		t.Fatalf("enviado %q, queda %q", h.engine.prompts, h.input())
	}
}

func TestPasteKeepsLinesAndDropsControlSequences(t *testing.T) {
	h := open(t, 72, 24)
	h.send(tea.PasteMsg{Content: "uno\ndos\x1b[2J\ttres"})
	if h.input() != "uno\ndos    tres" {
		t.Fatalf("pegado: %q", h.input())
	}
}

func TestHistoryRecallsWhatWasSent(t *testing.T) {
	h := open(t, 72, 24)
	h.settle("uno")
	h.settle("dos")
	h.typeText("a medias")
	h.key('p', tea.ModCtrl)
	if h.input() != "dos" {
		t.Fatalf("arriba: %q", h.input())
	}
	h.key('p', tea.ModCtrl)
	h.key('p', tea.ModCtrl)
	if h.input() != "uno" {
		t.Fatalf("arriba hasta el principio: %q", h.input())
	}
	h.key('n', tea.ModCtrl)
	h.key('n', tea.ModCtrl)
	if h.input() != "a medias" {
		t.Fatalf("abajo debía devolver lo que se estaba escribiendo: %q", h.input())
	}
}

func TestArrowsReadBeyondDraft(t *testing.T) {
	for _, draft := range []string{"uno\ndos", strings.Repeat("palabra ", 18)} {
		h := long(t)
		h.send(tea.PasteMsg{Content: draft})
		h.key(tea.KeyUp, 0)
		if h.input() != draft || h.model.scroll != 0 {
			t.Fatalf("subir dentro del borrador: %q, scroll %d", h.input(), h.model.scroll)
		}
		for range 6 {
			h.key(tea.KeyUp, 0)
		}
		before := h.model.scroll
		h.key(tea.KeyDown, 0)
		if before == 0 || h.model.scroll != before || h.input() != draft {
			t.Fatalf("bajar dentro del borrador: %q, scroll %d → %d", h.input(), before, h.model.scroll)
		}
		for range 8 {
			h.key(tea.KeyDown, 0)
		}
		if h.model.scroll != 0 || h.input() != draft {
			t.Fatalf("bajar al final: %q, scroll %d", h.input(), h.model.scroll)
		}
	}
}

// El encargo que abre el turno ya está en pantalla: su eco desde Pi no lo repite.
func TestOwnMessageIsNotShownTwice(t *testing.T) {
	h := open(t, 72, 24)
	h.typeText("hola")
	h.key(tea.KeyEnter, 0)
	h.event(engine.UserMessage{Text: "hola"})
	if count := strings.Count(h.model.screen(), "▏ hola"); count != 1 {
		t.Fatalf("el encargo aparece %d veces:\n%s", count, h.model.screen())
	}
}

func TestEnterWhileWorkingQueuesAndEscTakesItBack(t *testing.T) {
	h := open(t, 72, 24)
	h.typeText("bash: sleep 30")
	h.key(tea.KeyEnter, 0)
	h.event(engine.UserMessage{Text: "bash: sleep 30"})
	if !strings.Contains(h.foot(), "▸ escribe para redirigir a ein · enter lo encola") {
		t.Fatalf("pie:\n%s", h.foot())
	}
	h.typeText("mejor usa sleep 1")
	h.key(tea.KeyEnter, 0)
	if len(h.engine.prompts) != 1 || len(h.engine.steered) != 1 || h.engine.steered[0] != "mejor usa sleep 1" || h.input() != "" {
		t.Fatalf("encargos %q, en cola %q, entrada %q", h.engine.prompts, h.engine.steered, h.input())
	}
	h.event(engine.Queue{Steering: []string{"mejor usa sleep 1"}})
	screen := h.model.screen()
	if !strings.Contains(screen, "· en cola  mejor usa sleep 1") || strings.Contains(screen, "▏ mejor usa sleep 1") {
		t.Fatalf("lo encolado se anuncia, pero no entra aún en la conversación:\n%s", screen)
	}

	// Pi lo entrega: sale de la cola y entra en la conversación.
	h.event(engine.Queue{}, engine.UserMessage{Text: "mejor usa sleep 1"})
	screen = h.model.screen()
	if strings.Contains(screen, "en cola") || !strings.Contains(screen, "▏ mejor usa sleep 1") {
		t.Fatalf("pantalla tras la entrega:\n%s", screen)
	}

	// Con algo en la cola, esc lo devuelve al editor antes de interrumpir.
	h.typeText("otra cosa")
	h.key(tea.KeyEnter, 0)
	h.event(engine.Queue{Steering: []string{"otra cosa"}})
	h.engine.queue = []string{"otra cosa"}
	h.typeText("y esto")
	h.key(tea.KeyEscape, 0)
	if h.engine.unqueued != 1 || h.engine.aborts != 1 {
		t.Fatalf("vaciados %d, interrupciones %d", h.engine.unqueued, h.engine.aborts)
	}
	if h.input() != "otra cosa\ny esto" {
		t.Fatalf("lo encolado debía volver al editor delante de lo escrito: %q", h.input())
	}
}

var someCommands = []engine.Command{
	{Name: "nein:estado", Description: "Ver objetivo, tareas, criterios y siguiente paso", Source: "extension"},
	{Name: "nein:models", Description: "Modelo y esfuerzo", Source: "extension"},
	{Name: "todo", Description: "Muestra las casillas", Source: "extension"},
	{Name: "handoff", Description: "Prepara el relevo a Claude", Source: "extension"},
	{Name: "skill:tdd", Description: "Test-first development", Source: "skill"},
}

func withCommands(t *testing.T) *harness {
	t.Helper()
	h := open(t, 72, 24)
	h.send(commandsMsg{list: someCommands})
	return h
}

func TestSlashListsWhatCanRun(t *testing.T) {
	h := withCommands(t)
	h.typeText("/")
	want := strings.Join([]string{
		"  ▸ /",
		"  ▸ /nuevo        empieza una conversación nueva",
		"    /clear        empieza una conversación nueva",
		"    /modelos      modelos de la sesión y de cada clase",
		"    /compactar    resume la conversación para liberar contexto",
		"    /movimiento   completo, calmado o apagado",
		"    /sesiones     otra sesión guardada de este proyecto",
		"    /salir        cierra la sesión",
		"    /nein:estado  Ver objetivo, tareas, criterios y siguiente paso",
		// La lista enseña ocho filas: /handoff y /skill:tdd quedan debajo, a una flecha.
		"",
		"  ↑↓ elegir · tab completa · enter ejecuta · esc cierra",
	}, "\n")
	// Los comandos cuyo panel no cruza por RPC no se ofrecen.
	if h.foot() != want {
		t.Fatalf("pie:\n%s\n\nesperado:\n%s", h.foot(), want)
	}
	h.typeText("est")
	if !strings.Contains(h.foot(), "▸ /nein:estado") || strings.Contains(h.foot(), "/nuevo") {
		t.Fatalf("filtro:\n%s", h.foot())
	}
	h.key(tea.KeyTab, 0)
	if h.input() != "/nein:estado " {
		t.Fatalf("tab debía completar: %q", h.input())
	}
	h.typeText("ahora")
	h.key(tea.KeyEnter, 0)
	if len(h.engine.prompts) != 1 || h.engine.prompts[0] != "/nein:estado ahora" {
		t.Fatalf("enviado: %q", h.engine.prompts)
	}
}

func TestSlashEnterRunsTheChosenCommand(t *testing.T) {
	h := withCommands(t)
	h.typeText("/skill")
	h.key(tea.KeyEnter, 0)
	if len(h.engine.prompts) != 1 || h.engine.prompts[0] != "/skill:tdd" {
		t.Fatalf("enviado: %q", h.engine.prompts)
	}
	// Un comando que Pi atiende sin abrir turno no deja la sesión «trabajando».
	h.send(promptedMsg{disposition: engine.Handled})
	if strings.Contains(h.model.screen(), "thinking…") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.typeText("/")
	h.key(tea.KeyEscape, 0)
	if strings.Contains(h.foot(), "/nuevo") || h.input() != "/" {
		t.Fatalf("esc debía cerrar la lista sin borrar lo escrito: %q\n%s", h.input(), h.foot())
	}
}

func TestOwnCommands(t *testing.T) {
	h := withCommands(t)
	h.settle("hola")
	h.typeText("/nue")
	h.key(tea.KeyEnter, 0)
	if h.engine.fresh != 1 || len(h.engine.prompts) != 1 {
		t.Fatalf("sesiones nuevas %d, encargos %q", h.engine.fresh, h.engine.prompts)
	}
	if strings.Contains(h.model.screen(), "▏ hola") || !strings.Contains(h.model.screen(), "cuéntame qué necesitas") {
		t.Fatalf("la conversación debía vaciarse:\n%s", h.model.screen())
	}
	h.typeText("/compactar")
	h.key(tea.KeyEnter, 0)
	if h.engine.compacts != 1 {
		t.Fatalf("compactaciones: %d", h.engine.compacts)
	}
	h.typeText("/salir")
	h.key(tea.KeyEnter, 0)
	if h.engine.closed != 1 {
		t.Fatalf("cierres: %d", h.engine.closed)
	}
}

func TestPermissionsShortcutKeepsDraftAndShowsMode(t *testing.T) {
	for _, width := range []int{72, 152} {
		h := open(t, width, 36)
		h.typeText("mi borrador")
		h.key('p', tea.ModAlt)
		if h.input() != "mi borrador" || len(h.engine.prompts) != 1 || h.engine.prompts[0] != "/permisos" {
			t.Fatalf("atajo: %q, %q", h.input(), h.engine.prompts)
		}
		h.event(engine.Status{Key: "nein-permissions", Text: "solo lectura"})
		if !strings.Contains(h.model.screen(), "solo lectura") {
			t.Fatal(h.model.screen())
		}
	}
}

// El perfil elegido tras el límite de uso vale solo aquí: se ve mientras la sesión siga con él.
func TestSessionProfileIsVisible(t *testing.T) {
	for _, width := range []int{72, 152} {
		h := open(t, width, 36)
		if strings.Contains(h.model.screen(), "perfil «") {
			t.Fatalf("ancho %d: sin perfil de sesión no se dice nada", width)
		}
		h.event(engine.Status{Key: "nein-profile", Text: "perfil «mixto» en esta sesión"})
		if !strings.Contains(h.model.screen(), "perfil «mixto» en esta sesión") {
			t.Fatalf("ancho %d:\n%s", width, h.model.screen())
		}
	}
}

func TestScheduledResumeIsVisible(t *testing.T) {
	for _, width := range []int{72, 152} {
		h := open(t, width, 36)
		h.event(engine.Status{Key: "nein-resume", Text: "continúa a las 14:36 (en 2h 11m)"})
		if !strings.Contains(h.model.screen(), "continúa a las 14:36") {
			t.Fatalf("ancho %d:\n%s", width, h.model.screen())
		}
		h.event(engine.Status{Key: "nein-resume"})
		if strings.Contains(h.model.screen(), "continúa a las") {
			t.Fatalf("ancho %d: sigue tras cancelarse", width)
		}
	}
}

func TestClearStartsAnotherSession(t *testing.T) {
	h := withCommands(t)
	h.settle("antes")
	h.typeText("/clear")
	h.key(tea.KeyEnter, 0)
	if h.engine.fresh != 1 || len(h.engine.prompts) != 1 || strings.Contains(h.model.screen(), "▏ antes") {
		t.Fatalf("/clear no abrió una sesión limpia:\n%s", h.model.screen())
	}
}

func TestNewSessionRefusedKeepsTheConversation(t *testing.T) {
	h := withCommands(t)
	h.settle("hola")
	h.engine.keep = true
	h.typeText("/nuevo")
	h.key(tea.KeyEnter, 0)
	if !strings.Contains(h.model.screen(), "▏ hola") || !strings.Contains(h.model.screen(), "una extensión impidió") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
}

func TestAtCompletesAFile(t *testing.T) {
	h := open(t, 72, 24)
	h.model.files = func() []string {
		return []string{"README.md", "go/cmd/n-ein/ui.go", "go/cmd/n-ein/ui_test.go", "go/internal/tui/model.go", "docs/guia.md"}
	}
	h.typeText("mira @ui")
	want := strings.Join([]string{
		"  ▸ mira @ui",
		"  ▸ go/cmd/n-ein/ui.go",
		"    go/cmd/n-ein/ui_test.go",
		"    docs/guia.md",
		"    go/internal/tui/model.go",
		"",
		"  ↑↓ elegir · tab o enter completa · esc cierra",
	}, "\n")
	if h.foot() != want {
		t.Fatalf("pie:\n%s\n\nesperado:\n%s", h.foot(), want)
	}
	h.key(tea.KeyDown, 0)
	h.key(tea.KeyEnter, 0)
	if h.input() != "mira @go/cmd/n-ein/ui_test.go " || len(h.engine.prompts) != 0 {
		t.Fatalf("entrada %q, enviado %q", h.input(), h.engine.prompts)
	}
	h.typeText("y @zzz")
	if strings.Contains(h.foot(), "elegir") {
		t.Fatalf("sin coincidencias no hay lista:\n%s", h.foot())
	}
}

func TestEditorAndListsFitNarrowTerminals(t *testing.T) {
	for _, size := range [][2]int{{40, 14}, {60, 20}, {160, 40}} {
		h := open(t, size[0], size[1])
		h.send(commandsMsg{list: someCommands})
		h.send(tea.PasteMsg{Content: strings.Repeat("una línea bastante larga para partirse\n", 12)})
		h.typeText("/")
		for _, state := range []string{"editor lleno", "lista"} {
			lines := h.screen()
			if len(lines) != size[1] {
				t.Fatalf("%v %s: %d líneas", size, state, len(lines))
			}
			for _, line := range lines {
				if got := ansi.StringWidth(line); got > size[0] {
					t.Fatalf("%v %s: línea de %d: %q", size, state, got, line)
				}
			}
			h.key('u', tea.ModCtrl)
			h.model.editor.Reset()
			h.typeText("/")
		}
	}
}
