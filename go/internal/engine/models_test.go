package engine

import (
	"encoding/json"
	"slices"
	"testing"
)

// Los casos salen del catálogo real de Pi 1.7.0; la regla es la de su getSupportedThinkingLevels.
func TestThinkingLevelsFollowPiRule(t *testing.T) {
	for name, c := range map[string]struct {
		reasoning bool
		table     string
		want      []string
	}{
		"sin razonamiento":          {false, `{"high":"high"}`, []string{"off"}},
		"sin tabla":                 {true, ``, []string{"off", "minimal", "low", "medium", "high"}},
		"tabla nula":                {true, `null`, []string{"off", "minimal", "low", "medium", "high"}},
		"tabla vacía":               {true, `{}`, []string{"off", "minimal", "low", "medium", "high"}},
		"sol 6.2: sin apagar":       {true, `{"off":null,"minimal":"low","low":"low","medium":"medium","high":"high","xhigh":"xhigh","max":"max"}`, []string{"minimal", "low", "medium", "high", "xhigh", "max"}},
		"opus 5.5: de low a max":    {true, `{"high":"high","low":"low","max":"max","medium":"medium","minimal":null,"off":null,"xhigh":"xhigh"}`, []string{"low", "medium", "high", "xhigh", "max"}},
		"solo max declarado":        {true, `{"max":"max"}`, []string{"off", "minimal", "low", "medium", "high", "max"}},
		"el enrutador: solo medium": {true, `{"high":null,"low":null,"max":null,"medium":"medium","minimal":null,"off":null,"xhigh":null}`, []string{"medium"}},
	} {
		var table map[string]json.RawMessage
		if c.table != "" {
			if err := json.Unmarshal([]byte(c.table), &table); err != nil {
				t.Fatal(err)
			}
		}
		if got := thinkingLevels(c.reasoning, table); !slices.Equal(got, c.want) {
			t.Errorf("%s: %q", name, got)
		}
	}
}
