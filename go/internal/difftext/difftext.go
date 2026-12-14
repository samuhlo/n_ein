// Package difftext pinta las filas de un diff con el estilo de n_ein y las saca de un parche de Git.
package difftext

// =============================================================================
// [UI] FILAS DE DIFF
// El revisor recibe sus filas ya hechas desde TypeScript; la interfaz de sesión
// las saca de `git diff`. Las dos las pintan igual: números de línea apagados,
// `+` y `−` con su color, y el texto cortado al ancho.
// =============================================================================

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
)

// Row es una línea del diff. Kind es «hunk», «same», «added» o «removed». Marks son los
// números de los hallazgos del revisor cuya cita empieza aquí.
type Row struct {
	Kind   string `json:"kind"`
	Text   string `json:"text"`
	Before *int   `json:"before"`
	After  *int   `json:"after"`
	Cited  bool   `json:"cited"`
	Marks  []int  `json:"marks"`
}

func number(value *int) string {
	if value == nil {
		return ""
	}
	return fmt.Sprint(*value)
}

func tone(kind string) (string, string) {
	switch kind {
	case "added":
		return "+", brand.Added
	case "removed":
		return "−", brand.Removed
	}
	return " ", brand.Muted
}

// Render pinta una fila con las dos columnas de números, la marca de cita y los hallazgos:
// la forma del revisor.
func Render(p brand.Painter, row Row, width int) string {
	if row.Kind == "hunk" {
		return p.Fg(brand.Structure, ansi.Truncate("@@ "+row.Text, width, "…"))
	}
	cited := " "
	if row.Cited {
		cited = p.Fg(brand.Yellow, "▏")
	}
	sign, color := tone(row.Kind)
	var marks []string
	for _, n := range row.Marks {
		marks = append(marks, fmt.Sprintf("▸ %02d", n))
	}
	tail := ""
	if len(marks) > 0 {
		tail = "  " + strings.Join(marks, " ")
	}
	gutter := fmt.Sprintf("%5s %5s ", number(row.Before), number(row.After))
	room := max(10, width-1-len(gutter)-2-ansi.StringWidth(tail))
	text := ansi.Truncate(row.Text, room, "…")
	line := cited + p.Fg(brand.Structure, gutter) + p.Fg(color, sign+" "+text)
	if tail != "" {
		line += strings.Repeat(" ", max(0, room-ansi.StringWidth(text))) + p.Bold(p.Fg(brand.Concrete, tail))
	}
	return line
}

// Line es el número que identifica la fila para quien la lee: el del fichero actual, o el
// anterior si la línea se quitó. Cero en una cabecera de bloque.
func (r Row) Line() int {
	switch {
	case r.After != nil:
		return *r.After
	case r.Before != nil:
		return *r.Before
	}
	return 0
}

// RenderNarrow pinta una fila con un solo número de línea: la forma de la sesión, donde el
// diff comparte ancho con la conversación.
func RenderNarrow(p brand.Painter, row Row, width int) string {
	if row.Kind == "hunk" {
		return p.Fg(brand.Faint, "@@ ") + p.Fg(brand.Faint, ansi.Truncate(row.Text, max(1, width-3), "…"))
	}
	sign, color := tone(row.Kind)
	line := ""
	if n := row.Line(); n > 0 {
		line = strconv.Itoa(n)
	}
	text := strings.ReplaceAll(row.Text, "\t", "  ")
	return p.Fg(brand.Faint, fmt.Sprintf("%4s ", line)) + p.Fg(color, sign+" "+ansi.Truncate(text, max(1, width-7), "…"))
}

var hunkHeader = regexp.MustCompile(`^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$`)

// Parse convierte el parche unificado de un fichero (`git diff -- ruta`) en filas. Las
// cabeceras del parche y la nota de final de fichero sin salto no son filas.
func Parse(patch string) []Row {
	var rows []Row
	before, after := 0, 0
	inside := false
	for _, line := range strings.Split(strings.TrimRight(patch, "\n"), "\n") {
		if header := hunkHeader.FindStringSubmatch(line); header != nil {
			before, _ = strconv.Atoi(header[1])
			after, _ = strconv.Atoi(header[2])
			inside = true
			text := header[3]
			if text == "" {
				text = fmt.Sprintf("%d", after)
			}
			rows = append(rows, Row{Kind: "hunk", Text: text})
			continue
		}
		if !inside || line == "" || line[0] == '\\' {
			continue
		}
		text := line[1:]
		switch line[0] {
		case '+':
			n := after
			rows = append(rows, Row{Kind: "added", Text: text, After: &n})
			after++
		case '-':
			n := before
			rows = append(rows, Row{Kind: "removed", Text: text, Before: &n})
			before++
		case ' ':
			b, a := before, after
			rows = append(rows, Row{Kind: "same", Text: text, Before: &b, After: &a})
			before++
			after++
		}
	}
	return rows
}

// Added convierte un fichero nuevo entero en filas añadidas.
func Added(content string) []Row {
	lines := strings.Split(strings.TrimRight(content, "\n"), "\n")
	rows := make([]Row, 0, len(lines))
	for index, line := range lines {
		n := index + 1
		rows = append(rows, Row{Kind: "added", Text: line, After: &n})
	}
	return rows
}
