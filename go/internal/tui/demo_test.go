package tui

import (
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
)

// La demo es una sesión entera sin inferencia: un encargo recorre razonamiento, herramientas,
// una pregunta y una respuesta con código y tabla, y se asienta. Aquí corre sin esperas.
func TestTheDemoPlaysAWholeTurn(t *testing.T) {
	demo := newDemo(func(time.Duration) {})
	h := &harness{t: t, now: time.Date(2026, 12, 15, 9, 0, 0, 0, time.UTC)}
	h.model = New(demo, Options{Project: "/home/samu/proyecto", Lang: "es", Resumed: true}, brand.Painter{})
	h.model.now = func() time.Time { return h.now }
	h.model.inspect = func() survey { return survey{} }
	for _, message := range []tea.Msg{tea.WindowSizeMsg{Width: 100, Height: 40}, historyMsg{}} {
		next, _ := h.model.Update(message)
		h.model = next.(Model)
	}
	if disposition, err := demo.Prompt("parte el aviso"); err != nil || disposition != engine.Started {
		t.Fatalf("encargo: %v %v", disposition, err)
	}
	h.model.entries = append(h.model.entries, entry{kind: userEntry, text: "parte el aviso"})
	h.model.echo, h.model.phase, h.model.since = 1, thinking, h.now
	asked := false
	deadline := time.After(5 * time.Second)
	for settled := false; !settled; {
		select {
		case event := <-demo.Events():
			if question, ok := event.(engine.Question); ok {
				asked = true
				if err := demo.Answer(question.ID, engine.Value(question.Options[0])); err != nil {
					t.Fatal(err)
				}
				continue
			}
			_, settled = event.(engine.Settled)
			next, _ := h.model.Update(eventMsg{event})
			h.model = next.(Model)
		case <-deadline:
			t.Fatalf("la demo no se asienta:\n%s", h.model.screen())
		}
	}
	screen := h.model.screen()
	for _, want := range []string{"herramientas   ", "┌─ go", "│", "✓ 0 s · 5 herramientas"} {
		if !strings.Contains(screen, want) {
			t.Errorf("falta %q en:\n%s", want, screen)
		}
	}
	if !asked {
		t.Error("la demo no preguntó nada")
	}
	if err := demo.Close(); err != nil {
		t.Fatal(err)
	}
	for range demo.Events() {
	}
}

// Interrumpir corta el guion donde vaya y la demo queda lista para otro encargo.
func TestTheDemoStopsWhenAborted(t *testing.T) {
	gate := make(chan struct{})
	demo := newDemo(func(time.Duration) { <-gate })
	if _, err := demo.Prompt("hola"); err != nil {
		t.Fatal(err)
	}
	go func() {
		if err := demo.Abort(); err != nil {
			t.Error(err)
		}
	}()
	deadline := time.After(5 * time.Second)
	for {
		select {
		case event := <-demo.Events():
			if settled, ok := event.(engine.Settled); ok {
				if !settled.Aborted {
					t.Fatal("debía asentarse como interrumpido")
				}
				close(gate)
				return
			}
		case gate <- struct{}{}:
		case <-deadline:
			t.Fatal("no se interrumpe")
		}
	}
}
