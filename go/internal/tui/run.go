package tui

// =============================================================================
// [FLOW] ABRIR LA SESIÓN EN ESTA TERMINAL
// Arranca el lanzador de Pi del paquete en modo RPC, con todo lo que n_ein
// carga en una sesión normal, y cede la terminal a la interfaz. Al salir, Pi
// ya ha terminado.
// =============================================================================

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
	"n_ein/internal/reviewer"
)

// Open abre la sesión en la terminal actual hasta que el usuario sale. session son los
// argumentos de Pi que eligen la conversación: ninguno para una nueva, `--continue` para la
// última del proyecto o `--session ID`. Si la sesión termina con un relevo a Claude, devuelve
// su resumen: quien llama tiene ya la terminal libre para abrirlo.
func Open(packageRoot string, options Options, session []string) (string, error) {
	// El lanzador de Pi deja aquí el relevo en vez de abrir Claude sobre las tuberías del motor.
	signal, err := os.CreateTemp("", "n-ein-tui-relevo-*")
	if err != nil {
		return "", err
	}
	signal.Close()
	defer os.Remove(signal.Name())
	options.Package = packageRoot
	options.Resumed = len(session) > 0
	// N_EIN_TUI_MOUSE=0 deja el ratón a la terminal, para seleccionar texto sin mayúsculas.
	options.NoMouse = os.Getenv("N_EIN_TUI_MOUSE") == "0"
	// N_EIN_TUI_COPY=file lleva lo copiado a un fichero, para terminales que no dejan pasar OSC 52.
	if os.Getenv("N_EIN_TUI_COPY") == "file" {
		options.CopyTo = filepath.Join(os.TempDir(), "n-ein-copiado.txt")
	}
	// N_EIN_TUI_NOTIFY=0 calla los avisos de la terminal; el título de la pestaña sigue diciendo el estado.
	options.NoNotify = os.Getenv("N_EIN_TUI_NOTIFY") == "0"
	options.Handoff = func() (string, bool) {
		data, err := os.ReadFile(signal.Name())
		fields := strings.Split(strings.TrimSpace(string(data)), "\n")
		if err != nil || len(fields) != 2 || fields[0] != "claude" {
			return "", false
		}
		if _, err := os.Stat(fields[1]); err != nil {
			return "", false
		}
		return fields[1], true
	}

	var program atomic.Pointer[tea.Program]
	reviews, stopReviews := listenReviews(options.Project, os.Getenv, func(message tea.Msg) {
		// Sin interfaz no hay quien conteste: el revisor lo da por no entregado.
		if running := program.Load(); running != nil {
			running.Send(message)
		}
	})
	defer stopReviews()

	var mu sync.Mutex
	var started []*engine.Pi
	start := func(args []string) (*engine.Pi, error) {
		cmd := exec.Command(filepath.Join(packageRoot, "bin", "n-ein-dev"), append([]string{"--mode", "rpc"}, args...)...)
		cmd.Dir = options.Project
		// BLINDAJE -> Siempre se fija, aunque vacío: un socket heredado sería el de otra terminal.
		cmd.Env = append(os.Environ(), "N_EIN_HANDOFF_OUT="+signal.Name(), reviewer.ReviewSocket+"="+reviews)
		pi, err := engine.StartPi(cmd)
		if err == nil {
			mu.Lock()
			started = append(started, pi)
			mu.Unlock()
		}
		return pi, err
	}
	first, err := start(session)
	if err != nil {
		return "", err
	}
	// BLINDAJE -> Si la interfaz falla al pintar, ningún Pi se queda atrás.
	defer func() {
		mu.Lock()
		defer mu.Unlock()
		for _, pi := range started {
			_ = pi.Close()
		}
	}()
	// Tras una caída, la sesión que quedó guardada es la última del proyecto.
	options.Reopen = func() (engine.Engine, error) {
		pi, err := start([]string{"--continue"})
		if err != nil {
			return nil, err
		}
		return pi, nil
	}
	running := tea.NewProgram(New(first, options, brand.Painter{Color: brand.Enabled()}))
	program.Store(running)
	final, err := running.Run()
	if last, ok := final.(Model); ok && err == nil {
		return last.Handoff(), nil
	}
	return "", err
}
