package reviewer

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type fakeNotifier struct{ calls []string }

func (n *fakeNotifier) Notify(title, body string) error {
	n.calls = append(n.calls, title+" · "+body)
	return nil
}

func TestRunningReviewShowsElapsedTimeAndWhatTheReviewerIsDoing(t *testing.T) {
	view := sampleView()
	view.Latest = &Latest{ID: "r3", Status: "running", Started: "2026-12-03T10:00:00Z"}
	m, _ := open(t, view)
	m.now = func() time.Time { return time.Date(2026, 12, 3, 10, 3, 12, 0, time.UTC) }
	next, _ := m.Update(progressMsg{progress: Progress{Status: "running", Started: "2026-12-03T10:00:00Z", Activity: ptr("bash · bun test tests/clip.test.ts")}})
	m = next.(Model)
	if shown := screen(m); !strings.Contains(shown, "▸ revisando · 3 min 12 s · bash · bun test tests/clip.test.ts") {
		t.Fatalf("la revisión en curso dice cuánto lleva y qué hace:\n%s", shown)
	}
}

func TestCopyTakesWhatIsUsefulToPaste(t *testing.T) {
	m, _ := open(t, sampleView())
	if m = press(m, "y"); m.message != "copiado si tu terminal lo permite: bash p.sh" {
		t.Fatalf("de un hallazgo se copia su sonda: %q", m.message)
	}
	m = press(m, "c", "y")
	if m.message != "copiado si tu terminal lo permite: text.ts:2" {
		t.Fatalf("de una fila del diff, ruta y línea: %q", m.message)
	}
}

func gitRepo(t *testing.T) (string, string) {
	t.Helper()
	repo := t.TempDir()
	run := func(args ...string) string {
		out, err := exec.Command("git", append([]string{"-C", repo}, args...)...).CombinedOutput()
		if err != nil {
			t.Fatalf("git %v: %v %s", args, err, out)
		}
		return strings.TrimSpace(string(out))
	}
	run("init", "-q", "-b", "main")
	run("config", "user.email", "t@l")
	run("config", "user.name", "T")
	if err := os.WriteFile(filepath.Join(repo, "text.ts"), []byte("a\nb\nc\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	run("add", ".")
	run("commit", "-qm", "x")
	return repo, run("rev-parse", "HEAD")
}

func TestEditorOpensTheCitedLineAndWarnsWhenTheFileChanged(t *testing.T) {
	repo, head := gitRepo(t)
	view := sampleView()
	view.Session.Repo, view.Run.HeadSHA = repo, head
	view.Findings[0].Citations[0].SHA = head
	m, _ := open(t, view)
	target, ok := m.editTarget()
	if !ok || target.path != filepath.Join(repo, "text.ts") || target.line != 2 || target.warn != "" {
		t.Fatalf("la cita abre su archivo en su línea: %+v %v", target, ok)
	}
	t.Setenv("VISUAL", "nvim -u NONE")
	if args := editorCommand(target).Args; strings.Join(args, " ") != "nvim -u NONE +2 "+filepath.Join(repo, "text.ts") {
		t.Fatalf("orden del editor: %v", args)
	}
	if err := os.WriteFile(filepath.Join(repo, "text.ts"), []byte("a\nnueva\nb\nc\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if target, _ := m.editTarget(); target.warn != "el archivo cambió desde la revisión: la línea puede no coincidir" {
		t.Fatalf("si el archivo cambió se avisa: %+v", target)
	}
	m = press(m, "tab", "j", "j", "j")
	if target, _ := m.editTarget(); target.line != 1 || focused(t, m) != "row:0:2" {
		t.Fatalf("una línea retirada abre en la anterior que sigue: %+v %s", target, focused(t, m))
	}
	view.Findings[0].Citations[0].SHA = strings.Repeat("a", 40)
	m, _ = open(t, view)
	if target, _ := m.editTarget(); target.warn != "la cita es de aaaaaaa: la línea puede no coincidir" {
		t.Fatalf("una cita de otro SHA se avisa: %+v", target)
	}
}

// fakeReviewer escribe un bin/n-ein-previewer que anota su llamada y termina como se le pida.
func fakeReviewer(t *testing.T, script string) (string, string) {
	t.Helper()
	root := t.TempDir()
	log := filepath.Join(root, "calls.log")
	if err := os.MkdirAll(filepath.Join(root, "bin"), 0o755); err != nil {
		t.Fatal(err)
	}
	body := "#!/bin/sh\nprintf '%s ' \"$@\" > \"" + log + "\"\n" + script
	if err := os.WriteFile(filepath.Join(root, "bin", "n-ein-previewer"), []byte(body), 0o755); err != nil {
		t.Fatal(err)
	}
	return root, log
}

func TestReviewAgainAsksFirstRunsInTheBackgroundAndNotifies(t *testing.T) {
	repo := t.TempDir()
	root, log := fakeReviewer(t, "exit 0\n")
	view := sampleView()
	view.Session.Repo = repo
	m, client := open(t, view)
	notes := &fakeNotifier{}
	m.packageRoot, m.notify = root, notes
	m = press(m, "R")
	if !m.reviewAsk || !strings.Contains(screen(m), "¿vuelvo a revisar la rama? cuesta una ejecución del modelo y unos minutos · s/n") {
		t.Fatalf("R pregunta antes de gastar modelo:\n%s", screen(m))
	}
	calls := len(client.calls)
	m = press(m, "s")
	data, _ := os.ReadFile(log)
	if strings.TrimSpace(string(data)) != "review --no-open --json --project "+repo {
		t.Fatalf("lanza la revisión del paquete sobre el repositorio: %q", data)
	}
	if m.job != nil || m.message != "revisión terminada" || len(notes.calls) != 1 || notes.calls[0] != "revisión terminada · feat/clip" {
		t.Fatalf("al acabar avisa y relee: %q %v", m.message, notes.calls)
	}
	if client.calls[len(client.calls)-1] != "view:" || len(client.calls) == calls {
		t.Fatalf("la vista se relee: %v", client.calls)
	}
}

func TestReviewAgainOnlyWhereItMakesSense(t *testing.T) {
	root, _ := fakeReviewer(t, "echo '[ERR] :: REVIEW_FAIL :: reason: cuota agotada' >&2\nexit 1\n")
	view := sampleView()
	view.Session.Repo = t.TempDir()
	m, client := open(t, view)
	m.packageRoot = root
	if m = press(m, "R", "n"); m.message != "no se ha enviado nada" || m.job != nil {
		t.Fatalf("n no revisa: %q", m.message)
	}
	if m = press(m, "R", "s"); m.message != "la revisión no terminó: [ERR] :: REVIEW_FAIL :: reason: cuota agotada" {
		t.Fatalf("un fallo se explica con su motivo: %q", m.message)
	}
	client.found = &Found{Session: ptr("otra"), Name: "main"}
	if m = press(m, "R"); m.reviewAsk || m.message != "la rama activa es main: revísala desde n_ein" {
		t.Fatalf("no revisa otra rama por la puerta de atrás: %q", m.message)
	}
	running := sampleView()
	running.Latest = &Latest{ID: "r3", Status: "running"}
	m, _ = open(t, running)
	m.packageRoot = root
	if m = press(m, "R"); m.message != "ya hay una revisión en curso" {
		t.Fatalf("una a la vez: %q", m.message)
	}
	chained := sampleView()
	chained.Chain = &Chain{Name: "serie"}
	m, _ = open(t, chained)
	m.packageRoot = root
	if m = press(m, "R"); m.message != "una cadena se revisa desde n_ein con su manifiesto" {
		t.Fatalf("las cadenas tienen su camino: %q", m.message)
	}
}

func TestQuittingCancelsABackgroundReview(t *testing.T) {
	dir := t.TempDir()
	marker, ready := filepath.Join(dir, "cancelada"), filepath.Join(dir, "lista")
	root, _ := fakeReviewer(t, "trap 'echo si > \""+marker+"\"; exit 130' TERM\ntouch \""+ready+"\"\nwhile :; do sleep 0.1; done\n")
	job, err := startReview(root, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	// El script avisa cuando ya atiende la señal: arrancar un script en macOS puede tardar.
	for deadline := time.Now().Add(10 * time.Second); ; time.Sleep(20 * time.Millisecond) {
		if _, err := os.Stat(ready); err == nil {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("la revisión de prueba no arrancó")
		}
	}
	if !job.Stop(5 * time.Second) {
		t.Fatal("una revisión en marcha se para")
	}
	if data, _ := os.ReadFile(marker); strings.TrimSpace(string(data)) != "si" {
		t.Fatalf("recibe SIGTERM, que el motor trata como cancelar: %v", job.err)
	}
	if job.Stop(time.Second) {
		t.Fatal("parar una terminada no hace nada")
	}
}
