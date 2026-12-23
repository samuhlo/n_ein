package models

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

// El mismo fichero lo lee tests/models.ts con el código de Pi: es el formato que comparten.
const shared = "../../../tests/fixtures/models-settings.json"

var sharedSaved = Saved{
	Agents: map[string]Choice{
		"principal": {Model: "openai-codex/gpt-6-luna", Thinking: "high"},
		"riesgo":    {Model: "claude-bridge/claude-opus-5-5", Thinking: "xhigh"},
	},
	Claude: "max",
}

func TestReadsWhatPiWrites(t *testing.T) {
	saved, err := Read(shared)
	if err != nil || !reflect.DeepEqual(saved, sharedSaved) {
		t.Fatalf("saved = %+v, err = %v", saved, err)
	}
	// Sin fichero no hay ajustes: todo vale lo que diga el paquete.
	saved, err = Read(filepath.Join(t.TempDir(), "models.json"))
	if err != nil || len(saved.Agents) != 0 || saved.Claude != "" {
		t.Fatalf("saved = %+v, err = %v", saved, err)
	}
}

func TestRefusesWhatPiWouldRefuse(t *testing.T) {
	for name, content := range map[string]string{
		"no es JSON":       `{roto`,
		"una lista":        `[]`,
		"otro esquema":     `{"schema":2,"agents":{}}`,
		"sin agents":       `{"schema":1}`,
		"agents lista":     `{"schema":1,"agents":[]}`,
		"modelo inválido":  `{"schema":1,"agents":{"riesgo":{"model":"bad model","thinking":"high"}}}`,
		"sin proveedor":    `{"schema":1,"agents":{"riesgo":{"model":"gpt-6.2-sol","thinking":"high"}}}`,
		"esfuerzo raro":    `{"schema":1,"agents":{"riesgo":{"model":"a/b","thinking":"altísimo"}}}`,
		"claude minimal":   `{"schema":1,"agents":{},"claude":{"effort":"minimal"}}`,
		"claude sin nivel": `{"schema":1,"agents":{},"claude":{}}`,
	} {
		path := filepath.Join(t.TempDir(), "models.json")
		os.WriteFile(path, []byte(content), 0o600)
		if _, err := Read(path); err == nil || !strings.Contains(err.Error(), "models.json inválido") {
			t.Fatalf("%s: err = %v", name, err)
		}
	}
	// El error dice qué uso falla, como en el panel del launcher.
	path := filepath.Join(t.TempDir(), "models.json")
	os.WriteFile(path, []byte(`{"schema":1,"agents":{"riesgo":{"model":"bad model","thinking":"high"}}}`), 0o600)
	if _, err := Read(path); err == nil || err.Error() != "models.json inválido: riesgo" {
		t.Fatalf("err = %v", err)
	}
	os.WriteFile(path, []byte(`{"schema":1,"agents":{},"claude":{"effort":"off"}}`), 0o600)
	if _, err := Read(path); err == nil || err.Error() != "models.json inválido: claude" {
		t.Fatalf("err = %v", err)
	}
}

func TestPathFollowsTheChannel(t *testing.T) {
	home := t.TempDir()
	t.Setenv("N_EIN_HOME", home)
	t.Setenv("N_EIN_MODELS_FILE", "")
	if path, err := Path("preview"); err != nil || path != filepath.Join(home, "preview", "models.json") {
		t.Fatalf("path = %q, err = %v", path, err)
	}
	t.Setenv("N_EIN_MODELS_FILE", "/otro/sitio.json")
	if path, _ := Path("preview"); path != "/otro/sitio.json" {
		t.Fatalf("path = %q", path)
	}
}

// El fichero con perfiles que comparten los tests de Go y de Pi (tests/models.ts).
const sharedProfiles = "../../../tests/fixtures/models-profiles.json"

var (
	fable  = Choice{Model: "claude-bridge/claude-fable-5-2", Thinking: "medium"}
	fableH = Choice{Model: "claude-bridge/claude-fable-5-2", Thinking: "high"}
	solH   = Choice{Model: "openai-codex/gpt-6.2-sol", Thinking: "high"}
)

func TestReadsProfiles(t *testing.T) {
	saved, err := Read(sharedProfiles)
	want := Saved{
		Agents:  map[string]Choice{"principal": fable, "riesgo": fableH},
		Profile: "todo claude",
		Profiles: map[string]map[string]Choice{
			"todo claude": {"principal": fable, "riesgo": fableH},
			"chatgpt":     {"principal": solH},
		},
	}
	if err != nil || !reflect.DeepEqual(saved, want) {
		t.Fatalf("saved = %+v, err = %v", saved, err)
	}
}

func TestProfilesInTheFileAreChecked(t *testing.T) {
	for name, content := range map[string]string{
		"perfil con modelo inválido": `{"schema":1,"agents":{},"profiles":{"a":{"riesgo":{"model":"bad model","thinking":"high"}}}}`,
		"profiles lista":             `{"schema":1,"agents":{},"profiles":[]}`,
		"activo que no existe":       `{"schema":1,"agents":{},"profile":"a","profiles":{}}`,
		"activo que no es texto":     `{"schema":1,"agents":{},"profile":3}`,
		"nombre inválido":            `{"schema":1,"agents":{},"profiles":{"a/b":{}}}`,
	} {
		path := filepath.Join(t.TempDir(), "models.json")
		os.WriteFile(path, []byte(content), 0o600)
		if _, err := Read(path); err == nil || !strings.Contains(err.Error(), "models.json inválido") {
			t.Fatalf("%s: err = %v", name, err)
		}
	}
	// Una versión sin perfiles cambió la tabla con un perfil activo: manda la tabla.
	path := filepath.Join(t.TempDir(), "models.json")
	os.WriteFile(path, []byte(`{"schema":1,"agents":{"riesgo":{"model":"a/b","thinking":"low"}},"profile":"p","profiles":{"p":{"riesgo":{"model":"c/d","thinking":"high"}}}}`), 0o600)
	saved, err := Read(path)
	if err != nil || saved.Agents["riesgo"].Model != "a/b" {
		t.Fatalf("saved = %+v, err = %v", saved, err)
	}
}
