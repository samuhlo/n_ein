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
	"regexp"
	"strings"
)

const labelWidth = 9

var exited = regexp.MustCompile(`(?i)exited with code (\d+)`)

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

// receipt devuelve el verbo y el objeto de una llamada.
func (m Model) receipt(tool string, args map[string]any) (string, string) {
	home, _ := os.UserHomeDir()
	path := text(args["file_path"])
	if path == "" {
		path = text(args["path"])
	}
	path = shortPath(path, m.options.Project, home)
	label, known := m.w.verbs[tool]
	switch tool {
	case "read":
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
	}
	if !known {
		label = strings.ReplaceAll(strings.TrimPrefix(tool, "nein_"), "_", " ")
	}
	return label, oneLine(firstText(args))
}

// outcome resume lo que salió en pocas palabras.
func (m Model) outcome(e entry) string {
	w := m.w
	if !e.ran && e.failed {
		return w.notRun
	}
	if e.failed {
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
		return w.lines(lineCount(e.output))
	case "bash":
		if count := lineCount(e.output); count > 0 && strings.TrimSpace(e.output) != "(no output)" {
			return w.lines(count)
		}
		return w.noOutput
	case "edit":
		return w.edited
	case "write":
		return w.lines(lineCount(text(e.args["content"])))
	case "grep", "find", "ls":
		if count := len(strings.Fields(strings.ReplaceAll(strings.TrimSpace(e.output), " ", "_"))); count > 0 && !strings.HasPrefix(strings.TrimSpace(e.output), "No ") {
			return w.results(count)
		}
		return w.noResults
	}
	return w.done
}
