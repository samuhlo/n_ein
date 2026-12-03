package reviewer

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

// La muestra la mantiene el test de TypeScript (tests/previewer-contract.ts): cada campo que
// manda TS está en ella. Si Go no declara uno, este test falla antes de que la TUI lo pierda.
func TestViewDecodesTheSharedFixtureWithoutUnknownFields(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "..", "..", "tests", "fixtures", "previewer-view.json"))
	if err != nil {
		t.Fatal(err)
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	var view View
	if err := decoder.Decode(&view); err != nil {
		t.Fatalf("la muestra no encaja en los tipos de Go: %v", err)
	}
	finding := view.Findings[0]
	if view.Schema != Schema || view.Run == nil || view.Chain == nil || view.Latest == nil || finding.Probe == nil || finding.Probe.Baseline == nil {
		t.Fatalf("vista incompleta: %+v", view)
	}
	if finding.Citations[0].File == nil || *finding.Citations[0].Row != 3 || view.Files[0].Rows[3].Marks[0] != 1 {
		t.Fatalf("cita o marca sin decodificar: %+v %+v", finding.Citations[0], view.Files[0].Rows[3])
	}
	if finding.Rating == nil || finding.Rating.Verdict != "vale" || *finding.Rating.Reason != "lo veo" || !finding.Selected {
		t.Fatalf("decisiones sin decodificar: %+v", finding)
	}
}
