package tui

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
)

// narrow abre una sesión de 80 columnas con el carril medido: no cabe, y se pliega.
func narrow(t *testing.T, width, height int) *harness {
	t.Helper()
	h := wide(t, width, height, surveyed)
	h.event(engine.Route{Model: "openai-codex/gpt-6-sol", Thinking: "medium"})
	return h
}

func TestNarrowFoldsTheRailIntoAStatusLine(t *testing.T) {
	h := narrow(t, 80, 16)
	h.expectScreen(`
  n_ein   sesión                                            proyecto · preview

  /        comandos, skills y plantillas
  @        un fichero del proyecto
  ctrl+t   ver u ocultar el razonamiento
  ctrl+o   desplegar la salida de las herramientas




  ────────────────────────────────────────────────────────────────────────────
  ▸ cuéntame qué necesitas

  enter envía · ? ayuda · ctrl+c salir
  2/4 ▸ T3 partir el aviso  ·  2 cambios  ·  gpt-6-sol medium  ·  ctx 38%
`)
	// Oculto a mano en una terminal ancha, el carril se pliega igual.
	h.send(tea.WindowSizeMsg{Width: 124, Height: 30})
	if strings.Contains(h.model.screen(), "2/4 ▸ T3") {
		t.Fatalf("con el carril a la vista no hace falta la línea de estado:\n%s", h.model.screen())
	}
	h.key('b', tea.ModCtrl)
	if !strings.Contains(h.model.screen(), "2/4 ▸ T3 partir el aviso  ·  2 cambios") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
}

func TestStatusLineDropsWhatDoesNotFit(t *testing.T) {
	h := narrow(t, 50, 16)
	last := strings.TrimRight(h.screen()[14], " ")
	if last != "  2/4 ▸ T3 partir el aviso  ·  2 cambios" {
		t.Fatalf("línea de estado en 50 columnas: %q", last)
	}
	// Sin nada que contar no hay línea, ni hueco en su lugar.
	empty := open(t, 80, 16)
	if lines := empty.screen(); strings.TrimSpace(lines[14]) != "enter envía · ? ayuda · ctrl+c salir" {
		t.Fatalf("pie sin datos: %q", lines[13:])
	}
}

func TestQuestionKeepsTheStatusLine(t *testing.T) {
	h := narrow(t, 80, 28)
	h.typeText("limpia")
	h.key(tea.KeyEnter, 0)
	h.event(engine.ToolStarted{ID: "t", Name: "bash", Args: map[string]any{"command": "rm -rf victima"}}, guardQuestion)
	lines := h.screen()
	if !strings.Contains(lines[26], "2/4 ▸ T3 partir el aviso") || !strings.Contains(strings.Join(lines, "\n"), "▸ no ejecutar") {
		t.Fatalf("con una pregunta abierta la línea de estado sigue abajo:\n%s", strings.Join(lines, "\n"))
	}
}

func TestTooSmallSaysSo(t *testing.T) {
	for _, size := range [][2]int{{30, 20}, {80, 8}} {
		h := narrow(t, size[0], size[1])
		lines := h.screen()
		screen := strings.Join(lines, "\n")
		if len(lines) != size[1] || !strings.Contains(screen, "40×10") || strings.Contains(screen, "──") {
			t.Fatalf("%v:\n%s", size, screen)
		}
		for _, line := range lines {
			if ansi.StringWidth(line) > size[0] {
				t.Fatalf("%v: línea ancha %q", size, line)
			}
		}
		// Lo escrito y la sesión siguen ahí al agrandar.
		h.typeText("hola")
		h.send(tea.WindowSizeMsg{Width: 80, Height: 20})
		if h.input() != "hola" || !strings.Contains(h.model.screen(), "▸ hola") {
			t.Fatalf("%v: tras agrandar: %q\n%s", size, h.input(), h.model.screen())
		}
	}
}

// Cualquier tamaño, en cualquier estado: tantas líneas como alto y ninguna más ancha que la pantalla.
func TestResizingNeverBreaksTheScreen(t *testing.T) {
	states := map[string]func(h *harness){
		"conversación": func(h *harness) {
			h.typeText("hazlo")
			h.key(tea.KeyEnter, 0)
			h.event(
				engine.TextDelta{Text: strings.Repeat("palabra ", 80)},
				engine.ToolStarted{ID: "a", Name: "bash", Args: map[string]any{"command": strings.Repeat("x", 300)}},
				engine.Queue{Steering: []string{strings.Repeat("en cola ", 30)}},
			)
		},
		"pregunta": func(h *harness) { h.event(guardQuestion) },
		"cambios":  func(h *harness) { h.key(tea.KeyTab, 0) },
		"lista":    func(h *harness) { h.send(commandsMsg{list: someCommands}); h.typeText("/") },
		"recibos": func(h *harness) {
			h.event(engine.ToolStarted{ID: "a", Name: "bash"}, engine.ToolFinished{ID: "a", Name: "bash", Output: strings.Repeat("salida\n", 90), Ran: true})
			h.key(tea.KeyTab, 0)
			h.key(tea.KeyEnter, 0)
		},
	}
	for name, prepare := range states {
		h := changing(t, 120, 34)
		h.key(tea.KeyEscape, 0)
		prepare(h)
		for _, size := range [][2]int{{120, 34}, {109, 20}, {80, 28}, {40, 10}, {39, 30}, {200, 60}, {62, 11}, {110, 12}} {
			h.send(tea.WindowSizeMsg{Width: size[0], Height: size[1]})
			lines := h.screen()
			if len(lines) != size[1] {
				t.Fatalf("%s %v: %d líneas\n%s", name, size, len(lines), strings.Join(lines, "\n"))
			}
			for _, line := range lines {
				if got := ansi.StringWidth(line); got > size[0] {
					t.Fatalf("%s %v: línea de %d: %q", name, size, got, line)
				}
			}
			if view := h.model.View(); view.Cursor != nil && (view.Cursor.Y >= size[1] || view.Cursor.X >= size[0]) {
				t.Fatalf("%s %v: cursor fuera de la pantalla: %+v", name, size, view.Cursor)
			}
		}
	}
}

// Sin color, lo que el color distinguía se distingue por el glifo.
func TestMonochromeKeepsTheMeaning(t *testing.T) {
	h := narrow(t, 124, 34)
	screen := h.model.screen()
	if strings.Contains(screen, "\x1b") {
		t.Fatalf("la pantalla monocroma lleva secuencias de color")
	}
	if !strings.Contains(screen, "contexto   38% ━━━━──────") {
		t.Fatalf("el medidor sin color debe distinguir lo lleno de lo vacío:\n%s", screen)
	}
	colored := New(newFake(), Options{Project: "/p", Lang: "es"}, brand.Painter{Color: true})
	next, _ := colored.Update(tea.WindowSizeMsg{Width: 124, Height: 34})
	next, _ = next.(Model).Update(surveyMsg{surveyed})
	if !strings.Contains(next.(Model).screen(), "━━━━━━━━━━") && !strings.Contains(ansi.Strip(next.(Model).screen()), "contexto   38% ━━━━━━━━━━") {
		t.Fatalf("con color el medidor es una barra continua de dos tonos")
	}
}

// Sin carril, la cuota tiene su propia línea bajo el resumen: cada ventana con lo que falta
// para su reinicio, y lo que no cabe cede por el final.
func TestNarrowShowsQuotaUnderTheStatusLine(t *testing.T) {
	h := narrow(t, 80, 16)
	before := len(strings.Split(h.model.screen(), "\n"))
	h.event(engine.Status{Key: "nein-usage", Text: "Claude 5h 8% (4h 12m) · sem 10% (5d 3h) │ Codex 5h 23% (23h 59m) · sem 40%"})
	lines := h.screen()
	if len(lines) != before {
		t.Fatalf("la pantalla cambia de alto: %d líneas, eran %d", len(lines), before)
	}
	if got := strings.TrimRight(lines[13], " "); got != "  2/4 ▸ T3 partir el aviso  ·  2 cambios  ·  gpt-6-sol medium  ·  ctx 38%" {
		t.Fatalf("resumen: %q", got)
	}
	if got := strings.TrimRight(lines[14], " "); got != "  claude 5h 8% 4h 12m  ·  sem 10% 5d 3h  ·  codex 5h 23% 23h 59m  ·  sem 40%" {
		t.Fatalf("cuota: %q", got)
	}
	h.send(tea.WindowSizeMsg{Width: 50, Height: 16})
	if got := strings.TrimRight(h.screen()[14], " "); got != "  claude 5h 8% 4h 12m  ·  sem 10% 5d 3h" {
		t.Fatalf("cuota en 50 columnas: %q", got)
	}
	// Con una pregunta abierta la línea sigue ahí y la pantalla no crece.
	h.send(tea.WindowSizeMsg{Width: 80, Height: 16})
	h.event(engine.Question{ID: "q", Method: engine.AskSelect, Title: "¿Sigo?", Options: []string{"sí", "no"}})
	asked := h.screen()
	if len(asked) != before || !strings.Contains(asked[len(asked)-2], "claude 5h 8% 4h 12m") {
		t.Fatalf("con pregunta:\n%s", strings.Join(asked, "\n"))
	}
}
