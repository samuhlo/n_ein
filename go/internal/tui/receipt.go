package tui

// =============================================================================
// [UI] RECIBOS DE HERRAMIENTA
// Una llamada, una línea: verbo, objeto y lo que salió. Es la gramática de
// pi-package/claude-plugin/hooks/receipt-core.ts, que aquí pinta Go porque por
// RPC no cruzan los recibos de Pi.
// =============================================================================

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

const labelWidth = 9

var (
	exited    = regexp.MustCompile(`(?i)exited with code (\d+)`)
	explored  = regexp.MustCompile(`Found (\d+) symbols? across (\d+) files?`)
	noMatches = regexp.MustCompile(`(?i)^No (matches|files) found`)
	manual    = regexp.MustCompile(`(?i)manual`)
)

func text(value any) string {
	s, _ := value.(string)
	return s
}

// oneLine deja el objeto del recibo en una sola fila.
func oneLine(value string) string {
	return strings.Join(strings.Fields(value), " ")
}

// shortPath es la ruta como la lee la persona: relativa al proyecto, o con `~` fuera de él.
func shortPath(path, project, home string) string {
	if !strings.HasPrefix(path, "/") {
		return path
	}
	if root := strings.TrimRight(project, "/"); root != "" && strings.HasPrefix(path, root+"/") {
		return path[len(root)+1:]
	}
	if base := strings.TrimRight(home, "/"); base != "" && (path == base || strings.HasPrefix(path, base+"/")) {
		return "~" + path[len(base):]
	}
	return path
}

func lineCount(value string) int {
	trimmed := strings.TrimRight(value, "\n")
	if trimmed == "" {
		return 0
	}
	return strings.Count(trimmed, "\n") + 1
}

func lastLine(value string) string {
	lines := strings.Split(strings.TrimSpace(value), "\n")
	for i := len(lines) - 1; i >= 0; i-- {
		if line := oneLine(lines[i]); line != "" {
			return line
		}
	}
	return ""
}

func firstText(args map[string]any) string {
	// El orden de un mapa de Go no es estable: se prefieren los nombres habituales.
	for _, key := range []string{"command", "query", "path", "file_path", "pattern", "prompt", "message", "reason", "action"} {
		if value := strings.TrimSpace(text(args[key])); value != "" {
			return value
		}
	}
	return ""
}

func record(value any) map[string]any {
	m, _ := value.(map[string]any)
	return m
}

// humanName vuelve legible el nombre de una herramienta que no tiene verbo propio.
func humanName(tool string) string {
	tool = strings.TrimPrefix(tool, "mcp__")
	return strings.ReplaceAll(strings.ReplaceAll(tool, "__", " · "), "_", " ")
}

// diffCount cuenta las líneas de un diff unificado, sin las cabeceras `+++` y `---`.
func diffCount(diff string) string {
	added, removed := 0, 0
	for _, line := range strings.Split(diff, "\n") {
		switch {
		case strings.HasPrefix(line, "+++"), strings.HasPrefix(line, "---"):
		case strings.HasPrefix(line, "+"):
			added++
		case strings.HasPrefix(line, "-"):
			removed++
		}
	}
	if added == 0 && removed == 0 {
		return ""
	}
	return fmt.Sprintf("+%d −%d", added, removed)
}

func rawPath(args map[string]any) string {
	if path := text(args["file_path"]); path != "" {
		return path
	}
	return text(args["path"])
}

// receipt devuelve el verbo y el objeto de una llamada.
func (m Model) receipt(tool string, args map[string]any) (string, string) {
	home, _ := os.UserHomeDir()
	path := shortPath(rawPath(args), m.options.Project, home)
	label, known := m.w.verbs[tool]
	switch tool {
	case "read":
		if filepath.Base(path) == "SKILL.md" {
			return "skill", filepath.Base(filepath.Dir(path))
		}
		offset, hasOffset := args["offset"].(float64)
		limit, hasLimit := args["limit"].(float64)
		if !hasOffset {
			offset = 1
		}
		switch {
		case hasLimit:
			path += fmt.Sprintf(":%d-%d", int(offset), int(offset+limit)-1)
		case hasOffset:
			path += fmt.Sprintf(":%d", int(offset))
		}
		return label, path
	case "bash":
		return label, oneLine(text(args["command"]))
	case "edit", "write":
		return label, path
	case "grep", "find":
		target := oneLine(text(args["pattern"]))
		if path != "" {
			target += " · " + path
		}
		return label, target
	case "ls":
		if path == "" {
			path = "."
		}
		return label, path
	case "codegraph_explore":
		return label, oneLine(text(args["query"]))
	case "nein_set_task":
		return label, text(args["clase"])
	case "nein_escalate":
		return label, oneLine(text(args["reason"]))
	case "nein_ask":
		var questions []string
		list, _ := args["questions"].([]any)
		for _, item := range list {
			if question := oneLine(text(record(item)["question"])); question != "" {
				questions = append(questions, question)
			}
		}
		return label, strings.Join(questions, " · ")
	case "nein_handoff":
		destination := text(args["destination"])
		if destination == "" {
			destination = "claude"
		}
		return label, "a " + destination
	case "nein_job":
		if command := oneLine(text(args["command"])); command != "" {
			return label, command
		}
		return label, oneLine(text(args["action"]) + " " + text(args["id"]))
	}
	if !known {
		label = humanName(tool)
	}
	return label, oneLine(firstText(args))
}

// outcome resume lo que salió en pocas palabras. Las herramientas de n_ein contestan al
// modelo en inglés: aquí se resumen en el idioma de la interfaz.
func (m Model) outcome(e entry) string {
	w := m.w
	if !e.ran && e.failed {
		return w.notRun
	}
	if e.failed && !strings.HasPrefix(e.tool, "nein_") {
		// Así cierra Pi el comando que se interrumpe.
		if strings.TrimSpace(e.output) == "Command aborted" {
			return w.interrupted
		}
		if code := exited.FindStringSubmatch(e.output); code != nil {
			return w.exitCode(code[1])
		}
		if last := lastLine(e.output); last != "" {
			return last
		}
		return w.failed
	}
	switch e.tool {
	case "read":
		if filepath.Base(rawPath(e.args)) == "SKILL.md" {
			return w.loaded
		}
		lines := w.lines(lineCount(e.output))
		if truncated, _ := record(e.details["truncation"])["truncated"].(bool); truncated {
			lines += " · " + w.truncated
		}
		return lines
	case "bash":
		if count := lineCount(e.output); count > 0 && strings.TrimSpace(e.output) != "(no output)" {
			return w.lines(count)
		}
		return w.noOutput
	case "edit":
		if count := diffCount(text(e.details["diff"])); count != "" {
			return count
		}
		return w.edited
	case "write":
		return w.lines(lineCount(text(e.args["content"])))
	case "grep", "find", "ls":
		trimmed := strings.TrimSpace(e.output)
		if trimmed == "" || noMatches.MatchString(trimmed) {
			return w.noResults
		}
		return w.results(lineCount(trimmed))
	case "codegraph_explore":
		if strings.HasPrefix(e.output, "[ERR]") {
			return w.noIndex
		}
		if found := explored.FindStringSubmatch(e.output); found != nil {
			symbols, _ := strconv.Atoi(found[1])
			files, _ := strconv.Atoi(found[2])
			return w.symbols(symbols) + " · " + w.files(files)
		}
	case "nein_set_task", "nein_escalate":
		switch {
		case e.failed && manual.MatchString(e.output):
			return w.manualKept
		case e.failed:
			return w.noChange
		case e.tool == "nein_escalate":
			return w.riskNext
		}
		return w.nextRequest
	case "nein_ask":
		if e.failed {
			break
		}
		if answered, _ := e.details["answered"].(float64); answered > 0 {
			return w.answers(int(answered))
		}
		return w.noAnswer
	case "nein_handoff":
		if e.failed {
			return w.notReady
		}
		return w.handoffWhen
	case "nein_job", "nein_work", "nein_team":
		if last := lastLine(e.output); last != "" {
			return last
		}
	}
	if e.failed {
		if last := lastLine(e.output); last != "" {
			return last
		}
		return w.failed
	}
	return w.done
}

// bad dice si el recibo se marca como fallido. Un índice ausente lo es aunque la herramienta
// no falle, y mantener el modelo que eligió el usuario no lo es aunque Pi lo devuelva como error.
func (m Model) bad(e entry) bool { return bad(&e) }

func bad(e *entry) bool {
	switch {
	case e.tool == "codegraph_explore" && strings.HasPrefix(e.output, "[ERR]"):
		return true
	case (e.tool == "nein_set_task" || e.tool == "nein_escalate") && e.failed && manual.MatchString(e.output):
		return false
	}
	return e.failed
}
