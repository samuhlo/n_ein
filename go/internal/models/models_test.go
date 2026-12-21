package models

import (
	"encoding/json"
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

func decoded(t *testing.T, path string) any {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var value any
	if err := json.Unmarshal(data, &value); err != nil {
		t.Fatalf("%s: %v\n%s", path, err, data)
	}
	return value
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

func TestWritesWhatPiReads(t *testing.T) {
	path := filepath.Join(t.TempDir(), "canal", "models.json")
	err := Update(path, func(saved *Saved) {
		saved.Agents["principal"] = sharedSaved.Agents["principal"]
		saved.Agents["riesgo"] = sharedSaved.Agents["riesgo"]
		saved.Claude = "max"
	})
	if err != nil {
		t.Fatal(err)
	}
	if got, want := decoded(t, path), decoded(t, shared); !reflect.DeepEqual(got, want) {
		t.Fatalf("escrito = %v\nquiero  = %v", got, want)
	}
	data, _ := os.ReadFile(path)
	if !strings.HasSuffix(string(data), "}\n") || !strings.Contains(string(data), "\n  \"agents\": {\n") {
		t.Fatalf("formato = %q", data)
	}
	// Solo lo lee su dueño, como el que escribe Pi.
	if info, _ := os.Stat(path); info.Mode().Perm() != 0o600 {
		t.Fatalf("permisos = %v", info.Mode().Perm())
	}
	if info, _ := os.Stat(filepath.Dir(path)); info.Mode().Perm() != 0o700 {
		t.Fatalf("permisos de la carpeta = %v", info.Mode().Perm())
	}
	if left, _ := filepath.Glob(filepath.Join(filepath.Dir(path), "*.tmp")); len(left) != 0 {
		t.Fatalf("temporales = %v", left)
	}
}

func TestUpdateTouchesOnlyWhatChanges(t *testing.T) {
	path := filepath.Join(t.TempDir(), "models.json")
	// Un uso que esta versión no conoce y una clave nueva del fichero sobreviven a guardar.
	os.WriteFile(path, []byte(`{"schema":1,"agents":{"riesgo":{"model":"a/b","thinking":"high"},"futuro":{"model":"c/d","thinking":"low"}},"claude":{"effort":"low"},"nuevo":{"x":[1,2]}}`), 0o644)
	err := Update(path, func(saved *Saved) {
		delete(saved.Agents, "riesgo")
		saved.Agents["abierto"] = Choice{Model: "e/f", Thinking: "max"}
		saved.Claude = ""
	})
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]any{
		"schema": 1.0,
		"agents": map[string]any{
			"futuro":  map[string]any{"model": "c/d", "thinking": "low"},
			"abierto": map[string]any{"model": "e/f", "thinking": "max"},
		},
		"nuevo": map[string]any{"x": []any{1.0, 2.0}},
	}
	if got := decoded(t, path); !reflect.DeepEqual(got, want) {
		t.Fatalf("escrito = %v", got)
	}
	// Guardar deja el fichero privado aunque no lo fuera.
	if info, _ := os.Stat(path); info.Mode().Perm() != 0o600 {
		t.Fatalf("permisos = %v", info.Mode().Perm())
	}
}

func TestUpdateWritesNothingWhenThereIsNothingToSay(t *testing.T) {
	path := filepath.Join(t.TempDir(), "canal", "models.json")
	// Volver al paquete sin ajustes guardados no crea el fichero ni su carpeta.
	if err := Update(path, func(saved *Saved) { delete(saved.Agents, "riesgo"); saved.Claude = "" }); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Dir(path)); !os.IsNotExist(err) {
		t.Fatalf("la carpeta existe: %v", err)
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
		// Un fichero que no se entiende no se pisa.
		if err := Update(path, func(saved *Saved) { saved.Claude = "max" }); err == nil {
			t.Fatalf("%s: guardó sobre un fichero inválido", name)
		}
		if data, _ := os.ReadFile(path); string(data) != content {
			t.Fatalf("%s: el fichero cambió: %s", name, data)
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

func TestRefusesToSaveAnInvalidChoice(t *testing.T) {
	path := filepath.Join(t.TempDir(), "models.json")
	os.WriteFile(path, []byte(`{"schema":1,"agents":{}}`), 0o600)
	for name, change := range map[string]func(*Saved){
		"modelo":  func(saved *Saved) { saved.Agents["riesgo"] = Choice{Model: "sin-proveedor", Thinking: "high"} },
		"nivel":   func(saved *Saved) { saved.Agents["riesgo"] = Choice{Model: "a/b", Thinking: ""} },
		"claude":  func(saved *Saved) { saved.Claude = "minimal" },
		"espacio": func(saved *Saved) { saved.Agents["riesgo"] = Choice{Model: "a/b c", Thinking: "high"} },
	} {
		if err := Update(path, change); err == nil {
			t.Fatalf("%s: se guardó", name)
		}
		if data, _ := os.ReadFile(path); string(data) != `{"schema":1,"agents":{}}` {
			t.Fatalf("%s: el fichero cambió: %s", name, data)
		}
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

func TestDefaultsComeFromThePackage(t *testing.T) {
	root := t.TempDir()
	os.WriteFile(filepath.Join(root, "runtime.json"), []byte(`{"schema":1,"pi":{"version":"1.7.0","model":"nein/auto","thinking":"medium"},"routing":{"mecanico":{"model":"a/luna","thinking":"high"},"riesgo":{"model":"a/sol","thinking":"high"}}}`), 0o644)
	defaults, err := Defaults(root)
	want := map[string]Choice{"principal": {"nein/auto", "medium"}, "mecanico": {"a/luna", "high"}, "riesgo": {"a/sol", "high"}}
	if err != nil || !reflect.DeepEqual(defaults, want) {
		t.Fatalf("defaults = %v, err = %v", defaults, err)
	}
	if _, err := Defaults(t.TempDir()); err == nil {
		t.Fatal("sin runtime.json no hay valores del paquete")
	}
	// Los del repositorio: lo que de verdad enseñará el panel.
	real, err := Defaults("../../..")
	if err != nil || real["principal"].Model != "nein/auto" || len(real) != 5 {
		t.Fatalf("defaults = %v, err = %v", real, err)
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
	if got := saved.ProfileNames(); !reflect.DeepEqual(got, []string{"chatgpt", "todo claude"}) {
		t.Fatalf("nombres = %v", got)
	}
}

func TestWritesProfilesAsPiReadsThem(t *testing.T) {
	path := filepath.Join(t.TempDir(), "models.json")
	steps := []func(*Saved) error{
		// Lo que hay se guarda con un nombre, y ese perfil queda activo.
		func(saved *Saved) error { saved.Agents["principal"] = solH; return saved.SaveAs("chatgpt") },
		func(saved *Saved) error {
			saved.Agents = map[string]Choice{"principal": fable}
			return saved.SaveAs("todo claude")
		},
		// Con un perfil activo, un cambio en la tabla se guarda en ese perfil.
		func(saved *Saved) error { saved.Agents["riesgo"] = fableH; return nil },
	}
	for i, step := range steps {
		var failed error
		if err := Update(path, func(saved *Saved) { failed = step(saved) }); err != nil || failed != nil {
			t.Fatalf("paso %d: %v, %v", i, err, failed)
		}
	}
	if got, want := decoded(t, path), decoded(t, sharedProfiles); !reflect.DeepEqual(got, want) {
		t.Fatalf("escrito = %v\nquiero  = %v", got, want)
	}
}

func TestActivateRenameAndDeleteProfiles(t *testing.T) {
	path := filepath.Join(t.TempDir(), "models.json")
	data, _ := os.ReadFile(sharedProfiles)
	os.WriteFile(path, data, 0o600)
	update := func(change func(*Saved) error) Saved {
		t.Helper()
		var failed error
		if err := Update(path, func(saved *Saved) { failed = change(saved) }); err != nil || failed != nil {
			t.Fatalf("%v, %v", err, failed)
		}
		saved, err := Read(path)
		if err != nil {
			t.Fatal(err)
		}
		return saved
	}
	// Activar cambia la tabla efectiva, la que leen el enrutador y el revisor, y no toca el otro perfil.
	saved := update(func(saved *Saved) error { return saved.Activate("chatgpt") })
	if saved.Profile != "chatgpt" || !reflect.DeepEqual(saved.Agents, map[string]Choice{"principal": solH}) ||
		!reflect.DeepEqual(saved.Profiles["todo claude"], map[string]Choice{"principal": fable, "riesgo": fableH}) {
		t.Fatalf("saved = %+v", saved)
	}
	saved = update(func(saved *Saved) error { return saved.Rename("chatgpt", "gpt") })
	if saved.Profile != "gpt" || !reflect.DeepEqual(saved.ProfileNames(), []string{"gpt", "todo claude"}) {
		t.Fatalf("saved = %+v", saved)
	}
	// Borrar el activo conserva la tabla: deja de tener nombre, no de valer.
	saved = update(func(saved *Saved) error { return saved.Delete("gpt") })
	if saved.Profile != "" || !reflect.DeepEqual(saved.Agents, map[string]Choice{"principal": solH}) || len(saved.Profiles) != 1 {
		t.Fatalf("saved = %+v", saved)
	}
	// El paquete es el perfil sin nombre ni ajustes.
	saved = update(func(saved *Saved) error { return saved.Activate("todo claude") })
	saved = update(func(saved *Saved) error { return saved.Activate("") })
	if saved.Profile != "" || len(saved.Agents) != 0 || len(saved.Profiles["todo claude"]) != 2 {
		t.Fatalf("saved = %+v", saved)
	}
	// Sin perfiles ni activo, el fichero vuelve a ser el de antes de los perfiles.
	update(func(saved *Saved) error { return saved.Delete("todo claude") })
	if got := decoded(t, path); !reflect.DeepEqual(got, map[string]any{"schema": 1.0, "agents": map[string]any{}}) {
		t.Fatalf("escrito = %v", got)
	}
}

func TestRefusesBadProfileOperations(t *testing.T) {
	saved, _ := Read(sharedProfiles)
	for name, err := range map[string]error{
		"activar uno que no existe": saved.Activate("otro"),
		"nombre vacío":              saved.SaveAs("  "),
		"nombre reservado":          saved.SaveAs("Paquete"),
		"nombre con barra":          saved.SaveAs("a/b"),
		"nombre largo":              saved.SaveAs(strings.Repeat("a", 25)),
		"renombrar sobre otro":      saved.Rename("chatgpt", "todo claude"),
		"renombrar uno ausente":     saved.Rename("otro", "nuevo"),
		"borrar uno ausente":        saved.Delete("otro"),
	} {
		if err == nil {
			t.Fatalf("%s: se aceptó", name)
		}
	}
	if saved.Profile != "todo claude" || len(saved.Profiles) != 2 {
		t.Fatalf("un rechazo cambió lo guardado: %+v", saved)
	}
	if !ValidProfileName("mixto 2") || !ValidProfileName("día-a-día") {
		t.Fatal("rechaza nombres corrientes")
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
	// Una versión sin perfiles cambió la tabla con un perfil activo: manda la tabla, y guardar los iguala.
	path := filepath.Join(t.TempDir(), "models.json")
	os.WriteFile(path, []byte(`{"schema":1,"agents":{"riesgo":{"model":"a/b","thinking":"low"}},"profile":"p","profiles":{"p":{"riesgo":{"model":"c/d","thinking":"high"}}}}`), 0o600)
	saved, err := Read(path)
	if err != nil || saved.Agents["riesgo"].Model != "a/b" {
		t.Fatalf("saved = %+v, err = %v", saved, err)
	}
	if err := Update(path, func(saved *Saved) { saved.Claude = "max" }); err != nil {
		t.Fatal(err)
	}
	if saved, _ = Read(path); saved.Profiles["p"]["riesgo"].Model != "a/b" {
		t.Fatalf("saved = %+v", saved)
	}
}
