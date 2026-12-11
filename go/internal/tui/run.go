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

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
)

// Open abre la sesión en la terminal actual hasta que el usuario sale.
func Open(packageRoot string, options Options) error {
	cmd := exec.Command(filepath.Join(packageRoot, "bin", "n-ein-dev"), "--mode", "rpc")
	cmd.Dir = options.Project
	session, err := engine.StartPi(cmd)
	if err != nil {
		return err
	}
	// BLINDAJE -> Si la interfaz falla al pintar, Pi tampoco se queda atrás.
	defer session.Close()
	_, err = tea.NewProgram(New(session, options, brand.Painter{Color: brand.Enabled()})).Run()
	return err
}
