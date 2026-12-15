package tui

// =============================================================================
// [UI] MEDIDA DEL PINTADO
// Lo que cuesta componer la pantalla con sesiones largas: un fotograma del
// reloj, un trozo de texto que llega y una tecla. Es la red antes de animar
// nada: `go test ./internal/tui -run '^$' -bench .`
// =============================================================================

import (
	"fmt"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
)

// longSession abre una sesión ancha, con color y el carril informado, que ya lleva esos turnos:
// un encargo, seis recibos con salida y una respuesta con título, lista, código y tabla.
func longSession(turns int) Model {
	m := New(newFake(), Options{Project: "/p", Lang: "es"}, brand.Painter{Color: true})
	m.inspect = func() survey { return surveyed }
	for _, message := range []tea.Msg{tea.WindowSizeMsg{Width: 160, Height: 50}, surveyMsg{surveyed}} {
		next, _ := m.Update(message)
		m = next.(Model)
	}
	paragraph := strings.Repeat("El aviso se compone en `renderHome` como una sola fila centrada y **luego** se parte. ", 6)
	for turn := range turns {
		m.entries = append(m.entries, entry{kind: userEntry, text: fmt.Sprint("haz la tarea ", turn)})
		for tool := range 6 {
			m.entries = append(m.entries, entry{
				kind: toolEntry, id: fmt.Sprint(turn, "-", tool), tool: "bash", args: map[string]any{"command": "go test ./..."},
				done: true, ran: true, output: strings.Repeat("ok pkg 0.1s\n", 30),
			})
		}
		m.entries = append(m.entries, entry{kind: textEntry, message: turn, text: "## // 001 Resultado\n\n" + paragraph +
			"\n\n- uno\n- dos\n\n```go\nfunc x() int { return 1 }\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n"})
	}
	m.message = turns
	// Lo anterior son turnos cerrados; el que está en marcha empieza aquí.
	m.phase, m.since, m.turnAt = thinking, m.now(), len(m.entries)
	m.screen()
	return m
}

func BenchmarkTickFrame(b *testing.B) {
	for _, turns := range []int{10, 100, 500} {
		m := longSession(turns)
		b.Run(fmt.Sprintf("turnos=%d/lineas=%d", turns, len(m.body(m.total()).lines)), func(b *testing.B) {
			b.ReportAllocs()
			for b.Loop() {
				next, _ := m.Update(tickMsg(time.Now()))
				_ = next.(Model).View()
			}
		})
	}
}

// Cada trozo que llega alarga la respuesta en curso de una sesión de cien turnos.
func BenchmarkStreamDelta(b *testing.B) {
	// Párrafos de tres líneas: una respuesta real tiene huecos, y tras cada uno no cambia nada.
	line := strings.Repeat("palabra `code` **negrita** y más texto que llega.\n", 3) + "\n"
	for _, size := range []int{2000, 20000} {
		m := longSession(100)
		answer := strings.Repeat(line, size/len(line))
		m.piece(textEntry, 0).text = answer
		b.Run(fmt.Sprintf("respuesta=%dB", size), func(b *testing.B) {
			b.ReportAllocs()
			for b.Loop() {
				next, _ := m.update(eventMsg{engine.TextDelta{Text: "x"}})
				_ = next.View()
				// La respuesta vuelve a su tamaño: se mide un trozo, no una respuesta que crece.
				m.entries[len(m.entries)-1].text = answer
			}
		})
	}
}

func BenchmarkStreamDeltaWhileReadingAbove(b *testing.B) {
	m := longSession(100)
	m.scroll = 40
	m.piece(textEntry, 0).text = strings.Repeat("palabra y más texto que llega.\n\n", 100)
	b.ReportAllocs()
	for b.Loop() {
		next, _ := m.update(eventMsg{engine.TextDelta{Text: "x"}})
		_ = next.View()
	}
}

func BenchmarkKeystroke(b *testing.B) {
	m := longSession(100)
	m.phase = idle
	b.ReportAllocs()
	for b.Loop() {
		next, _ := m.Update(tea.KeyPressMsg{Code: 'a', Text: "a"})
		_ = next.(Model).View()
	}
}
