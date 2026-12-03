package reviewer

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// fakeHerdr escribe un `herdr` que anota cada llamada (un argumento por corchete) y responde
// lo que dicen sus archivos: pestañas, agente y fallos.
func fakeHerdr(t *testing.T, tabs, agent string) (Herdr, func() []string) {
	t.Helper()
	dir := t.TempDir()
	log := filepath.Join(dir, "calls.log")
	write := func(name, content string) {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("tabs.json", `{"result":{"type":"tab_list","tabs":`+tabs+`}}`)
	write("agent.json", `{"result":{"type":"agent_info","agent":`+agent+`}}`)
	script := `#!/bin/sh
for a in "$@"; do printf '[%s]' "$a"; done >> "` + log + `"
echo >> "` + log + `"
dir="` + dir + `"
[ -f "$dir/fail-$1-$2" ] && { cat "$dir/fail-$1-$2" >&2; exit 1; }
case "$1 $2" in
  "tab list") cat "$dir/tabs.json" ;;
  "tab create") echo '{"result":{"type":"tab_created","tab":{"tab_id":"w1:t9","label":"x"},"root_pane":{"pane_id":"w1:p9"}}}' ;;
  "agent get") cat "$dir/agent.json" ;;
  *) echo '{"result":{}}' ;;
esac
`
	write("herdr", script)
	if err := os.Chmod(filepath.Join(dir, "herdr"), 0o755); err != nil {
		t.Fatal(err)
	}
	calls := func() []string {
		data, _ := os.ReadFile(log)
		return strings.Split(strings.TrimSpace(string(data)), "\n")
	}
	return Herdr{Bin: filepath.Join(dir, "herdr"), Workspace: "w1", Pane: "w1:p1", Tab: "w1:t1"}, calls
}

func failHerdr(t *testing.T, h Herdr, verb, message string) {
	t.Helper()
	path := filepath.Join(filepath.Dir(h.Bin), "fail-"+strings.ReplaceAll(verb, " ", "-"))
	if err := os.WriteFile(path, []byte(`{"error":{"code":"x","message":"`+message+`"}}`), 0o644); err != nil {
		t.Fatal(err)
	}
}

var demo = Found{Session: ptr("s1"), Name: "feat/clip", Repo: "/repo/demo"}

func launch() Launch {
	return Launch{Launcher: "/pkg/bin/n-ein", PackageRoot: "/pkg", Env: []string{"N_EIN_CHANNEL=preview"}}
}

func TestOpensANewHerdrTabThatRunsTheLauncherAndRemembersTheAgent(t *testing.T) {
	h, calls := fakeHerdr(t, `[{"tab_id":"w1:t1","label":"n_ein"}]`, `null`)
	origins := filepath.Join(t.TempDir(), "previewer", "herdr-origins.json")
	message := OpenElsewhere(h, true, demo, launch(), origins)
	if message != "// 003 REVISOR · abierto en la pestaña «revisor · demo/feat/clip» de Herdr" {
		t.Fatalf("mensaje: %q", message)
	}
	got := calls()
	want := []string{
		"[tab][list][--workspace][w1]",
		"[tab][create][--workspace][w1][--cwd][/repo/demo][--label][revisor · demo/feat/clip][--focus][--env][N_EIN_CHANNEL=preview]",
		"[pane][run][w1:p9][exec '/pkg/bin/n-ein' --root '/pkg' --project '/repo/demo' previewer]",
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("llamadas a herdr:\n%s", strings.Join(got, "\n"))
	}
	origin, ok := ReadOrigin(origins, "/repo/demo#feat/clip")
	if !ok || origin.Pane != "w1:p1" || origin.Tab != "w1:t1" {
		t.Fatalf("el agente que pidió la revisión queda apuntado: %+v %v", origin, ok)
	}
	if info, err := os.Stat(origins); err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("registro privado: %v %v", info, err)
	}
}

func TestFocusesTheTabThatAlreadyShowsTheBranch(t *testing.T) {
	h, calls := fakeHerdr(t, `[{"tab_id":"w1:t4","label":"revisor · demo/feat/clip"}]`, `null`)
	h.Pane, h.Tab = "w1:p7", "w1:t7"
	origins := filepath.Join(t.TempDir(), "herdr-origins.json")
	if err := RecordOrigin(origins, "/repo/demo#feat/clip", Origin{Pane: "w1:p1", Tab: "w1:t1"}); err != nil {
		t.Fatal(err)
	}
	message := OpenElsewhere(h, true, demo, launch(), origins)
	if message != "// 003 REVISOR · enfocada la pestaña «revisor · demo/feat/clip» de Herdr" {
		t.Fatalf("mensaje: %q", message)
	}
	if got := calls(); len(got) != 2 || got[1] != "[tab][focus][w1:t4]" {
		t.Fatalf("no se abre otra pestaña: %v", got)
	}
	if origin, _ := ReadOrigin(origins, "/repo/demo#feat/clip"); origin.Pane != "w1:p7" {
		t.Fatalf("una pestaña reutilizada responde al último agente que la pidió: %+v", origin)
	}
}

func TestOutsideHerdrItSaysWhatToType(t *testing.T) {
	message := OpenElsewhere(Herdr{}, false, demo, Launch{Chain: "serie"}, "")
	if message != "// 003 REVISOR · ábrelo en una terminal: nein --project '/repo/demo' previewer --chain serie" {
		t.Fatalf("mensaje: %q", message)
	}
}

func TestAPathThatCannotBeQuotedOrAHerdrFailureFallsBackToTheCommand(t *testing.T) {
	h, calls := fakeHerdr(t, `[]`, `null`)
	odd := Found{Session: ptr("s1"), Name: "feat/x", Repo: "/repo/it's"}
	message := OpenElsewhere(h, true, odd, launch(), filepath.Join(t.TempDir(), "o.json"))
	if !strings.Contains(message, "ábrelo en una terminal") || !strings.Contains(message, "no se puede pasar con seguridad") {
		t.Fatalf("una comilla en la ruta no se arriesga: %q", message)
	}
	for _, call := range calls() {
		if strings.HasPrefix(call, "[tab][create]") || strings.HasPrefix(call, "[pane][run]") {
			t.Fatalf("no se ejecuta nada con una ruta dudosa: %v", calls())
		}
	}
	h, _ = fakeHerdr(t, `[]`, `null`)
	failHerdr(t, h, "tab create", "workspace w1 not found")
	message = OpenElsewhere(h, true, demo, launch(), filepath.Join(t.TempDir(), "o.json"))
	if !strings.HasSuffix(message, "▏ Herdr no la abrió: workspace w1 not found") || !strings.Contains(message, "nein --project '/repo/demo' previewer") {
		t.Fatalf("si Herdr falla se dice por qué y qué escribir: %q", message)
	}
}

func TestDetectHerdrNeedsItsEnvironmentAndItsCLI(t *testing.T) {
	env := map[string]string{"HERDR_ENV": "1", "HERDR_WORKSPACE_ID": "w1", "HERDR_PANE_ID": "w1:p1", "HERDR_TAB_ID": "w1:t1"}
	get := func(key string) string { return env[key] }
	found := func(string) (string, error) { return "/bin/herdr", nil }
	if h, ok := DetectHerdr(get, found); !ok || h.Pane != "w1:p1" || h.Bin != "/bin/herdr" {
		t.Fatalf("dentro de Herdr: %+v %v", h, ok)
	}
	if _, ok := DetectHerdr(get, func(string) (string, error) { return "", os.ErrNotExist }); ok {
		t.Fatal("sin su CLI no se usa Herdr")
	}
	env["HERDR_ENV"] = ""
	if _, ok := DetectHerdr(get, found); ok {
		t.Fatal("fuera de Herdr no se toca ninguna pestaña")
	}
}
