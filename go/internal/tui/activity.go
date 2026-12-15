package tui

// =============================================================================
// [CORE] MODO DE ACTIVIDAD
// Qué hace el agente, dicho por la herramienta que usa: coding, testing,
// exploring… Es la tabla de pi-package/claude-plugin/hooks/activity-core.ts,
// repetida aquí porque Pi no entrega su mensaje de trabajo por RPC. Los casos
// de tests/fixtures/activity-cases.json prueban las dos.
//
// Va en inglés, como allí. Un modo equivocado solo se ve, nunca decide nada:
// lo que no se reconoce dice `working`.
// =============================================================================

import (
	"regexp"
	"strings"
)

func nameSet(names ...string) map[string]bool {
	set := map[string]bool{}
	for _, name := range names {
		set[name] = true
	}
	return set
}

func patterns(sources ...string) []*regexp.Regexp {
	var list []*regexp.Regexp
	for _, source := range sources {
		list = append(list, regexp.MustCompile(source))
	}
	return list
}

func anyMatch(list []*regexp.Regexp, text string) bool {
	for _, pattern := range list {
		if pattern.MatchString(text) {
			return true
		}
	}
	return false
}

var (
	exploreTools     = nameSet("read", "grep", "glob", "ls", "find", "lsp", "codegraph_explore")
	editTools        = nameSet("edit", "write", "multiedit", "notebookedit")
	orchestrateTools = nameSet("agent", "task", "sendmessage", "nein_team")
	planTools        = nameSet("todowrite", "taskcreate", "taskupdate", "enterplanmode", "exitplanmode", "nein_set_task", "nein_escalate")
	researchTools    = nameSet("webfetch", "websearch")

	mcpName = regexp.MustCompile(`^mcp__(.+?)__(.+)$`)

	testCommands = patterns(
		`\b(bun|npm|pnpm|yarn|npx|bunx)\s+(run\s+)?(test|tests|check|typecheck|lint|e2e|vitest|jest|playwright|tsc)\b`,
		`\b(bun|npm|pnpm|yarn)\s+run\s+(test|e2e|check)[:\w-]*`,
		`\bbun\s+(run\s+)?\S*\btests?/`,
		`\b(vitest|jest|pytest|playwright|mocha|ava|phpunit|rspec)\b`,
		`\bgo\s+(test|vet)\b`,
		`\bcargo\s+(test|clippy|check)\b`,
		`\b(tsc|vue-tsc|eslint|biome|ruff|mypy|golangci-lint|shellcheck|actionlint)\b`,
		`\bnuxi\s+typecheck\b`,
		// Ejecutar un script de pruebas, no leerlo: al principio del comando, tras un separador o tras su intérprete.
		`(^|&&|\|\||;|\b(?:bash|sh|zsh|bun|node|python3?))\s*\S*\bcheck\.sh\b`,
		`(^|&&|\|\||;|\b(?:bash|sh|zsh|bun|node|python3?))\s*\.?/?tests?/\S+\.(sh|ts|js|py)\b`,
		`\bclaude\s+plugin\s+(test|validate)\b`,
		`\bmake\s+(test|check|lint)\b`,
	)
	commitCommands = patterns(`\bgit\s+(commit|push|merge|rebase|cherry-pick|tag|switch|checkout|reset|revert|pull|stash|am)\b`, `\bgh\s+(pr|release)\b`)
	buildCommands  = patterns(
		`\b(bun|npm|pnpm|yarn)\s+(run\s+)?(build|install|add|i|ci)\b`,
		`\bgo\s+(build|install|mod|generate)\b`,
		`\bcargo\s+build\b`,
		`\bmake\b`,
		`\bdocker\s+(build|compose)\b`,
		`(^|[\s/])build[\w-]*\.sh\b`,
		`\bdrizzle-kit\b`,
	)
	readOnly       = regexp.MustCompile(`^(rg|grep|cat|head|tail|less|ls|find|fd|tree|wc|file|stat|pwd|which|echo|jq|sed -n|git (status|log|diff|show|blame|branch|grep|ls-files|rev-parse))\b`)
	commandParts   = regexp.MustCompile(`&&|\|\||[;|\n]`)
	leadingEnv     = regexp.MustCompile(`^(\w+=\S*\s+)+`)
	changeDir      = regexp.MustCompile(`^cd\s`)
	workDoc        = regexp.MustCompile(`(?i)(^|/)WORK\.md$`)
	testFile       = regexp.MustCompile(`\.(test|spec)\.[cm]?[jt]sx?$`)
	testFolder     = regexp.MustCompile(`(^|/)(tests?|__tests__)/`)
	docFile        = regexp.MustCompile(`(?i)\.(md|mdx|markdown|txt|rst|adoc)$`)
	docFolder      = regexp.MustCompile(`(^|/)docs/`)
	reviewSkill    = regexp.MustCompile(`review|previewer|simplify`)
	researchSkill  = regexp.MustCompile(`research`)
	planSkill      = regexp.MustCompile(`intent|design|spec|tasks|vision|prototype|glossary|plan`)
	researchServer = regexp.MustCompile(`context7`)
)

func fileActivity(path string) string {
	switch {
	case workDoc.MatchString(path):
		return "planning"
	case testFile.MatchString(path), testFolder.MatchString(path):
		return "testing"
	case docFile.MatchString(path), docFolder.MatchString(path):
		return "documenting"
	}
	return "coding"
}

// commandActivity mide un comando compuesto por su parte más significativa: probar pesa más que preparar.
func commandActivity(command string) string {
	switch {
	case anyMatch(testCommands, command):
		return "testing"
	case anyMatch(commitCommands, command):
		return "committing"
	case anyMatch(buildCommands, command):
		return "building"
	}
	parts := 0
	for _, part := range commandParts.Split(command, -1) {
		part = leadingEnv.ReplaceAllString(strings.TrimSpace(part), "")
		if part == "" || changeDir.MatchString(part) {
			continue
		}
		if !readOnly.MatchString(part) {
			return "running"
		}
		parts++
	}
	if parts > 0 {
		return "exploring"
	}
	return "running"
}

func skillActivity(skill string) string {
	switch {
	case reviewSkill.MatchString(skill):
		return "reviewing"
	case researchSkill.MatchString(skill):
		return "researching"
	case planSkill.MatchString(skill):
		return "planning"
	}
	return "working"
}

// activityOf dice el modo de actividad de una llamada a herramienta.
func activityOf(tool string, args map[string]any) string {
	name, server := strings.ToLower(tool), ""
	if parts := mcpName.FindStringSubmatch(name); parts != nil {
		server, name = parts[1], parts[2]
	}
	first := func(keys ...string) string {
		for _, key := range keys {
			if value := text(args[key]); value != "" {
				return value
			}
		}
		return ""
	}
	switch {
	case exploreTools[name]:
		return "exploring"
	case editTools[name]:
		return fileActivity(first("file_path", "path", "notebook_path"))
	case name == "bash", name == "nein_job":
		return commandActivity(text(args["command"]))
	case orchestrateTools[name]:
		return "orchestrating"
	case planTools[name]:
		return "planning"
	case researchTools[name], researchServer.MatchString(server):
		return "researching"
	case name == "askuserquestion", name == "nein_ask":
		return "asking"
	case name == "skill":
		return skillActivity(first("skill", "name"))
	}
	return "working"
}
