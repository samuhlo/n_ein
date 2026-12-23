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

// step adelanta el reloj y hace latir la interfaz una vez.
func (h *harness) step(by time.Duration) {
	h.now = h.now.Add(by)
	h.send(tickMsg(h.now))
}

// Un recibo que termina se asienta en tres pasos: su marca gira de `▸` a `✓` y después se apaga
// como los demás. En calma el visto llega de golpe.
func TestAFinishedReceiptSettles(t *testing.T) {
	receipt := func(h *harness) string { return strings.SplitN(closing(h), " ", 2)[0] }
	h := moving(t, MotionFull)
	h.typeText("mira")
	h.key(tea.KeyEnter, 0)
	h.event(toolEvents("a", "read", map[string]any{"path": "a.go"}, nil, "x")...)
	var seen []string
	for range 4 {
		seen = append(seen, receipt(h))
		if len(seen) < 4 && !h.model.animated() {
			t.Fatalf("mientras se asienta hace falta el reloj: %v", seen)
		}
		h.step(80 * time.Millisecond)
	}
	if strings.Join(seen, " ") != "▸ ▪ ✓ ✓" {
		t.Fatalf("pasos: %v", seen)
	}
	if got := closing(h); got != "✓ lee       a.go  · 1 línea" {
		t.Fatalf("asentado: %q", got)
	}
	// Mientras gira va con el tono de lo vivo; asentado, con el de los demás recibos.
	painted := colored(t)
	painted.motion, painted.now = MotionFull, func() time.Time { return h.now }
	done := entry{kind: toolEntry, tool: "read", args: map[string]any{"path": "a.go"}, done: true, ran: true, output: "x"}
	for after, want := range map[time.Duration]string{
		0:                      "[clave:▸] [gris:lee      ] [texto:a.go]",
		100 * time.Millisecond: "[texto:▪] [gris:lee      ] [texto:a.go]",
		200 * time.Millisecond: "[texto:✓] [gris:lee      ] [texto:a.go]",
		300 * time.Millisecond: "[verde:✓] [gris:lee      ] [gris:a.go]",
	} {
		done.ended = h.now.Add(-after)
		if got := tagged(painted.receiptLine(done, 60)); !strings.HasPrefix(got, want) {
			t.Errorf("a los %v: %s", after, got)
		}
	}
	calm := moving(t, MotionCalm)
	calm.typeText("mira")
	calm.key(tea.KeyEnter, 0)
	calm.event(toolEvents("a", "read", map[string]any{"path": "a.go"}, nil, "x")...)
	if got := receipt(calm); got != "✓" {
		t.Fatalf("en calma: %q", got)
	}
}

// Al reanudar no se asienta nada: cien recibos girando a la vez no dicen nada y cuestan mucho.
func TestResumedReceiptsDoNotSettle(t *testing.T) {
	h := moving(t, MotionFull)
	h.send(historyMsg{events: append([]engine.Event{engine.UserMessage{Text: "mira"}}, toolEvents("a", "read", map[string]any{"path": "a.go"}, nil, "x")...)})
	if got := closing(h); !strings.HasPrefix(got, "✓ lee") {
		t.Fatalf("reanudado: %q", got)
	}
}

// El texto llega del proveedor a ráfagas; con todo el movimiento se enseña a ritmo, con una marca
// donde se escribe. Al terminar el mensaje está entero, y lo que se lee más arriba no se mueve.
func TestStreamedTextIsRevealedInRhythm(t *testing.T) {
	burst := strings.Repeat("palabra ", 40)
	h := moving(t, MotionFull)
	h.typeText("cuenta")
	h.key(tea.KeyEnter, 0)
	h.event(engine.TextDelta{Text: burst})
	shown := func() int { return strings.Count(h.conversation(), "palabra") }
	if got := shown(); got != 0 {
		t.Fatalf("la ráfaga no sale de golpe: %d palabras", got)
	}
	var steps []int
	for range 12 {
		h.step(80 * time.Millisecond)
		steps = append(steps, shown())
		if got := closing(h); shown() < 40 && !strings.HasSuffix(got, "▍") {
			t.Fatalf("falta la marca donde se escribe: %q", got)
		}
	}
	for index := 1; index < len(steps); index++ {
		if steps[index] < steps[index-1] {
			t.Fatalf("lo enseñado no retrocede: %v", steps)
		}
	}
	if steps[0] == 0 || steps[0] >= 40 || steps[len(steps)-1] != 40 {
		t.Fatalf("debía llegar entero en menos de un segundo, poco a poco: %v", steps)
	}
	// El mensaje terminado se ve entero aunque quedara algo por enseñar, y sin marca.
	h.event(engine.TextDelta{Text: "Y el final."}, engine.MessageDone{Stop: "stop", Blocks: []engine.Block{{Text: burst + "Y el final."}}})
	if got := h.conversation(); !strings.HasSuffix(got, "final.") || strings.Contains(got, "▍") {
		t.Fatalf("terminado:\n%s", got)
	}
	calm := moving(t, MotionCalm)
	calm.typeText("cuenta")
	calm.key(tea.KeyEnter, 0)
	calm.event(engine.TextDelta{Text: burst})
	if got := calm.conversation(); strings.Count(got, "palabra") != 40 || strings.Contains(got, "▍") {
		t.Fatalf("en calma llega como viene:\n%s", got)
	}
}

func TestReadingAboveDoesNotMoveWhileTextIsRevealed(t *testing.T) {
	h := moving(t, MotionFull)
	tall(h)
	h.typeText("cuenta")
	h.key(tea.KeyEnter, 0)
	h.key(tea.KeyPgUp, 0)
	before := h.screen()[2:8]
	h.event(engine.TextDelta{Text: strings.Repeat("palabra ", 200)})
	for range 6 {
		h.step(80 * time.Millisecond)
	}
	if got := h.screen()[2:8]; strings.Join(got, "\n") != strings.Join(before, "\n") {
		t.Fatalf("la lectura se movió:\n%s\n\nantes:\n%s", strings.Join(got, "\n"), strings.Join(before, "\n"))
	}
}

// En el carril, el medidor de contexto avanza hasta su valor nuevo y la tarea que se cierra gira
// a su visto. En calma, los dos cambian de golpe.
func TestTheRailEasesIntoItsNewState(t *testing.T) {
	h := wide(t, 120, 34, surveyed)
	// Reanudada, para que la marca de la sesión vacía no tenga el reloj ocupado.
	h.model.motion, h.model.options.Resumed = MotionFull, true
	meter := func() string {
		for _, line := range h.screen() {
			if at := strings.Index(line, "contexto"); at >= 0 {
				return strings.TrimSpace(line[at:])
			}
		}
		return ""
	}
	task := func() string {
		for _, line := range h.screen() {
			if at := strings.Index(line, "T3 partir el aviso"); at >= 0 {
				return strings.TrimSpace(strings.SplitN(line, "│", 2)[1])
			}
		}
		return ""
	}
	next := surveyed
	next.stats.ContextPercent = 78
	next.tasks = append([]workdoc.Task{}, surveyed.tasks...)
	next.tasks[2].State = workdoc.Done
	h.send(surveyMsg{next})
	if got := meter(); got != "contexto   38% ━━━━──────" {
		t.Fatalf("el medidor parte de donde estaba: %q", got)
	}
	if got := task(); got != "▸ T3 partir el aviso" {
		t.Fatalf("la tarea parte de su marca: %q", got)
	}
	h.step(100 * time.Millisecond)
	middle := meter()
	if middle == "contexto   38% ━━━━──────" || middle == "contexto   78% ━━━━━━━━──" {
		t.Fatalf("a medio camino: %q", middle)
	}
	if got := task(); got != "▪ T3 partir el aviso" {
		t.Fatalf("la tarea, a medio giro: %q", got)
	}
	h.step(400 * time.Millisecond)
	if got := meter(); got != "contexto   78% ━━━━━━━━──" || h.model.animated() {
		t.Fatalf("asentado y sin reloj (%v): %q", h.model.animated(), got)
	}
	if got := task(); got != "✓ T3 partir el aviso" {
		t.Fatalf("la tarea, cerrada: %q", got)
	}
	calm := wide(t, 120, 34, surveyed)
	calm.send(surveyMsg{next})
	if !strings.Contains(strings.Join(calm.screen(), "\n"), "contexto   78% ━━━━━━━━──") {
		t.Fatal("en calma el medidor salta a su valor")
	}
}

// Una pregunta que se abre hace girar el número de su título y lo asienta; un aviso pasajero se
// apaga antes de irse.
func TestAQuestionHeadingSettlesAndAToastFades(t *testing.T) {
	h := moving(t, MotionFull)
	h.event(engine.Question{ID: "q", Method: engine.AskSelect, Title: "¿Cuál?", Options: []string{"uno", "dos"}})
	heading := func() string {
		for _, line := range h.screen() {
			if strings.HasPrefix(strings.TrimSpace(line), "//") {
				return strings.TrimSpace(line)
			}
		}
		return ""
	}
	first := heading()
	if first == "// 001  DECISIÓN" || !strings.HasSuffix(first, "  DECISIÓN") || len(first) != len("// 001  DECISIÓN") {
		t.Fatalf("al abrirse el número gira: %q", first)
	}
	h.step(400 * time.Millisecond)
	if got := heading(); got != "// 001  DECISIÓN" {
		t.Fatalf("asentado: %q", got)
	}
	toast := moving(t, MotionFull)
	toast.model.p = brand.Painter{Color: true}
	toast.model.options.Resumed = true
	toast.model.say("info", "movimiento completo")
	tone := func() string { return tagged(toast.model.toastLine()) }
	if got := tone(); got != "[gris:· movimiento completo]" {
		t.Fatalf("recién dicho: %s", got)
	}
	toast.step(toastFor - 300*time.Millisecond)
	if got := tone(); got != "[tenue:· movimiento completo]" {
		t.Fatalf("apagándose: %s", got)
	}
	toast.step(200 * time.Millisecond)
	if got := tone(); got != "[regla:· movimiento completo]" {
		t.Fatalf("casi ido: %s", got)
	}
	toast.step(200 * time.Millisecond)
	if got := tone(); got != "" || toast.model.animated() {
		t.Fatalf("ido y sin reloj (%v): %q", toast.model.animated(), got)
	}
}

// Una respuesta que empieza por un bloque de código sin lenguaje no pinta ninguna línea todavía:
// la marca de escritura no tiene dónde ir y la sesión sigue.
func TestAnAnswerOpeningWithABareFenceDoesNotCrash(t *testing.T) {
	h := open(t, 80, 24)
	h.model.motion = MotionFull
	h.typeText("hola")
	h.key(tea.KeyEnter, 0)
	h.event(engine.TextDelta{Text: "```"})
	h.now = h.now.Add(80 * time.Millisecond)
	h.send(tickMsg(h.now))
	if screen := h.model.screen(); strings.Contains(screen, "▍") {
		t.Fatalf("marca sin texto:\n%s", screen)
	}
}
