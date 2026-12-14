// Package workdoc lee el documento de trabajo de un encargo: cuál es el de la rama, su
// objetivo y sus tareas.
package workdoc

// =============================================================================
// [DATA] DOCUMENTO DE TRABAJO
// El launcher y la interfaz de sesión enseñan lo mismo: el objetivo del encargo
// y por dónde van sus tareas. Las reglas repiten las de
// pi-package/claude-plugin/hooks/work-core.ts, que es quien las fija;
// tests/fixtures/work-focus.md y work-repo/ obligan a que coincidan.
// =============================================================================

import (
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

func section(content, title string) string {
	lines := strings.Split(strings.ReplaceAll(content, "\r\n", "\n"), "\n")
	start := -1
	for i, line := range lines {
		if strings.EqualFold(strings.TrimSpace(line), "## "+title) {
			start = i + 1
			break
		}
	}
	if start < 0 {
		return ""
	}
	var body []string
	for _, line := range lines[start:] {
		if strings.HasPrefix(line, "## ") {
			break
		}
		body = append(body, line)
	}
	return strings.TrimSpace(strings.Join(body, "\n"))
}

// Section admite los títulos del documento de trabajo en castellano y en inglés: sigue el idioma de los artefactos.
func Section(content string, titles ...string) string {
	for _, title := range titles {
		if body := section(content, title); body != "" {
			return body
		}
	}
	return ""
}

// Estados de una tarea, como state en claude-plugin/hooks/work-core.ts.
const (
	Open = iota
	Done
	Waiting
	Dropped
)

// Task es una línea de la lista de tareas.
type Task struct {
	State int
	Text  string
}

var (
	taskLine    = regexp.MustCompile(`^\s*[-*]\s+\[([ xX])\]\s+(.+)$`)
	taskID      = regexp.MustCompile(`(?i)^(T\d+[a-z]?)\s*·\s*(.*)$`)
	taskBlock   = regexp.MustCompile(`(?i)\s*Blocked by:.*$`)
	taskWait    = regexp.MustCompile(`(?i)\s[—–-]\s*(en espera|espera|waiting)\s*:`)
	taskDrop    = regexp.MustCompile(`(?i)\s[—–-]\s*(descartada|dropped)\s*:`)
	taskMark    = regexp.MustCompile(`(?i)\s[—–-]\s*(en espera|espera|waiting|descartada|dropped)\s*:.*$`)
	headerList  = regexp.MustCompile(`(?i)^(Estado|Status|Rama|Branch|Tests?)\s*:`)
	headerField = regexp.MustCompile(`(?i)^(Estado|Status|Rama|Branch|Objetivo|Objective|Goal)\s*:\s*(.*)$`)
	headRef     = regexp.MustCompile(`(?m)^ref:\s*refs/heads/(.+)$`)
	gitdirLine  = regexp.MustCompile(`(?m)^gitdir:\s*(.+)$`)
)

// [CORE] Current repite focusOf de claude-plugin/hooks/work-core.ts: la primera abierta tras la
// última hecha y, si no queda ninguna después, la primera abierta; lo que espera a alguien o se
// descartó nunca es la actual. tests/fixtures/work-focus.md y work-repo/ obligan a que coincidan.
func Current(list []Task) (Task, bool) {
	lastDone := -1
	for i, task := range list {
		if task.State == Done {
			lastDone = i
		}
	}
	for _, task := range list[lastDone+1:] {
		if task.State == Open {
			return task, true
		}
	}
	for _, task := range list {
		if task.State == Open {
			return task, true
		}
	}
	return Task{}, false
}

// Label deja id y título: el detalle tras « — » y lo bloqueado no caben en una fila.
func Label(text string) string {
	key, title := Parts(text)
	if key == "" {
		return title
	}
	return key + " · " + title
}

func Parts(text string) (key, title string) {
	clean := strings.Join(strings.Fields(strings.NewReplacer("**", "", "__", "", "`", "").Replace(text)), " ")
	rest := clean
	if match := taskID.FindStringSubmatch(clean); match != nil {
		key, rest = match[1], match[2]
	}
	title = strings.TrimSuffix(strings.TrimSpace(taskBlock.ReplaceAllString(strings.Split(taskMark.ReplaceAllString(rest, ""), " — ")[0], "")), ".")
	if title == "" {
		title = rest
	}
	return key, title
}

// Header es la cabecera de un documento de docs/work/: estado, rama y objetivo.
type Header struct {
	Status, Branch, Objective string
}

func ParseHeader(content string) Header {
	var header Header
	for _, line := range strings.Split(content, "\n") {
		if strings.HasPrefix(line, "## ") {
			break
		}
		text := strings.TrimSpace(line)
		fields := []string{text}
		// Solo las claves cortas comparten línea con « · »; el objetivo es texto libre.
		if headerList.MatchString(text) {
			fields = strings.Split(text, " · ")
		}
		for _, field := range fields {
			match := headerField.FindStringSubmatch(strings.TrimSpace(field))
			if match == nil {
				continue
			}
			value := strings.TrimSpace(match[2])
			switch strings.ToLower(match[1]) {
			case "estado", "status":
				header.Status = status(value)
			case "rama", "branch":
				header.Branch = strings.ReplaceAll(value, "`", "")
			default:
				header.Objective = value
			}
		}
	}
	return header
}

func status(value string) string {
	text := strings.ToLower(value)
	switch {
	case strings.Contains(text, "cerrad") || strings.Contains(text, "closed") || strings.Contains(text, "hecho") || strings.Contains(text, "done"):
		return "closed"
	case strings.Contains(text, "espera") || strings.Contains(text, "waiting") || strings.Contains(text, "hold"):
		return "waiting"
	case text == "":
		return ""
	}
	return "active"
}

// Branch lee .git/HEAD sin lanzar Git; en un worktree, .git apunta a su HEAD propio.
func Branch(project string) string {
	gitdir := filepath.Join(project, ".git")
	if info, err := os.Stat(gitdir); err == nil && !info.IsDir() {
		data, err := os.ReadFile(gitdir)
		match := gitdirLine.FindStringSubmatch(string(data))
		if err != nil || match == nil {
			return ""
		}
		gitdir = strings.TrimSpace(match[1])
		if !filepath.IsAbs(gitdir) {
			gitdir = filepath.Join(project, gitdir)
		}
	}
	data, err := os.ReadFile(filepath.Join(gitdir, "HEAD"))
	if match := headRef.FindStringSubmatch(string(data)); err == nil && match != nil {
		return strings.TrimSpace(match[1])
	}
	return ""
}

// [CORE] Active repite chooseWorkDoc de work-core.ts: el abierto de docs/work/ cuya cabecera
// nombra la rama actual (el más reciente si hay varios); si no, el WORK.md de la raíz; si no, el
// único abierto que no esté en espera. Con varios y ninguno de la rama no se adivina.
func Active(project string) string {
	if configured := os.Getenv("N_EIN_WORK_DOC"); configured != "" {
		if !filepath.IsAbs(configured) {
			configured = filepath.Join(project, configured)
		}
		if info, err := os.Stat(configured); err == nil && !info.IsDir() {
			return configured
		}
		return ""
	}
	branch := Branch(project)
	paths, _ := filepath.Glob(filepath.Join(project, "docs", "work", "*.md"))
	sort.Strings(paths)
	mine, active := "", []string{}
	for _, path := range paths {
		data, err := os.ReadFile(path)
		if err != nil {
			continue
		}
		header := ParseHeader(string(data))
		if header.Status == "closed" {
			continue
		}
		if branch != "" && header.Branch == branch {
			mine = path
		}
		if header.Status != "waiting" {
			active = append(active, path)
		}
	}
	if mine != "" {
		return mine
	}
	if legacy := filepath.Join(project, "WORK.md"); fileExists(legacy) {
		return legacy
	}
	if len(active) == 1 {
		return active[0]
	}
	return ""
}

func fileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

// Tasks lee la lista de tareas del documento, con el estado de cada una.
func Tasks(content string) []Task {
	var list []Task
	for _, line := range strings.Split(Section(content, "Tareas", "Tasks", "Checklist"), "\n") {
		match := taskLine.FindStringSubmatch(line)
		if match == nil {
			continue
		}
		task := Task{State: Open, Text: match[2]}
		switch {
		case taskDrop.MatchString(task.Text):
			task.State = Dropped
		case match[1] != " ":
			task.State = Done
		case taskWait.MatchString(task.Text):
			task.State = Waiting
		}
		list = append(list, task)
	}
	return list
}

// Objective es el objetivo del encargo en una línea.
func Objective(content string) string {
	text := ParseHeader(content).Objective
	if text == "" {
		text = Section(content, "Objetivo", "Goal", "Acuerdo confirmado")
	}
	return strings.TrimSpace(strings.Split(text, "\n")[0])
}
