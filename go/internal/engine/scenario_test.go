package engine

// =============================================================================
// [CHECK] GUION COMÚN
// El mismo guion se ejecuta contra Pi real y contra la transcripción grabada:
// un turno con herramienta, la confirmación de la guarda rechazada y aceptada,
// una interrupción con un comando en marcha, otra con la pregunta abierta y un
// turno más para probar que la sesión sigue.
// =============================================================================

import (
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"
)

const turnLimit = 30 * time.Second

// turn envía un encargo y recoge lo que el motor cuenta hasta que Pi se asienta.
func turn(t *testing.T, e Engine, prompt string, react func(Event)) []Event {
	t.Helper()
	disposition, err := e.Prompt(prompt)
	if err != nil {
		t.Fatalf("encargo %q rechazado: %v", prompt, err)
	}
	if disposition != Started {
		t.Fatalf("encargo %q: %q en vez de iniciar un turno", prompt, disposition)
	}
	var seen []Event
	limit := time.After(turnLimit)
	for {
		select {
		case event, open := <-e.Events():
			if !open {
				t.Fatalf("el motor se cerró en mitad de %q: %v", prompt, summary(seen))
			}
			seen = append(seen, event)
			if react != nil {
				react(event)
			}
			if _, settled := event.(Settled); settled {
				return seen
			}
		case <-limit:
			t.Fatalf("%q no se asentó en %s: %v", prompt, turnLimit, summary(seen))
		}
	}
}

// summary reduce los eventos a líneas comparables. Une los trozos de un mismo bloque y deja fuera
// avisos y estados, que dependen del enrutador y de la rama.
func summary(events []Event) []string {
	var lines []string
	block := ""
	for _, event := range events {
		switch e := event.(type) {
		case TextDelta:
			lines, block = appendDelta(lines, block, fmt.Sprintf("texto %d", e.Block), e.Text)
			continue
		case ThinkingDelta:
			lines, block = appendDelta(lines, block, fmt.Sprintf("razona %d", e.Block), e.Text)
			continue
		case MessageDone:
			var parts []string
			for _, b := range e.Blocks {
				parts = append(parts, b.Text)
			}
			line := "mensaje " + e.Stop + ": " + strings.Join(parts, " | ")
			if e.Error != "" {
				line += " (" + e.Error + ")"
			}
			lines = append(lines, line)
		case ToolStarted:
			lines = append(lines, fmt.Sprintf("empieza %s %s: %v", e.ID, e.Name, e.Args["command"]))
		case ToolFinished:
			outcome := "bien"
			if e.Failed {
				outcome = "mal"
			}
			if !e.Ran {
				outcome += ", sin ejecutar"
			}
			lines = append(lines, fmt.Sprintf("acaba %s %s: %s", e.ID, e.Name, outcome))
		case Question:
			lines = append(lines, fmt.Sprintf("pregunta %s: %s", e.Method, e.Title))
		case Retrying:
			lines = append(lines, fmt.Sprintf("reintento %d de %d en %s: %s", e.Attempt, e.Max, e.Delay, e.Error))
		case Retried:
			lines = append(lines, map[bool]string{true: "reintento conseguido", false: "reintento agotado: " + e.Error}[e.Success])
		case Compacting:
			lines = append(lines, "compacta: "+e.Reason)
		case Compacted:
			lines = append(lines, fmt.Sprintf("compactado: %d → %d %s", e.Before, e.After, e.Error))
		case Settled:
			lines = append(lines, map[bool]string{false: "asentado", true: "asentado tras interrumpir"}[e.Aborted])
		case Exited:
			lines = append(lines, fmt.Sprintf("salida: %v", e.Err))
		}
		block = ""
	}
	return lines
}

func appendDelta(lines []string, block, key, text string) ([]string, string) {
	if block == key {
		lines[len(lines)-1] += text
		return lines, block
	}
	return append(lines, key+": "+text), key
}

func expect(t *testing.T, step string, got []Event, want ...string) {
	t.Helper()
	if lines := summary(got); !slices.Equal(lines, want) {
		t.Fatalf("%s:\n  visto:    %s\n  esperado: %s", step, strings.Join(lines, "\n            "), strings.Join(want, "\n            "))
	}
}

// answer contesta la primera pregunta que llegue con lo indicado.
func answer(t *testing.T, e Engine, with Answer) func(Event) {
	return func(event Event) {
		if question, ok := event.(Question); ok {
			if err := e.Answer(question.ID, with); err != nil {
				t.Errorf("respuesta a %s: %v", question.ID, err)
			}
		}
	}
}

func announced(id, command string) []string {
	return []string{
		"razona 0: Toca ejecutar un comando.",
		"texto 1: Voy a ejecutarlo.",
		"mensaje toolUse: Toca ejecutar un comando. | Voy a ejecutarlo.",
		fmt.Sprintf("empieza %s bash: %s", id, command),
	}
}

var closing = []string{
	"texto 0: TUI_DONE tras la herramienta.",
	"mensaje stop: TUI_DONE tras la herramienta.",
	"asentado",
}

// session recorre el guion entero. between recibe cada paso con lo que contó el motor, para que la
// prueba con Pi real compruebe también el disco.
func session(t *testing.T, e Engine, between func(step string, events []Event)) {
	t.Helper()
	step := func(name string, events []Event, want ...string) {
		t.Helper()
		expect(t, name, events, want...)
		between(name, events)
	}
	step("herramienta", turn(t, e, "bash: echo hola", nil),
		slices.Concat(announced("tui-1", "echo hola"), []string{"acaba tui-1 bash: bien"}, closing)...)

	step("rechazo", turn(t, e, "bash: rm -rf victima", answer(t, e, Confirm(false))),
		slices.Concat(announced("tui-2", "rm -rf victima"),
			[]string{"pregunta confirm: Comando destructivo", "acaba tui-2 bash: mal, sin ejecutar"}, closing)...)

	step("permiso", turn(t, e, "bash: rm -rf permitida", answer(t, e, Confirm(true))),
		slices.Concat(announced("tui-3", "rm -rf permitida"),
			[]string{"pregunta confirm: Comando destructivo", "acaba tui-3 bash: bien"}, closing)...)

	started := time.Now()
	step("interrupción", turn(t, e, "bash: sleep 30", func(event Event) {
		if _, running := event.(ToolStarted); running {
			if err := e.Abort(); err != nil {
				t.Errorf("interrumpir: %v", err)
			}
		}
	}), slices.Concat(announced("tui-4", "sleep 30"), []string{
		"acaba tui-4 bash: mal",
		"mensaje aborted:  (This operation was aborted)",
		"asentado tras interrumpir",
	})...)
	if took := time.Since(started); took > 10*time.Second {
		t.Fatalf("interrumpir un sleep 30 tardó %s", took)
	}

	// La pregunta queda abierta: interrumpir la da por rechazada antes de pedir el corte a Pi.
	pending := turn(t, e, "bash: rm -rf victima", func(event Event) {
		if _, asked := event.(Question); asked {
			if err := e.Abort(); err != nil {
				t.Errorf("interrumpir con pregunta abierta: %v", err)
			}
		}
	})
	lines := summary(pending)
	if !slices.Contains(lines, "acaba tui-5 bash: mal, sin ejecutar") || lines[len(lines)-1] != "asentado tras interrumpir" {
		t.Fatalf("interrupción con pregunta abierta: %s", strings.Join(lines, "\n  "))
	}
	between("pregunta abierta", pending)

	step("continuación", turn(t, e, "di algo", nil),
		"texto 0: TUI_DONE sin herramienta.", "mensaje stop: TUI_DONE sin herramienta.", "asentado")

	// El proveedor falla una vez con un error transitorio: Pi lo reintenta solo.
	step("reintento", turn(t, e, "falla una vez", nil),
		"mensaje error:  (529 overloaded)",
		"reintento 1 de 3 en 20ms: 529 overloaded",
		"texto 0: TUI_DONE sin herramienta.",
		"mensaje stop: TUI_DONE sin herramienta.",
		"reintento conseguido",
		"asentado")
}

// drain espera el cierre del canal y devuelve lo último que contó el motor.
func drain(t *testing.T, e Engine) []Event {
	t.Helper()
	var rest []Event
	limit := time.After(turnLimit)
	for {
		select {
		case event, open := <-e.Events():
			if !open {
				return rest
			}
			rest = append(rest, event)
		case <-limit:
			t.Fatalf("el canal de eventos no se cerró: %v", summary(rest))
		}
	}
}
