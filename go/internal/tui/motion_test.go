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
