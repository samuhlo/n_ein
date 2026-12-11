package tui

import "fmt"

// =============================================================================
// [UI] PALABRAS DE LA SESIÓN
// Español e inglés según lang.json, como el revisor. Los verbos de los recibos
// son los de pi-package/extensions/receipts.ts.
// =============================================================================

type words struct {
	session                              string
	invite, busy                         string
	keysIdle, keysWorking, keysGone      string
	thinking, writing, running, stopping string
	closing                              string
	interrupted                          string
	stops                                string
	rejected                             func(string) string
	gone                                 string
	declined                             func(string) string
	verbs                                map[string]string
	lines, results                       func(int) string
	noOutput, noResults, failed, done    string
	edited, notRun                       string
	exitCode                             func(string) string
	seconds                              func(int) string
}

func plural(count int, one, many string) string {
	if count == 1 {
		return fmt.Sprintf("%d %s", count, one)
	}
	return fmt.Sprintf("%d %s", count, many)
}

var spanish = words{
	session: "sesión",
	invite:  "cuéntame qué necesitas", busy: "ein está trabajando",
	keysIdle: "enter envía · ctrl+c salir", keysWorking: "esc interrumpe · ctrl+c salir", keysGone: "cualquier tecla sale",
	thinking: "pensando", writing: "escribiendo", running: "ejecutando", stopping: "interrumpiendo",
	closing:     "cerrando la sesión…",
	interrupted: "interrumpido",
	stops:       "esc interrumpe",
	rejected:    func(reason string) string { return "Pi no aceptó el encargo: " + reason },
	gone:        "Pi se cerró",
	declined:    func(title string) string { return title + " · rechazada: esta versión aún no pregunta" },
	verbs: map[string]string{
		"read": "lee", "bash": "ejecuta", "edit": "edita", "write": "escribe", "grep": "busca",
		"find": "localiza", "ls": "lista", "codegraph_explore": "explora",
	},
	lines:    func(n int) string { return plural(n, "línea", "líneas") },
	results:  func(n int) string { return plural(n, "resultado", "resultados") },
	noOutput: "sin salida", noResults: "sin resultados", failed: "falló", done: "hecho",
	edited: "editado", notRun: "no ejecutado",
	exitCode: func(code string) string { return "salió con código " + code },
	seconds: func(total int) string {
		if total < 60 {
			return fmt.Sprintf("%d s", total)
		}
		return fmt.Sprintf("%d min %d s", total/60, total%60)
	},
}

var english = words{
	session: "session",
	invite:  "tell me what you need", busy: "ein is working",
	keysIdle: "enter sends · ctrl+c quit", keysWorking: "esc interrupts · ctrl+c quit", keysGone: "any key quits",
	thinking: "thinking", writing: "writing", running: "running", stopping: "interrupting",
	closing:     "closing the session…",
	interrupted: "interrupted",
	stops:       "esc interrupts",
	rejected:    func(reason string) string { return "Pi did not accept the request: " + reason },
	gone:        "Pi exited",
	declined:    func(title string) string { return title + " · declined: this version does not ask yet" },
	verbs: map[string]string{
		"read": "reads", "bash": "runs", "edit": "edits", "write": "writes", "grep": "searches",
		"find": "finds", "ls": "lists", "codegraph_explore": "explores",
	},
	lines:    func(n int) string { return plural(n, "line", "lines") },
	results:  func(n int) string { return plural(n, "result", "results") },
	noOutput: "no output", noResults: "no results", failed: "failed", done: "done",
	edited: "edited", notRun: "not run",
	exitCode: func(code string) string { return "exited with code " + code },
	seconds: func(total int) string {
		if total < 60 {
			return fmt.Sprintf("%d s", total)
		}
		return fmt.Sprintf("%d min %d s", total/60, total%60)
	},
}

func wordsFor(lang string) words {
	if lang == "en" {
		return english
	}
	return spanish
}
