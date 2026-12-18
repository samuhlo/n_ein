package tui

import (
	"encoding/json"
	"os"
	"testing"
)

// La tabla de Go dice lo mismo que la de TypeScript: los casos son el mismo fichero.
func TestActivityMatchesTheSharedCases(t *testing.T) {
	data, err := os.ReadFile("../../../tests/fixtures/activity-cases.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases [][3]json.RawMessage
	if err := json.Unmarshal(data, &cases); err != nil {
		t.Fatal(err)
	}
	if len(cases) < 40 {
		t.Fatalf("solo %d casos", len(cases))
	}
	for _, c := range cases {
		var tool, want string
		var args map[string]any
		if json.Unmarshal(c[0], &tool) != nil || json.Unmarshal(c[1], &args) != nil || json.Unmarshal(c[2], &want) != nil {
			t.Fatalf("caso ilegible: %s", c)
		}
		if got := activityOf(tool, args); got != want {
			t.Errorf("%s %s: %s, esperado %s", tool, c[1], got, want)
		}
	}
}
