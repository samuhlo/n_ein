package tui

import (
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
	"n_ein/internal/workdoc"
)

// cell es una celda de la pantalla: su letra y con qué estilo se pinta.
type cell struct {
	glyph rune
	style string
}

// cellsOf parte un fotograma en celdas. Sigue el color de letra, el de fondo y la negrita, que
// es todo lo que la interfaz usa; cualquier otra secuencia cuenta como un estilo distinto.
func cellsOf(frame string) [][]cell {
	var grid [][]cell
	for _, line := range strings.Split(frame, "\n") {
		var row []cell
		fg, bg, bold := "", "", ""
		runes := []rune(line)
		for at := 0; at < len(runes); at++ {
			if runes[at] != '\x1b' {
				row = append(row, cell{runes[at], fg + "|" + bg + "|" + bold})
				continue
			}
			end := at
			for end < len(runes) && runes[end] != 'm' {
				end++
			}
			switch code := string(runes[at+2 : min(end, len(runes))]); {
			case code == "" || code == "0":
				fg, bg, bold = "", "", ""
			case code == "39":
				fg = ""
			case code == "49":
				bg = ""
			case code == "1":
				bold = "1"
			case code == "22":
				bold = ""
			case strings.HasPrefix(code, "38;"):
				fg = code
			case strings.HasPrefix(code, "48;"):
				bg = code
			default:
				fg += ";" + code
			}
			at = end
		}
		grid = append(grid, row)
	}
	return grid
}

// changed cuenta las celdas que difieren entre dos fotogramas: es lo que viaja por SSH.
func changed(before, after string) int {
	a, b := cellsOf(before), cellsOf(after)
	count := 0
	for row := 0; row < max(len(a), len(b)); row++ {
		var x, y []cell
		if row < len(a) {
			x = a[row]
		}
		if row < len(b) {
			y = b[row]
		}
		for col := 0; col < max(len(x), len(y)); col++ {
			blank := cell{' ', "||"}
			left, right := blank, blank
			if col < len(x) {
				left = x[col]
			}
			if col < len(y) {
				right = y[col]
			}
			// Un espacio sin fondo es el mismo se pinte con el color que se pinte.
			if left.glyph == ' ' && right.glyph == ' ' && strings.Split(left.style, "|")[1] == strings.Split(right.style, "|")[1] {
				continue
			}
			if left != right {
				count++
			}
		}
	}
	return count
}

// worst hace latir la interfaz ese número de fotogramas y devuelve el que más celdas cambió.
func worst(h *harness, frames int, every time.Duration) int {
	most := 0
	before := h.model.screen()
	for range frames {
		h.step(every)
		after := h.model.screen()
		most = max(most, changed(before, after))
		before = after
	}
	return most
}

// vivid abre una sesión ancha, con color y todo el movimiento, ya pasada la apertura.
func vivid(t *testing.T) *harness {
	t.Helper()
	h := wide(t, 120, 34, surveyed)
	h.model.p = brand.Painter{Color: true}
	h.model.editor = newEditor(h.model.p)
	h.model.motion = MotionFull
	h.now = h.now.Add(3 * time.Second)
	return h
}

// El presupuesto del contrato: un fotograma del reloj cambia cuarenta celdas como mucho. Lo que
// se mide aquí es movimiento, no contenido: entre fotograma y fotograma no llega nada del motor.
func TestMotionStaysWithinTheCellBudget(t *testing.T) {
	const budget = 40
	states := map[string]func(h *harness) int{
		"pensando": func(h *harness) int {
			h.typeText("hazlo")
			h.key(tea.KeyEnter, 0)
			return worst(h, 40, stepFor)
		},
		"herramienta en marcha": func(h *harness) int {
			h.typeText("hazlo")
			h.key(tea.KeyEnter, 0)
			h.event(engine.ToolStarted{ID: "a", Name: "bash", Args: map[string]any{"command": "go test ./..."}})
			return worst(h, 40, stepFor)
		},
		"recibo que se asienta": func(h *harness) int {
			h.typeText("hazlo")
			h.key(tea.KeyEnter, 0)
			h.event(toolEvents("a", "read", map[string]any{"path": "go/cmd/n-ein/ui.go"}, nil, "x")...)
			return worst(h, 6, stepFor)
		},
		"carril que avanza": func(h *harness) int {
			next := surveyed
			next.stats.ContextPercent = 91
			next.tasks = append([]workdoc.Task{}, surveyed.tasks...)
			next.tasks[2].State = workdoc.Done
			h.send(surveyMsg{next})
			return worst(h, 8, stepFor)
		},
		"pregunta que se abre": func(h *harness) int {
			h.event(engine.Question{ID: "q", Method: engine.AskSelect, Title: "¿Cuál?", Options: []string{"uno", "dos"}})
			return worst(h, 6, stepFor)
		},
		"aviso que se va": func(h *harness) int {
			h.model.say("info", "movimiento completo")
			h.step(toastFor - fadeFor - stepFor)
			return worst(h, 8, stepFor)
		},
	}
	for name, play := range states {
		h := vivid(t)
		h.model.options.Resumed = true
		most := play(h)
		t.Logf("%s: %d celdas", name, most)
		if most > budget || most == 0 {
			t.Errorf("%s: %d celdas en el peor fotograma (presupuesto %d; cero es que no se movió nada)", name, most, budget)
		}
	}
}

// La apertura de la marca es la excepción medida: cinco palas girando a la vez, una vez por
// sesión y durante 2,2 s. Después no cambia nada.
func TestTheOpeningIsTheMeasuredException(t *testing.T) {
	h := wide(t, 120, 34, surveyed)
	h.model.p = brand.Painter{Color: true}
	h.model.motion = MotionFull
	most := worst(h, int(brand.IntroSeconds*1000)/80+2, stepFor)
	t.Logf("apertura: %d celdas", most)
	if most > 100 || most < 20 {
		t.Fatalf("apertura: %d celdas en el peor fotograma", most)
	}
	if still := worst(h, 5, stepFor); still != 0 || h.model.animated() {
		t.Fatalf("asentada no se mueve nada: %d celdas, reloj %v", still, h.model.animated())
	}
}

// Con el movimiento apagado el reloj late una vez por segundo y solo cambia el contador.
func TestMotionOffOnlyMovesTheSecondsCounter(t *testing.T) {
	h := vivid(t)
	h.model.motion, h.model.options.Resumed = MotionOff, true
	h.typeText("hazlo")
	h.key(tea.KeyEnter, 0)
	h.event(engine.ToolStarted{ID: "a", Name: "bash", Args: map[string]any{"command": "go test ./..."}})
	if most := worst(h, 8, 960*time.Millisecond); most > 2 || most == 0 {
		t.Fatalf("%d celdas en el peor fotograma: solo debía cambiar el contador", most)
	}
}
