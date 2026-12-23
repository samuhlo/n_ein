// Package difftext pinta las filas de un diff con el estilo de n_ein y las saca de un parche de Git.
package difftext

// =============================================================================
// [UI] FILAS DE DIFF
// El revisor recibe sus filas ya hechas desde TypeScript y las pinta con los
// números de línea apagados, `+` y `−` con su color y el texto cortado al ancho.
// =============================================================================

import (
	"fmt"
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
