package engine

// =============================================================================
// [CHECK] PI REAL
// Arranca el lanzador de n_ein en modo RPC, con el paquete completo y un
// proveedor determinista: sin inferencia. Con -update vuelve a grabar la
// transcripción que reproducen los tests sin Pi; hay que hacerlo al subir Pi.
// =============================================================================

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
)

var update = flag.Bool("update", false, "vuelve a grabar testdata/session.rpc con Pi real")

const transcript = "testdata/session.rpc"

func repoRoot(t *testing.T) string {
	t.Helper()
	_, file, _, _ := runtime.Caller(0)
	return filepath.Join(filepath.Dir(file), "..", "..", "..")
}

// piBinary es el Pi de la versión que fija runtime.json; N_EIN_PI_BIN lo sustituye, como en check.sh.
func piBinary(t *testing.T, repo string) string {
	t.Helper()
	if fixed := os.Getenv("N_EIN_PI_BIN"); fixed != "" {
		return fixed
	}
	data, err := os.ReadFile(filepath.Join(repo, "runtime.json"))
	if err != nil {
		t.Fatal(err)
	}
	var pinned struct {
		Pi struct {
			Version string `json:"version"`
		} `json:"pi"`
	}
	if err := json.Unmarshal(data, &pinned); err != nil {
		t.Fatal(err)
	}
	home := os.Getenv("N_EIN_HOME")
	if home == "" {
		user, err := os.UserHomeDir()
		if err != nil {
			t.Fatal(err)
		}
		home = filepath.Join(user, ".n_ein")
	}
	binary := filepath.Join(home, "runtimes", "pi", pinned.Pi.Version, "bin", "pi")
	if _, err := os.Stat(binary); err != nil {
		t.Skipf("falta el Pi %s gestionado (%s); ./scripts/check.sh lo exige", pinned.Pi.Version, binary)
	}
	return binary
}

type realPi struct {
	*Pi
	area    string
	project string
}

// startReal prepara un proyecto y un hogar de usar y tirar y abre en él la sesión, como
// tests/ordinary-pi.ts: el lanzador real, el Pi real y el enrutador hacia el proveedor de prueba.
func startReal(t *testing.T, tap func(direction byte, line []byte)) realPi {
	t.Helper()
	// Pi trabaja con rutas reales: en macOS el temporal es un enlace.
	area, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return startIn(t, area, tap)
}

// launcher prepara en area lo que el lanzador necesita y devuelve su orden con los argumentos dados.
func launcher(t *testing.T, area string, args ...string) *exec.Cmd {
	t.Helper()
	repo := repoRoot(t)
	binary := piBinary(t, repo)
	project := filepath.Join(area, "project")
	for _, dir := range []string{"victima", "permitida"} {
		if err := os.MkdirAll(filepath.Join(project, dir), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if out, err := exec.Command("git", "-C", project, "init", "-q", "-b", "trabajo").CombinedOutput(); err != nil {
		t.Fatalf("git init: %v\n%s", err, out)
	}
	quote := func(s string) string { return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'" }
	write := func(name, content string, mode os.FileMode) string {
		path := filepath.Join(area, name)
		if err := os.WriteFile(path, []byte(content), mode); err != nil {
			t.Fatal(err)
		}
		return path
	}
	wrapper := write("pi", fmt.Sprintf("#!/bin/sh\nexec %s \"$@\" -e %s\n", quote(binary), quote(filepath.Join(repo, "tests/fixtures/tui-provider.ts"))), 0o755)
	index := write("codegraph", "#!/bin/sh\nprintf '{}\\n'\n", 0o755)
	physical := map[string]string{"model": "tui-test/model", "thinking": "off"}
	models, err := json.Marshal(map[string]any{"schema": 1, "agents": map[string]any{
		"principal": map[string]string{"model": "nein/auto", "thinking": "medium"},
		"mecanico":  physical, "ordinario": physical, "riesgo": physical, "abierto": physical,
	}})
	if err != nil {
		t.Fatal(err)
	}
	// Los reintentos de Pi esperan 2 s por defecto: aquí, lo justo para verlos.
	if err := os.MkdirAll(filepath.Join(area, "home"), 0o755); err != nil {
		t.Fatal(err)
	}
	write("home/settings.json", `{"retry":{"baseDelayMs":20}}`+"\n", 0o644)
	cmd := exec.Command(filepath.Join(repo, "bin/n-ein-dev"), append([]string{"--session-dir", filepath.Join(area, "sessions")}, args...)...)
	cmd.Dir = project
	for _, entry := range os.Environ() {
		if !strings.HasPrefix(entry, "N_EIN_TEAM=") && !strings.HasPrefix(entry, "HERDR_") && !strings.HasPrefix(entry, "N_EIN_MOSHI=") {
			cmd.Env = append(cmd.Env, entry)
		}
	}
	cmd.Env = append(cmd.Env,
		"N_EIN_AGENT_DIR="+filepath.Join(area, "home"),
		"N_EIN_PI_BIN="+wrapper,
		"N_EIN_MODELS_FILE="+write("models.json", string(models), 0o644),
		"N_EIN_PI_EXTENSIONS_FILE="+filepath.Join(area, "pi-extensions"),
		"N_EIN_SYSTEM_TMPDIR="+area,
		"N_EIN_CODEGRAPH_BIN="+index,
		"PI_SKIP_VERSION_CHECK=1",
	)
	return cmd
}

// startIn abre una sesión por RPC en un área ya preparada o por preparar; los argumentos de
// más son los del lanzador, como `--continue`.
func startIn(t *testing.T, area string, tap func(direction byte, line []byte), args ...string) realPi {
	t.Helper()
	project := filepath.Join(area, "project")
	pi, err := start(launcher(t, area, append([]string{"--mode", "rpc"}, args...)...), tap)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = pi.Close() })
	return realPi{Pi: pi, area: area, project: project}
}

func (r realPi) exists(name string) bool {
	_, err := os.Stat(filepath.Join(r.project, name))
	return err == nil
}

// gone comprueba que no queda ningún proceso del grupo que abrió el motor.
func gone(t *testing.T, pi *Pi) {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for {
		err := syscall.Kill(-pi.cmd.Process.Pid, 0)
		if errors.Is(err, syscall.ESRCH) {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("siguen vivos procesos del grupo %d: %v", pi.cmd.Process.Pid, err)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestRealPiRunsTheWholeSession(t *testing.T) {
	var recorded bytes.Buffer
	var lock sync.Mutex
	pi := startReal(t, func(direction byte, line []byte) {
		lock.Lock()
		defer lock.Unlock()
		recorded.WriteByte(direction)
		recorded.WriteByte(' ')
		recorded.Write(bytes.TrimRight(line, "\r\n"))
		recorded.WriteByte('\n')
	})

	branch, notices := "", 0
	session(t, pi, func(step string, events []Event) {
		for _, event := range events {
			switch e := event.(type) {
			case Status:
				if e.Key == "nein-branch" {
					branch = e.Text
				}
			case Notice:
				notices++
			}
		}
		switch step {
		case "rechazo", "pregunta abierta":
			if !pi.exists("victima") {
				t.Fatalf("%s: el comando destructivo se ejecutó sin permiso", step)
			}
		case "permiso":
			if pi.exists("permitida") {
				t.Fatal("permiso: el comando confirmado no se ejecutó")
			}
			if !pi.exists("victima") {
				t.Fatal("permiso: se borró lo que no se había confirmado")
			}
		}
	})
	// La extensión de rama colorea su estado; el motor lo entrega sin secuencias de control.
	if branch != "rama trabajo" {
		t.Fatalf("estado de la rama: %q", branch)
	}
	if notices == 0 {
		t.Fatal("no llegó el aviso del enrutador")
	}

	if err := pi.Close(); err != nil {
		t.Fatalf("cierre: %v", err)
	}
	rest := drain(t, pi)
	if len(rest) == 0 {
		t.Fatal("el motor no contó su salida")
	}
	if exit, ok := rest[len(rest)-1].(Exited); !ok || exit.Err != nil {
		t.Fatalf("salida tras cerrar: %v", summary(rest))
	}
	gone(t, pi.Pi)
	if skipped := pi.Skipped(); skipped != 0 {
		t.Fatalf("Pi emitió %d registros que el motor no entiende", skipped)
	}

	if *update {
		lock.Lock()
		defer lock.Unlock()
		if err := os.MkdirAll(filepath.Dir(transcript), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(transcript, portable(t, recorded.Bytes(), pi.area, repoRoot(t)), 0o644); err != nil {
			t.Fatal(err)
		}
		t.Logf("grabada %s", transcript)
	}
}

// portable deja la grabación sin rutas de esta máquina y sin el prompt de sistema, que el motor
// no lee y cambiaría la grabación con cada retoque de la persona.
func portable(t *testing.T, raw []byte, area, repo string) []byte {
	t.Helper()
	absolute, err := filepath.Abs(repo)
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	for _, line := range bytes.Split(bytes.TrimRight(raw, "\n"), []byte("\n")) {
		var record any
		if err := json.Unmarshal(line[2:], &record); err != nil {
			t.Fatalf("registro ilegible en la grabación: %s", line)
		}
		blankSystem(record)
		clean, err := json.Marshal(record)
		if err != nil {
			t.Fatal(err)
		}
		text := strings.NewReplacer(area, "/tmp/nein-tui", strings.TrimPrefix(area, "/private"), "/tmp/nein-tui", absolute, "/repo").Replace(string(clean))
		out.Write(line[:2])
		out.WriteString(text)
		out.WriteByte('\n')
	}
	return out.Bytes()
}

func blankSystem(value any) {
	switch v := value.(type) {
	case map[string]any:
		if v["role"] == "system" {
			clear(v)
			v["role"], v["content"] = "system", ""
			return
		}
		for _, child := range v {
			blankSystem(child)
		}
	case []any:
		for _, child := range v {
			blankSystem(child)
		}
	}
}

func TestRealPiSessionPermissions(t *testing.T) {
	pi := startReal(t, nil)
	result := make(chan error, 1)
	go func() {
		_, err := pi.Prompt("/permisos")
		result <- err
	}()
	limit := time.After(turnLimit)
	for ready := false; !ready; {
		select {
		case event, open := <-pi.Events():
			if !open {
				t.Fatal("Pi terminó antes de cambiar permisos")
			}
			switch e := event.(type) {
			case Question:
				if len(e.Options) != 3 || !strings.HasPrefix(e.Options[2], "Solo lectura") {
					t.Fatalf("selector: %+v", e)
				}
				if err := pi.Answer(e.ID, Value(e.Options[2])); err != nil {
					t.Fatal(err)
				}
			case Status:
				ready = e.Key == "nein-permissions" && e.Text == "solo lectura"
			case Notice:
				t.Log(e.Text)
			}
		case <-limit:
			t.Fatal("no llegó el modo de solo lectura")
		}
	}
	if err := <-result; err != nil {
		t.Fatal(err)
	}
	probe := func(command string, wantRun bool) {
		t.Helper()
		for _, event := range turn(t, pi, "bash: "+command, answer(t, pi, Cancel())) {
			if done, ok := event.(ToolFinished); ok {
				if done.Ran != wantRun || done.Failed == wantRun {
					t.Fatalf("%s: %+v", command, done)
				}
				return
			}
		}
		t.Fatalf("sin resultado para %s", command)
	}
	probe("git status --short", true)
	probe("git diff", true)
	probe("touch prueba", false)
	if pi.exists("prueba") {
		t.Fatal("se escribió en solo lectura")
	}
	if fresh, err := pi.NewSession(); err != nil || !fresh {
		t.Fatalf("nueva sesión: %v, %v", fresh, err)
	}
	probe("touch prueba", true)
	if !pi.exists("prueba") {
		t.Fatal("la sesión nueva heredó los permisos")
	}
}

// Con la pregunta abierta, cerrar la interfaz no ejecuta el comando: Pi termina sin respuesta.
func TestRealPiLeavesAnUnansweredCommandUnrun(t *testing.T) {
	pi := startReal(t, nil)
	if _, err := pi.Prompt("bash: rm -rf victima"); err != nil {
		t.Fatal(err)
	}
	limit := time.After(turnLimit)
	for asked := false; !asked; {
		select {
		case event, open := <-pi.Events():
			if !open {
				t.Fatal("el motor se cerró antes de preguntar")
			}
			_, asked = event.(Question)
		case <-limit:
			t.Fatal("la guarda no preguntó")
		}
	}
	if err := pi.Close(); err != nil {
		t.Fatalf("cierre: %v", err)
	}
	rest := drain(t, pi)
	if exit, ok := rest[len(rest)-1].(Exited); !ok || exit.Err != nil {
		t.Fatalf("salida tras cerrar: %v", summary(rest))
	}
	gone(t, pi.Pi)
	if !pi.exists("victima") {
		t.Fatal("el comando destructivo se ejecutó sin respuesta")
	}
}

// Sonda manual con inferencia real: el lanzador tal cual, con `nein/auto` y las credenciales del
// canal de desarrollo. No entra en check.sh; se pide con N_EIN_ENGINE_LIVE=1 y gasta cuota.
func TestLivePiTurn(t *testing.T) {
	if os.Getenv("N_EIN_ENGINE_LIVE") != "1" {
		t.Skip("sonda con inferencia real: N_EIN_ENGINE_LIVE=1")
	}
	project := t.TempDir()
	if out, err := exec.Command("git", "-C", project, "init", "-q").CombinedOutput(); err != nil {
		t.Fatalf("git init: %v\n%s", err, out)
	}
	cmd := exec.Command(filepath.Join(repoRoot(t), "bin/n-ein-dev"), "--mode", "rpc", "--no-session")
	cmd.Dir = project
	pi, err := StartPi(cmd)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = pi.Close() })
	if _, err := pi.Prompt("Ejecuta con bash exactamente `echo hola-tui` y contesta solo con su salida."); err != nil {
		t.Fatal(err)
	}
	var seen []Event
	limit := time.After(3 * time.Minute)
	for settled := false; !settled; {
		select {
		case event, open := <-pi.Events():
			if !open {
				t.Fatalf("el motor se cerró: %v", summary(seen))
			}
			seen = append(seen, event)
			_, settled = event.(Settled)
		case <-limit:
			t.Fatalf("sin asentarse: %v", summary(seen))
		}
	}
	for _, event := range seen {
		if e, ok := event.(Notice); ok {
			t.Logf("aviso %s: %s", e.Level, e.Text)
		}
		if e, ok := event.(Status); ok {
			t.Logf("estado %s: %s", e.Key, e.Text)
		}
	}
	lines := summary(seen)
	t.Logf("turno:\n  %s", strings.Join(lines, "\n  "))
	ran := false
	for _, event := range seen {
		if e, ok := event.(ToolFinished); ok && e.Name == "bash" && !e.Failed && strings.Contains(e.Output, "hola-tui") {
			ran = true
		}
	}
	if !ran || lines[len(lines)-1] != "asentado" {
		t.Fatal("el turno real no ejecutó el comando o no se asentó")
	}
	if skipped := pi.Skipped(); skipped != 0 {
		t.Fatalf("Pi emitió %d registros que el motor no entiende", skipped)
	}
}

// P5: lo que se hace en la interfaz propia se reanuda después, y una sesión creada por Pi sin
// ella se abre aquí. Son dos procesos de Pi sobre el mismo almacén de sesiones.
func TestRealPiResumesAcrossInterfaces(t *testing.T) {
	area, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	// Una sesión creada por Pi en modo de una pasada, como la dejaría su TUI.
	if out, err := launcher(t, area, "--mode", "json", "--print", "di algo desde pi").CombinedOutput(); err != nil {
		t.Fatalf("Pi de una pasada: %v\n%s", err, out)
	}
	first := startIn(t, area, nil, "--continue")
	told, err := first.History()
	if err != nil {
		t.Fatal(err)
	}
	if lines := summary(told); !slices.Equal(lines, []string{"usuario: di algo desde pi", "mensaje stop: TUI_DONE sin herramienta."}) {
		t.Fatalf("la sesión de Pi abierta aquí: %q", lines)
	}
	turn(t, first, "bash: echo desde la tui", nil)
	if err := first.Close(); err != nil {
		t.Fatal(err)
	}
	drain(t, first)

	// Otro proceso continúa donde quedó, con lo de los dos.
	second := startIn(t, area, nil, "--continue")
	told, err = second.History()
	if err != nil {
		t.Fatal(err)
	}
	want := []string{
		"usuario: di algo desde pi", "mensaje stop: TUI_DONE sin herramienta.",
		"usuario: bash: echo desde la tui",
		"mensaje toolUse: Toca ejecutar un comando. | Voy a ejecutarlo.",
		"empieza tui-1 bash: echo desde la tui", "acaba tui-1 bash: bien",
		"mensaje stop: TUI_DONE tras la herramienta.",
	}
	if lines := summary(told); !slices.Equal(lines, want) {
		t.Fatalf("la sesión reanudada:\n  %s", strings.Join(lines, "\n  "))
	}
	// Y Pi, sin esta interfaz, ve lo que se hizo en ella.
	out, err := launcher(t, area, "--mode", "json", "--print", "--continue", "di algo").Output()
	if err != nil {
		t.Fatalf("Pi de una pasada tras la interfaz: %v", err)
	}
	if !strings.Contains(string(out), "TUI_DONE sin herramienta.") {
		t.Fatalf("Pi no continuó la sesión: %s", out)
	}
	sessions, _ := filepath.Glob(filepath.Join(area, "sessions", "*.jsonl"))
	if len(sessions) != 1 {
		t.Fatalf("debía ser una sola sesión compartida y hay %d", len(sessions))
	}
}

// Cambiar de sesión dentro del mismo Pi: la conversación pasa a ser la de la otra, sin reiniciar
// el proceso, y se puede volver.
func TestRealPiSwitchesBetweenSessions(t *testing.T) {
	area, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	pi := startIn(t, area, nil)
	turn(t, pi, "la primera", nil)
	saved := func() []string {
		files, _ := filepath.Glob(filepath.Join(area, "sessions", "*.jsonl"))
		return files
	}
	first := saved()
	if len(first) != 1 {
		t.Fatalf("debía haber una sesión guardada y hay %d", len(first))
	}
	if fresh, err := pi.NewSession(); err != nil || !fresh {
		t.Fatalf("sesión nueva: %v, %v", fresh, err)
	}
	turn(t, pi, "la segunda", nil)
	if len(saved()) != 2 {
		t.Fatalf("debían ser dos sesiones y hay %d", len(saved()))
	}
	told, err := pi.History()
	if err != nil || !slices.Equal(summary(told), []string{"usuario: la segunda", "mensaje stop: TUI_DONE sin herramienta."}) {
		t.Fatalf("antes de cambiar: %q, %v", summary(told), err)
	}
	if switched, err := pi.SwitchSession(first[0]); err != nil || !switched {
		t.Fatalf("cambio de sesión: %v, %v", switched, err)
	}
	told, err = pi.History()
	if err != nil || !slices.Equal(summary(told), []string{"usuario: la primera", "mensaje stop: TUI_DONE sin herramienta."}) {
		t.Fatalf("tras cambiar: %q, %v", summary(told), err)
	}
	// La sesión a la que se volvió sigue: el turno siguiente se guarda en su fichero, no en otro.
	turn(t, pi, "sigo en la primera", nil)
	if told, _ = pi.History(); len(summary(told)) != 4 || len(saved()) != 2 {
		t.Fatalf("tras seguir: %q, %d sesiones", summary(told), len(saved()))
	}
}

// El relevo a Claude con una interfaz delante: Pi prepara el resumen y se cierra, y el lanzador
// se lo entrega a quien tiene la terminal en vez de abrir Claude sobre las tuberías del motor.
func TestRealPiHandsTheHandoffToTheInterface(t *testing.T) {
	area, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	cmd := launcher(t, area, "--mode", "rpc")
	out := filepath.Join(area, "relevo")
	opened := filepath.Join(area, "claude-abierto")
	claude := filepath.Join(area, "claude")
	// Un Claude falso que deja huella si alguien lo abre.
	script := "#!/bin/sh\nif [ \"$1\" = --version ]; then echo '2.1.332 (Claude Code)'; exit 0; fi\ntouch '" + opened + "'\n"
	if err := os.WriteFile(claude, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	cmd.Env = append(cmd.Env, "N_EIN_HANDOFF_OUT="+out, "N_EIN_CLAUDE_BIN="+claude, "N_EIN_CLAUDE_DIR="+filepath.Join(area, "claude-home"))
	pi, err := start(cmd, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = pi.Close() })
	if _, err := pi.Prompt("relevo: sigamos con claude"); err != nil {
		t.Fatal(err)
	}
	// Pi se cierra solo al asentarse el turno: no hay que pedírselo.
	told := drain(t, pi)
	lines := summary(told)
	if !slices.Contains(lines, "acaba tui-1 nein_handoff: bien") {
		t.Fatalf("el relevo no se preparó:\n  %s", strings.Join(lines, "\n  "))
	}
	data, err := os.ReadFile(out)
	if err != nil {
		t.Fatalf("el lanzador no entregó el relevo: %v\n  %s", err, strings.Join(lines, "\n  "))
	}
	fields := strings.Split(strings.TrimSpace(string(data)), "\n")
	if len(fields) != 2 || fields[0] != "claude" {
		t.Fatalf("relevo entregado: %q", data)
	}
	if content, err := os.ReadFile(fields[1]); err != nil || !strings.Contains(string(content), "sigamos con claude") {
		t.Fatalf("el resumen del relevo: %v\n%s", err, content)
	}
	if _, err := os.Stat(opened); err == nil {
		t.Fatal("el lanzador abrió Claude sobre las tuberías del motor")
	}
	gone(t, pi)
}
