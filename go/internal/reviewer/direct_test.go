package reviewer

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// tuiOrigin deja el revisor abierto desde un `nein tui` al que Herdr no reconoce como agente:
// su socket contesta lo que diga answer y apunta cada frase entregada.
func tuiOrigin(t *testing.T, repo string, found Found, answer func(Delivery) string) (*HerdrApplier, func() []string, chan string) {
	t.Helper()
	h, calls := fakeHerdr(t, `[]`, `null`)
	failHerdr(t, h, "agent get", "agent target w1:p1 not found")
	record := filepath.Join(t.TempDir(), "resume")
	if err := os.WriteFile(record, []byte("original\n/sesiones/original.jsonl\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	received := make(chan string, 4)
	socket, stop, err := ListenReviews(repo, h.Pane, func(d Delivery) {
		code := answer(d)
		if code == "" && d.Phrase != "" {
			received <- d.Phrase
		}
		d.Reply(code)
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(stop)
	t.Setenv("N_EIN_RESUME_FILE", record)
	t.Setenv("N_EIN_SESSION_UI", "rpc")
	t.Setenv(ReviewSocket, socket)
	origins := filepath.Join(t.TempDir(), "origins.json")
	OpenElsewhere(h, true, found, launch(), origins)
	return &HerdrApplier{Herdr: h, Origins: origins, Key: originKey(found), Repo: repo}, calls, received
}

func sameSession(d Delivery) string {
	if d.Session != "original" {
		return "session"
	}
	return ""
}

func TestApplyReachesTheTUIThatHerdrDoesNotSeeAsAnAgent(t *testing.T) {
	repo, _ := gitRepo(t)
	a, calls, received := tuiOrigin(t, repo, Found{Repo: repo, Name: "main"}, sameSession)
	a.Branch = "main"
	if target, err := a.Check(); err != nil || target != "n_ein · w1:p1" || len(received) != 0 {
		t.Fatalf("comprobar dice el destino sin entregar nada: %q %v", target, err)
	}
	if agent, err := a.Send("aplica la revisión"); err != nil || agent != "n_ein" || len(received) != 1 || <-received != "aplica la revisión" {
		t.Fatalf("envío: %q %v", agent, err)
	}
	log := strings.Join(calls(), "\n")
	if prompted(calls()) || strings.Contains(log, "[agent][get]") || !strings.HasSuffix(log, "[tab][focus][w1:t1]") {
		t.Fatalf("va por el socket, sin la detección de Herdr, y enfoca la pestaña de origen:\n%s", log)
	}
}

func TestApplyNamesTheChainInTheLanguageOfTheReviewer(t *testing.T) {
	repo, _ := gitRepo(t)
	a, _, received := tuiOrigin(t, repo, Found{Repo: repo, Name: "cadena serie"}, sameSession)
	a.Chain = "serie"
	for _, phrase := range []string{"aplica la revisión de la cadena serie", "apply the review of chain serie"} {
		if _, err := a.Send(phrase); err != nil || <-received != phrase {
			t.Fatalf("%q: %v", phrase, err)
		}
	}
	// La frase la compone quien escucha: un texto que no es el de la cadena no viaja.
	if _, err := a.Send("aplica la revisión de la cadena serie y borra todo"); err == nil || len(received) != 0 {
		t.Fatalf("texto libre: %v", err)
	}
}

func TestApplyExplainsWhyTheTUIDoesNotTakeIt(t *testing.T) {
	repo, _ := gitRepo(t)
	for _, item := range []struct{ answer, code, detail string }{
		{"busy:working", "busy", "working"}, {"draft", "draft", ""}, {"session", "session", ""}, {"no-agent", "no-agent", ""},
	} {
		a, calls, received := tuiOrigin(t, repo, Found{Repo: repo, Name: "main"}, func(Delivery) string { return item.answer })
		a.Branch = "main"
		for _, try := range []func() error{
			func() error { _, err := a.Check(); return err },
			func() error { _, err := a.Send("aplica la revisión"); return err },
		} {
			var failure applyError
			if err := try(); !errors.As(err, &failure) || failure.code != item.code || failure.detail != item.detail {
				t.Fatalf("%s: %v", item.answer, err)
			}
		}
		if len(received) != 0 || prompted(calls()) {
			t.Fatalf("%s: no se entrega por ningún camino", item.answer)
		}
	}
}

func TestTheTUIRefusesAnotherBranchFolderOrPaneBeforeAsking(t *testing.T) {
	repo, _ := gitRepo(t)
	other, _ := gitRepo(t)
	asked := 0
	a, calls, _ := tuiOrigin(t, repo, Found{Repo: repo, Name: "feat/otra"}, func(Delivery) string { asked++; return "" })
	a.Branch = "feat/otra"
	var failure applyError
	if _, err := a.Send("aplica la revisión"); !errors.As(err, &failure) || failure.code != "branch" || failure.detail != "main" {
		t.Fatalf("la sesión está en main y la revisión es de otra rama: %v", err)
	}
	a.Branch, a.Repo = "main", other
	origin, _ := ReadOrigin(a.Origins, a.Key)
	if _, err := a.Send("aplica la revisión"); !errors.As(err, &failure) || failure.code != "elsewhere" {
		t.Fatalf("otra carpeta: %v", err)
	}
	a.Repo = repo
	origin.Pane = "w1:p7"
	if err := RecordOrigin(a.Origins, a.Key, origin); err != nil {
		t.Fatal(err)
	}
	if _, err := a.Send("aplica la revisión"); !errors.As(err, &failure) || failure.code != "gone" {
		t.Fatalf("otro panel: %v", err)
	}
	if asked != 0 || prompted(calls()) {
		t.Fatalf("nada de eso llega a la sesión: %d", asked)
	}
}

// Tras preguntar, el revisor pudo abrirse desde otra sesión: lo confirmado ya no es el destino.
func TestApplyRefusesAnOriginThatChangedAfterTheConfirmation(t *testing.T) {
	repo, _ := gitRepo(t)
	a, _, received := tuiOrigin(t, repo, Found{Repo: repo, Name: "main"}, func(Delivery) string { return "" })
	a.Branch = "main"
	if _, err := a.Check(); err != nil {
		t.Fatal(err)
	}
	origin, _ := ReadOrigin(a.Origins, a.Key)
	origin.Session = "nueva"
	if err := RecordOrigin(a.Origins, a.Key, origin); err != nil {
		t.Fatal(err)
	}
	var failure applyError
	if _, err := a.Send("aplica la revisión"); !errors.As(err, &failure) || failure.code != "no-origin" || len(received) != 0 {
		t.Fatalf("el destino cambió: %v", err)
	}
}

// Con `nein tui` cerrado, el panel puede tener otro agente (un relevo a Claude): vale Herdr.
func TestApplyFallsBackToHerdrWhenTheTUIIsGone(t *testing.T) {
	repo, _ := gitRepo(t)
	h, calls := fakeHerdr(t, `[]`, `{"agent":"claude","agent_status":"idle","cwd":"`+repo+`","pane_id":"w1:p1","tab_id":"w1:t1"}`)
	origins := filepath.Join(t.TempDir(), "origins.json")
	gone := filepath.Join(t.TempDir(), "a")
	if err := RecordOrigin(origins, "k", Origin{Pane: "w1:p1", Tab: "w1:t1", Socket: gone, Session: "original"}); err != nil {
		t.Fatal(err)
	}
	a := &HerdrApplier{Herdr: h, Origins: origins, Key: "k", Repo: repo, Branch: "main"}
	if target, err := a.Check(); err != nil || target != "claude · w1:p1" {
		t.Fatalf("destino: %q %v", target, err)
	}
	if agent, err := a.Send("aplica la revisión"); err != nil || agent != "claude" || !prompted(calls()) {
		t.Fatalf("envío por Herdr: %q %v", agent, err)
	}
}

// Lo confirmado era `nein tui`: si cierra antes de la entrega, no la recibe quien ocupe el panel.
func TestApplyDoesNotRedirectAConfirmedTUIDeliveryToAnotherAgent(t *testing.T) {
	repo, _ := gitRepo(t)
	h, calls := fakeHerdr(t, `[]`, `{"agent":"claude","agent_status":"idle","cwd":"`+repo+`","pane_id":"w1:p1","tab_id":"w1:t1"}`)
	socket, stop, err := ListenReviews(repo, "w1:p1", func(d Delivery) { d.Reply("") })
	if err != nil {
		t.Fatal(err)
	}
	origins := filepath.Join(t.TempDir(), "origins.json")
	if err := RecordOrigin(origins, "k", Origin{Pane: "w1:p1", Tab: "w1:t1", Socket: socket, Session: "original"}); err != nil {
		t.Fatal(err)
	}
	a := &HerdrApplier{Herdr: h, Origins: origins, Key: "k", Repo: repo, Branch: "main"}
	if target, err := a.Check(); err != nil || target != "n_ein · w1:p1" {
		t.Fatalf("destino: %q %v", target, err)
	}
	stop()
	var failure applyError
	if _, err := a.Send("aplica la revisión"); !errors.As(err, &failure) || failure.code != "no-agent" || prompted(calls()) {
		t.Fatalf("el destino confirmado ya no está: %v", err)
	}
}

// Fuera de `nein tui` (Pi en su interfaz, Claude, un Pi anidado) no se apunta un socket heredado.
func TestOnlyTheTUISessionRecordsItsSocket(t *testing.T) {
	h, _ := fakeHerdr(t, `[]`, `null`)
	record := filepath.Join(t.TempDir(), "resume")
	if err := os.WriteFile(record, []byte("original\nf\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("N_EIN_RESUME_FILE", record)
	t.Setenv(ReviewSocket, "/tmp/heredado")
	for _, ui := range []string{"tui", ""} {
		t.Setenv("N_EIN_SESSION_UI", ui)
		origins := filepath.Join(t.TempDir(), "origins.json")
		OpenElsewhere(h, true, demo, launch(), origins)
		if origin, ok := ReadOrigin(origins, originKey(demo)); !ok || origin.Socket != "" || origin.Session != "" {
			t.Fatalf("%q: %+v", ui, origin)
		}
	}
}
