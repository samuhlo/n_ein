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
		case UserMessage:
			lines = append(lines, "usuario: "+e.Text)
		case Route:
			lines = append(lines, fmt.Sprintf("ruta: %s %s (%s)", e.Model, e.Thinking, e.Class))
		case Queue:
			lines = append(lines, fmt.Sprintf("cola: %q %q", e.Steering, e.FollowUp))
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
		"usuario: bash: " + command,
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
	// El primer encargo fija la clase de trabajo y, con ella, el modelo que responde.
	first := announced("tui-1", "echo hola")
	step("herramienta", turn(t, e, "bash: echo hola", nil),
		slices.Concat(first[:1], []string{"ruta: tui-test/model off (ordinario)"}, first[1:], []string{"acaba tui-1 bash: bien"}, closing)...)

	stats, err := e.Stats()
	if err != nil || stats.Model != "nein/auto" || stats.Thinking != "medium" || stats.ContextWindow != 272000 {
		t.Fatalf("medidas de la sesión: %+v, %v", stats, err)
	}

	step("rechazo", turn(t, e, "bash: rm -rf victima", answer(t, e, Value("No ejecutar"))),
		slices.Concat(announced("tui-2", "rm -rf victima"),
			[]string{"pregunta select: Comando destructivo\nrm recursivo fuera del temporal.\nrm -rf victima", "acaba tui-2 bash: mal, sin ejecutar"}, closing)...)

	step("permiso", turn(t, e, "bash: rm -rf permitida", answer(t, e, Value("Ejecutar una vez"))),
		slices.Concat(announced("tui-3", "rm -rf permitida"),
			[]string{"pregunta select: Comando destructivo\nrm recursivo fuera del temporal.\nrm -rf permitida", "acaba tui-3 bash: bien"}, closing)...)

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
		"usuario: di algo", "texto 0: TUI_DONE sin herramienta.", "mensaje stop: TUI_DONE sin herramienta.", "asentado")

	// El proveedor falla una vez con un error transitorio: Pi lo reintenta solo.
	step("reintento", turn(t, e, "falla una vez", nil),
		"usuario: falla una vez",
		"mensaje error:  (529 overloaded)",
		"reintento 1 de 3 en 20ms: 529 overloaded",
		"texto 0: TUI_DONE sin herramienta.",
		"mensaje stop: TUI_DONE sin herramienta.",
		"reintento conseguido",
		"asentado")

	// Lo que se escribe con el turno en marcha espera en la cola y entra cuando acaba la herramienta.
	step("cola", turn(t, e, "bash: sleep 1", func(event Event) {
		if _, running := event.(ToolStarted); running {
			if disposition, err := e.Steer("y ahora di algo"); err != nil || disposition != Queued {
				t.Errorf("encolar: %q, %v", disposition, err)
			}
		}
	}), slices.Concat(announced("tui-6", "sleep 1"), []string{
		`cola: ["y ahora di algo"] []`,
		"acaba tui-6 bash: bien",
		"cola: [] []",
		"usuario: y ahora di algo",
		"texto 0: TUI_DONE sin herramienta.",
		"mensaje stop: TUI_DONE sin herramienta.",
		"asentado",
	})...)

	// Con algo en la cola, interrumpir lo devuelve en vez de dejar que Pi lo entregue después.
	var returned []string
	step("cola vaciada", turn(t, e, "bash: sleep 30", func(event Event) {
		if _, running := event.(ToolStarted); running {
			if _, err := e.Steer("esto no debe llegar"); err != nil {
				t.Errorf("encolar: %v", err)
			}
			var err error
			if returned, err = e.Unqueue(); err != nil {
				t.Errorf("vaciar la cola: %v", err)
			}
			if err := e.Abort(); err != nil {
				t.Errorf("interrumpir: %v", err)
			}
		}
	}), slices.Concat(announced("tui-7", "sleep 30"), []string{
		`cola: ["esto no debe llegar"] []`,
		"cola: [] []",
		"acaba tui-7 bash: mal",
		"mensaje aborted:  (This operation was aborted)",
		"asentado tras interrumpir",
	})...)
	if !slices.Equal(returned, []string{"esto no debe llegar"}) {
		t.Fatalf("lo devuelto por la cola: %q", returned)
	}

	var commands []Command
	commands, err = e.Commands()
	if err != nil {
		t.Fatalf("comandos: %v", err)
	}
	sources := map[string]string{}
	for _, command := range commands {
		sources[command.Name] = command.Source
	}
	if sources["nein:estado"] != "extension" || sources["skill:tdd"] != "skill" {
		t.Fatalf("faltan comandos de n_ein entre los %d: %v", len(commands), sources)
	}

	// Lo guardado se puede volver a contar: es lo que pinta quien reanuda la sesión.
	history, err := e.History()
	if err != nil {
		t.Fatalf("historia: %v", err)
	}
	told := summary(history)
	wantStart := []string{
		"usuario: bash: echo hola",
		"mensaje toolUse: Toca ejecutar un comando. | Voy a ejecutarlo.",
		"empieza tui-1 bash: echo hola",
		"acaba tui-1 bash: bien",
		"mensaje stop: TUI_DONE tras la herramienta.",
		"usuario: bash: rm -rf victima",
	}
	if len(told) < len(wantStart) || !slices.Equal(told[:len(wantStart)], wantStart) {
		t.Fatalf("historia:\n  %s", strings.Join(told, "\n  "))
	}
	if last := told[len(told)-1]; last != "mensaje aborted:  (This operation was aborted)" {
		t.Fatalf("final de la historia: %q", last)
	}

	// Elegir modelo y esfuerzo a mano sustituye al enrutador hasta que se vuelva a él.
	models, err := e.Models()
	if err != nil {
		t.Fatalf("modelos: %v", err)
	}
	var physical, auto ModelInfo
	for _, model := range models {
		switch model.Provider + "/" + model.ID {
		case "tui-test/model":
			physical = model
		case "nein/auto":
			auto = model
		}
	}
	if physical.ID == "" || auto.ID == "" {
		t.Fatalf("faltan modelos entre %+v", models)
	}
	// El catálogo dice cuánto contexto cabe y qué niveles admite cada modelo, con la regla de Pi:
	// el enrutador solo tiene uno, y un modelo sin tabla propia no llega a xhigh ni a max.
	if auto.Context != 272_000 || !slices.Equal(auto.Levels, []string{"medium"}) {
		t.Fatalf("enrutador: %+v", auto)
	}
	if physical.Context != 272_000 || !slices.Equal(physical.Levels, []string{"off", "minimal", "low", "medium", "high"}) {
		t.Fatalf("modelo de prueba: %+v", physical)
	}
	if err := e.SetModel(physical); err != nil {
		t.Fatalf("fijar modelo: %v", err)
	}
	levels, err := e.ThinkingLevels()
	if err != nil || !slices.Contains(levels, "high") || !slices.Contains(levels, "off") {
		t.Fatalf("niveles de razonamiento: %q, %v", levels, err)
	}
	if err := e.SetThinking("high"); err != nil {
		t.Fatalf("fijar razonamiento: %v", err)
	}
	chosen, err := e.Stats()
	if err != nil || chosen.Model != "tui-test/model" || chosen.Thinking != "high" {
		t.Fatalf("tras elegir modelo: %+v, %v", chosen, err)
	}
	// El id de la sesión es el que lleva su fichero: con él se reanuda desde el launcher.
	if len(chosen.Session) != 36 || strings.Count(chosen.Session, "-") != 4 {
		t.Fatalf("id de sesión: %q", chosen.Session)
	}
	if err := e.SetModel(auto); err != nil {
		t.Fatalf("volver al enrutador: %v", err)
	}

	// Una sesión tan corta no tiene qué resumir: Pi lo dice en la respuesta y en sus eventos.
	if err := e.Compact(); err == nil || err.Error() != "Nothing to compact (session too small)" {
		t.Fatalf("compactar una sesión corta: %v", err)
	}
	var compaction []Event
	limit := time.After(turnLimit)
	for done := false; !done; {
		select {
		case event := <-e.Events():
			compaction = append(compaction, event)
			_, done = event.(Compacted)
		case <-limit:
			t.Fatalf("la compactación no terminó: %v", summary(compaction))
		}
	}
	step("compactación", compaction,
		"compacta: manual", "compactado: 0 → 0 Compaction failed: Nothing to compact (session too small)")

	if fresh, err := e.NewSession(); err != nil || !fresh {
		t.Fatalf("sesión nueva: %v, %v", fresh, err)
	}
	// En la conversación nueva el enrutador vuelve a elegir.
	step("sesión nueva", turn(t, e, "di algo", nil),
		"usuario: di algo", "ruta: tui-test/model off (ordinario)",
		"texto 0: TUI_DONE sin herramienta.", "mensaje stop: TUI_DONE sin herramienta.", "asentado")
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
