package reviewer

// =============================================================================
// [FLOW] ACCIONES DE TERMINAL
// Lo que la web no podía hacer: abrir el editor en la línea citada, copiar al
// portapapeles del portátil por SSH (OSC 52) y volver a revisar la rama sin
// salir. Revisar cuesta modelo y minutos: solo tras confirmar, en segundo
// plano, y se cancela limpiamente si se cierra la TUI.
// =============================================================================

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	"n_ein/internal/tail"
)

// Notifier avisa fuera de la TUI cuando termina una revisión; Herdr lo hace en su barra.
type Notifier interface {
	Notify(title, body string) error
}

// Progress es lo que el revisor está haciendo en una revisión en curso.
type Progress struct {
	Status   string  `json:"status"`
	Started  string  `json:"started"`
	Activity *string `json:"activity"`
}

// ----------------------------------------------------------------------------
// EDITOR
// ----------------------------------------------------------------------------

// editTarget es el archivo y la línea que abriría `o`, con un aviso si ya no coinciden con lo revisado.
type editTarget struct {
	path string
	line int
	warn string
}

func (m Model) editTarget() (editTarget, bool) {
	view, run := m.view, m.view.Run
	if run == nil {
		return editTarget{}, false
	}
	var target editTarget
	var rel string
	switch m.tab {
	case tabFindings:
		f, ok := m.currentFinding()
		if !ok || len(f.Citations) == 0 {
			return editTarget{}, false
		}
		citation := f.Citations[0]
		rel, target.line = citation.Path, citation.Start
		if citation.SHA != run.HeadSHA {
			target.warn = m.w.citedElsewhere(short(citation.SHA))
		}
	case tabChanges:
		it, ok := m.current()
		if !ok || it.file < 0 {
			return editTarget{}, false
		}
		file := view.Files[it.file]
		rel, target.line = file.Path, 1
		// Una línea retirada no existe en el head: se abre en la anterior que sí sigue.
		for r := it.row; r >= 0; r-- {
			if after := file.Rows[r].After; after != nil {
				target.line = *after
				break
			}
		}
	default:
		return editTarget{}, false
	}
	target.path = filepath.Join(view.Session.Repo, rel)
	if target.warn == "" && changedSince(view.Session.Repo, run.HeadSHA, rel) {
		target.warn = m.w.fileChanged
	}
	return target, true
}

// changedSince dice si el archivo del árbol de trabajo ya no es el del head revisado.
func changedSince(repo, head, path string) bool {
	cmd := exec.Command("git", "-C", repo, "diff", "--quiet", head, "--", path)
	err := cmd.Run()
	var exit *exec.ExitError
	return errors.As(err, &exit) && exit.ExitCode() == 1
}

// editorCommand usa VISUAL o EDITOR (con sus argumentos) y `+línea`, que entienden vi, nvim, nano, emacs y hx.
func editorCommand(target editTarget) *exec.Cmd {
	editor := strings.Fields(os.Getenv("VISUAL"))
	if len(editor) == 0 {
		editor = strings.Fields(os.Getenv("EDITOR"))
	}
	if len(editor) == 0 {
		editor = []string{"vi"}
	}
	args := append(editor[1:], fmt.Sprintf("+%d", target.line), target.path)
	return exec.Command(editor[0], args...)
}

// copyText es lo útil para pegar del elemento enfocado.
func (m Model) copyText() string {
	it, ok := m.current()
	if !ok {
		return ""
	}
	switch {
	case it.finding >= 0:
		f := m.view.Findings[it.finding]
		if f.Probe != nil {
			return f.Probe.Command
		}
		if len(f.Citations) > 0 {
			return f.Citations[0].Ref
		}
		return f.Title
	case it.row >= 0:
		file := m.view.Files[it.file]
		row := file.Rows[it.row]
		if row.After != nil {
			return fmt.Sprintf("%s:%d", file.Path, *row.After)
		}
		return file.Path
	case it.file >= 0:
		return m.view.Files[it.file].Path
	case it.step >= 0 && m.view.Run != nil:
		return strings.Join(m.view.Run.Tour[it.step].Files, " ")
	case it.stage >= 0 && m.view.Chain != nil:
		stage := m.view.Chain.Stages[it.stage]
		if stage.PRURL != nil {
			return *stage.PRURL
		}
		return stage.HeadSHA
	}
	return ""
}

// ----------------------------------------------------------------------------
// REVISIÓN EN SEGUNDO PLANO
// ----------------------------------------------------------------------------

// reviewJob es una revisión lanzada desde la TUI; Stop la cancela como ctrl+c en la terminal.
type reviewJob struct {
	cmd      *exec.Cmd
	stderr   *tail.Buffer
	finished chan struct{}
	once     sync.Once
	err      error
}

func startReview(packageRoot, repo string) (*reviewJob, error) {
	cmd := exec.Command(filepath.Join(packageRoot, "bin", "n-ein-previewer"), "review", "--no-open", "--json", "--project", repo)
	cmd.Dir = repo
	job := &reviewJob{cmd: cmd, stderr: &tail.Buffer{Limit: 2048}, finished: make(chan struct{})}
	cmd.Stderr = job.stderr
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	go func() {
		job.err = cmd.Wait()
		close(job.finished)
	}()
	return job, nil
}

// result espera al final y explica un fallo con la última línea de stderr.
func (j *reviewJob) result() error {
	<-j.finished
	if j.err == nil {
		return nil
	}
	lines := strings.Split(strings.TrimSpace(j.stderr.String()), "\n")
	if detail := strings.TrimSpace(lines[len(lines)-1]); detail != "" {
		return errors.New(detail)
	}
	return j.err
}

func (j *reviewJob) running() bool {
	select {
	case <-j.finished:
		return false
	default:
		return true
	}
}

// Stop manda SIGTERM, que el motor trata como cancelar: borra su copia y deja la revisión cancelada.
func (j *reviewJob) Stop(grace time.Duration) bool {
	if !j.running() {
		return false
	}
	j.once.Do(func() { _ = j.cmd.Process.Signal(syscall.SIGTERM) })
	select {
	case <-j.finished:
	case <-time.After(grace):
		_ = j.cmd.Process.Kill()
		<-j.finished
	}
	return true
}

// elapsed es el tiempo desde que empezó la revisión: «3 min 12 s».
func elapsed(started string, now time.Time) string {
	at, err := time.Parse(time.RFC3339Nano, started)
	if err != nil {
		return ""
	}
	minutes, seconds := int(now.Sub(at).Minutes()), int(now.Sub(at).Seconds())%60
	if minutes == 0 {
		return fmt.Sprintf("%d s", seconds)
	}
	return fmt.Sprintf("%d min %d s", minutes, seconds)
}
