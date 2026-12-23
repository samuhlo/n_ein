package main

// =============================================================================
// [FLOW] N_EIN-TUI DESDE EL LAUNCHER
// `nein tui` abre la interfaz de sesión de n_ein (session/src), que lleva Pi
// dentro. Es una entrada más: `nein` sigue abriendo la TUI de Pi y Claude.
// =============================================================================

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"syscall"
)

func packageChannel(root string) string {
	if marker, err := os.ReadFile(filepath.Join(root, ".n-ein-channel")); err == nil {
		return strings.TrimSpace(string(marker))
	}
	return "dev"
}

const tuiUsage = "uso: nein tui [--continue | --session ID | --demo]"

// tuiSession lee qué abrir: ninguna opción empieza una conversación nueva.
func tuiSession(args []string) ([]string, error) {
	switch {
	case len(args) == 0:
		return nil, nil
	case len(args) == 1 && (args[0] == "--continue" || args[0] == "-c"):
		return []string{"--continue"}, nil
	case len(args) == 1 && args[0] == "--demo":
		return args, nil
	case len(args) == 2 && args[0] == "--session" && args[1] != "" && !strings.HasPrefix(args[1], "-"):
		return []string{"--session", args[1]}, nil
	}
	return nil, fmt.Errorf(tuiUsage)
}

func launchTUI(packageRoot, project string, args []string) error {
	session, err := tuiSession(args)
	if err != nil {
		return err
	}
	if !isTerminal(os.Stdin) || !isTerminal(os.Stdout) || os.Getenv("TERM") == "dumb" {
		return fmt.Errorf("nein tui necesita una terminal; sin ella, usa bin/n-ein-dev --print")
	}
	if err := os.Chdir(project); err != nil {
		return err
	}
	// El lanzador de Pi abre la interfaz con el mismo aislamiento que Pi, y hace también el relevo a Claude.
	launcher := filepath.Join(packageRoot, "bin", "n-ein-dev")
	return syscall.Exec(launcher, append([]string{launcher}, session...), append(os.Environ(), "N_EIN_SESSION_APP=nein"))
}
