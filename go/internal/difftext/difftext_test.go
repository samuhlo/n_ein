package difftext

import (
	"strings"
	"testing"

	"n_ein/internal/brand"
)

const patch = `diff --git a/ui.go b/ui.go
index 1111111..2222222 100644
--- a/ui.go
+++ b/ui.go
@@ -358,4 +358,5 @@ func renderHome(s screen) string {
 	keys := "u actualizar"
-	inline := width(title) <= total
+	head := wrapParts(title)
+	inline := len(head) == 1
 	if inline {
@@ -400 +401 @@
-viejo
\ No newline at end of file
+nuevo
`

func TestParseNumbersEachSide(t *testing.T) {
	var got []string
	for _, row := range Parse(patch) {
		got = append(got, row.Kind+" "+number(row.Before)+"|"+number(row.After)+" "+strings.TrimSpace(row.Text))
	}
	want := []string{
		"hunk | func renderHome(s screen) string {",
		`same 358|358 keys := "u actualizar"`,
		"removed 359| inline := width(title) <= total",
		"added |359 head := wrapParts(title)",
		"added |360 inline := len(head) == 1",
		"same 360|361 if inline {",
		"hunk | 401",
		"removed 400| viejo",
		"added |401 nuevo",
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("filas:\n%s", strings.Join(got, "\n"))
	}
}

func TestRenderNarrowUsesOneNumber(t *testing.T) {
	rows := Parse(patch)
	var got []string
	for _, row := range rows[:5] {
		got = append(got, RenderNarrow(brand.Painter{}, row, 34))
	}
	want := []string{
		"@@ func renderHome(s screen) stri…",
		` 358     keys := "u actualizar"`,
		// Siete celdas de número y signo, y veintisiete de texto.
		" 359 −   inline := width(title) <…",
		" 359 +   head := wrapParts(title)",
		" 360 +   inline := len(head) == 1",
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("filas:\n%s", strings.Join(got, "\n"))
	}
}

func TestAddedNumbersAWholeFile(t *testing.T) {
	rows := Added("uno\ndos\n")
	if len(rows) != 2 || rows[1].Kind != "added" || rows[1].Line() != 2 || rows[1].Text != "dos" {
		t.Fatalf("filas: %+v", rows)
	}
}
