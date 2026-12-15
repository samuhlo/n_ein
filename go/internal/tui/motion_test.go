package tui

import (
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
)

// moving abre una sesión con ese nivel de movimiento y el reloj del test.
func moving(t *testing.T, level Motion) *harness {
	t.Helper()
	h := open(t, 72, 24)
	h.model.motion = level
	return h
}

// /movimiento da la vuelta a los tres niveles, lo dice y lo guarda; con un nombre, va a ese.
func TestMotionCommandCyclesAndSaves(t *testing.T) {
	h := open(t, 72, 24)
	var saved []Motion
	h.model.options.SaveMotion = func(level Motion) { saved = append(saved, level) }
	h.model.motion = MotionFull
	for _, want := range []struct {
		prompt, said string
		level        Motion
	}{
		{"/movimiento", "movimiento calmado", MotionCalm},
		{"/movimiento", "movimiento apagado", MotionOff},
		{"/movimiento", "movimiento completo", MotionFull},
		{"/movimiento apagado", "movimiento apagado", MotionOff},
		{"/movimiento full", "movimiento completo", MotionFull},
	} {
		h.typeText(want.prompt)
		h.key(tea.KeyEnter, 0)
		if h.model.motion != want.level || !strings.Contains(h.model.screen(), want.said) {
			t.Fatalf("%q: nivel %v\n%s", want.prompt, h.model.motion, h.model.screen())
		}
	}
	if len(saved) != 5 || saved[1] != MotionOff || saved[4] != MotionFull {
		t.Fatalf("guardado: %v", saved)
	}
	if len(h.engine.prompts) != 0 {
		t.Fatalf("el comando no es un encargo: %q", h.engine.prompts)
	}
	// Un nivel que no existe no cambia nada y dice cuáles hay.
	h.typeText("/movimiento mucho")
	h.key(tea.KeyEnter, 0)
	if h.model.motion != MotionFull || !strings.Contains(h.model.screen(), "completo, calmado o apagado") {
		t.Fatalf("nivel desconocido: %v\n%s", h.model.motion, h.model.screen())
	}
}

func TestMotionNamesRoundTrip(t *testing.T) {
	for name, level := range map[string]Motion{"full": MotionFull, "calm": MotionCalm, "off": MotionOff} {
		if got, ok := ParseMotion(name); !ok || got != level || level.String() != name {
			t.Errorf("%s: %v %v, y de vuelta %q", name, got, ok, level.String())
		}
	}
	if _, ok := ParseMotion("potato"); ok {
		t.Error("un nombre desconocido no es un nivel")
	}
}

// El reloj late según el nivel: doce veces por segundo con todo el movimiento, dos en calma y
// una, para el contador, con él apagado. La pala solo gira si hay movimiento.
func TestTheClockFollowsTheMotionLevel(t *testing.T) {
	for level, want := range map[Motion]time.Duration{MotionFull: 80 * time.Millisecond, MotionCalm: 480 * time.Millisecond, MotionOff: 960 * time.Millisecond} {
		h := moving(t, level)
		h.model.tick = 80 * time.Millisecond
		if got := h.model.pace(); got != want {
			t.Errorf("%v: late cada %v", level, got)
		}
	}
	working := func(level Motion, after time.Duration) string {
		h := moving(t, level)
		h.typeText("hola")
		h.key(tea.KeyEnter, 0)
		h.now = h.now.Add(after)
		return strings.TrimSpace(h.model.workingLine())
	}
	if a, b := working(MotionCalm, time.Second), working(MotionCalm, 1500*time.Millisecond); a[:1] == b[:1] {
		t.Errorf("en calma la pala gira: %q y %q", a, b)
	}
	if a, b := working(MotionOff, time.Second), working(MotionOff, 4500*time.Millisecond); a[:1] != "_" || b[:1] != "_" || !strings.Contains(b, "4 s") {
		t.Errorf("apagado, la pala se queda en la marca y el tiempo corre: %q y %q", a, b)
	}
}

// Sin nada que animar no late ningún reloj, en ningún nivel.
func TestNoClockWithoutSomethingToShow(t *testing.T) {
	for _, level := range []Motion{MotionFull, MotionCalm, MotionOff} {
		h := moving(t, level)
		h.model.options.Resumed = true
		h.typeText("hola")
		h.key(tea.KeyEnter, 0)
		h.event(engine.Settled{})
		h.now = h.now.Add(time.Minute)
		h.send(tickMsg(h.now))
		if h.model.animated() || h.model.ticking {
			t.Errorf("%v: sigue latiendo en reposo", level)
		}
	}
	_ = brand.IntroSeconds
}

// La línea de trabajo dice qué hace ein con las palabras de Pi y de Claude: thinking, writing y,
// con una herramienta en marcha, su modo de actividad.
func TestTheWorkingLineSaysTheActivity(t *testing.T) {
	h := open(t, 72, 24)
	said := func() string { return strings.Fields(h.model.workingLine())[1] }
	h.typeText("hazlo")
	h.key(tea.KeyEnter, 0)
	if got := said(); got != "thinking…" {
		t.Fatalf("al empezar: %q", got)
	}
	h.event(engine.TextDelta{Text: "Voy."})
	if got := said(); got != "writing…" {
		t.Fatalf("escribiendo: %q", got)
	}
	for _, c := range []struct {
		tool, want string
		args       map[string]any
	}{
		{"bash", "testing…", map[string]any{"command": "go test ./..."}},
		{"read", "exploring…", map[string]any{"path": "a.go"}},
		{"edit", "coding…", map[string]any{"path": "a.go"}},
		{"edit", "documenting…", map[string]any{"path": "docs/guia.md"}},
		{"bash", "committing…", map[string]any{"command": "git commit -m x"}},
	} {
		h.event(engine.ToolStarted{ID: "t", Name: c.tool, Args: c.args})
		if got := said(); got != c.want {
			t.Errorf("%s %v: %q", c.tool, c.args, got)
		}
		h.event(engine.ToolFinished{ID: "t", Name: c.tool, Ran: true})
		if got := said(); got != "thinking…" {
			t.Errorf("tras %s: %q", c.tool, got)
		}
	}
}

// Con todo el movimiento, un brillo de tres celdas recorre la palabra; en calma va entera y quieta.
func TestAShimmerCrossesTheWorkingWord(t *testing.T) {
	working := func(level Motion, after time.Duration) (Model, string) {
		h := moving(t, level)
		h.model.p = brand.Painter{Color: true}
		h.typeText("hazlo")
		h.key(tea.KeyEnter, 0)
		h.now = h.now.Add(after)
		return h.model, tagged(h.model.shimmer("thinking…", after.Seconds()))
	}
	if _, got := working(MotionCalm, 500*time.Millisecond); got != "[texto:thinking…]" {
		t.Fatalf("en calma: %s", got)
	}
	m, first := working(MotionFull, 500*time.Millisecond)
	if first != "[gris:thin][texto:kin][gris:g…]" {
		t.Fatalf("a medio segundo: %s", first)
	}
	if _, later := working(MotionFull, 740*time.Millisecond); later != "[gris:thinki][texto:ng…]" {
		t.Fatalf("un cuarto de segundo después: %s", later)
	}
	// Entre pasada y pasada la palabra descansa apagada, y la línea de trabajo es la que la lleva.
	if _, resting := working(MotionFull, 1100*time.Millisecond); resting != "[gris:thinking…]" {
		t.Fatalf("entre pasadas: %s", resting)
	}
	if !strings.Contains(tagged(m.workingLine()), "[gris:thin][texto:kin][gris:g…]") {
		t.Fatalf("la línea de trabajo no lleva el brillo: %s", tagged(m.workingLine()))
	}
}

// Los tokens que el modelo lleva escritos en el turno salen de la diferencia entre medidas.
func TestTheWorkingLineCountsTheTurnTokens(t *testing.T) {
	h := wide(t, 120, 34, surveyed)
	at := surveyed
	at.stats.Output = 5000
	h.send(surveyMsg{at})
	h.typeText("hazlo")
	h.key(tea.KeyEnter, 0)
	h.now = h.now.Add(12 * time.Second)
	if got := strings.TrimSpace(h.model.workingLine()); got != "o   thinking…  12 s · esc interrumpe" {
		t.Fatalf("sin tokens todavía: %q", got)
	}
	at.stats.Output = 6240
	h.send(surveyMsg{at})
	if got := strings.TrimSpace(h.model.workingLine()); got != "o   thinking…  12 s · ↓ 1,2k · esc interrumpe" {
		t.Fatalf("con tokens: %q", got)
	}
	// El turno siguiente empieza su cuenta.
	h.send(eventMsg{engine.Settled{}})
	h.send(surveyMsg{at})
	h.typeText("otra")
	h.key(tea.KeyEnter, 0)
	if got := h.model.workingLine(); strings.Contains(got, "↓") {
		t.Fatalf("otro turno: %q", got)
	}
}

func TestTokenCountsReadShort(t *testing.T) {
	for count, want := range map[int]string{850: "850", 1240: "1,2k", 12400: "12k", 99950: "100k", 1260000: "1,3M"} {
		if got := spanish.tokens(count); got != want {
			t.Errorf("%d: %q", count, got)
		}
	}
	if got := english.tokens(1240); got != "1.2k" {
		t.Errorf("en inglés: %q", got)
	}
}

// La marca se asienta al abrir, una vez: las palas llegan de izquierda a derecha y a los 2,2 s
// queda como en reposo. En calma está asentada desde el principio.
func TestTheBrandSettlesOnOpening(t *testing.T) {
	settled := strings.Join((brand.Painter{}).Large(brand.IntroSeconds), "\n")
	shown := func(h *harness) string { return strings.Join(h.model.welcome(60, 20)[:brand.LargeHeight], "\n") }
	h := moving(t, MotionFull)
	if got := shown(h); strings.TrimSpace(got) != "" {
		t.Fatalf("al abrir no hay palas todavía:\n%s", got)
	}
	if !h.model.animated() {
		t.Fatal("la apertura necesita el reloj")
	}
	h.now = h.now.Add(900 * time.Millisecond)
	if got := shown(h); got == settled || strings.TrimSpace(got) == "" {
		t.Fatalf("a medio camino ni vacía ni asentada:\n%s", got)
	}
	h.now = h.now.Add(1400 * time.Millisecond)
	h.send(tickMsg(h.now))
	if got := shown(h); got != settled || h.model.animated() {
		t.Fatalf("a los 2,3 s, asentada y sin reloj (%v):\n%s", h.model.animated(), got)
	}
	// Las teclas están desde el principio: lo que se anima es la marca.
	if !strings.Contains(moving(t, MotionFull).model.screen(), "comandos, skills") {
		t.Fatal("las teclas no esperan a la marca")
	}
	if got := shown(moving(t, MotionCalm)); got != settled {
		t.Fatalf("en calma, asentada desde el principio:\n%s", got)
	}
}
