package tui

// =============================================================================
// [FLOW] ABRIR LA SESIÓN EN ESTA TERMINAL
// Arranca el lanzador de Pi del paquete en modo RPC, con todo lo que n_ein
// carga en una sesión normal, y cede la terminal a la interfaz. Al salir, Pi
// ya ha terminado.
// =============================================================================

import (
	"os/exec"
	"path/filepath"
	"sync"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
)

// Open abre la sesión en la terminal actual hasta que el usuario sale. session son los
// argumentos de Pi que eligen la conversación: ninguno para una nueva, `--continue` para la
// última del proyecto o `--session ID`.
func Open(packageRoot string, options Options, session []string) error {
	var mu sync.Mutex
	var started []*engine.Pi
	start := func(args []string) (*engine.Pi, error) {
		cmd := exec.Command(filepath.Join(packageRoot, "bin", "n-ein-dev"), append([]string{"--mode", "rpc"}, args...)...)
		cmd.Dir = options.Project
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
		return err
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
	_, err = tea.NewProgram(New(first, options, brand.Painter{Color: brand.Enabled()})).Run()
	return err
}
