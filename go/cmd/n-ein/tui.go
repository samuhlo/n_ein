// =============================================================================
// [FLOW] N_EIN-TUI DESDE EL LAUNCHER
// `nein tui` abre la interfaz de sesión de n_ein, con Pi sin interfaz como
// motor. Es una entrada más: `nein` sigue abriendo la TUI de Pi y Claude.
// =============================================================================
package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"syscall"

	"n_ein/internal/tui"
)

func packageChannel(root string) string {
	if marker, err := os.ReadFile(filepath.Join(root, ".n-ein-channel")); err == nil {
		return strings.TrimSpace(string(marker))
	}
	return "dev"
}

const tuiUsage = "uso: nein tui [--ts] [--continue | --session ID | --demo]"

// tuiSession lee qué conversación abrir: ninguna opción empieza una nueva.
func tuiSession(args []string) ([]string, error) {
	switch {
	case len(args) == 0:
		return nil, nil
	case len(args) == 1 && (args[0] == "--continue" || args[0] == "-c"):
		return []string{"--continue"}, nil
	case len(args) == 2 && args[0] == "--session" && args[1] != "" && !strings.HasPrefix(args[1], "-"):
		return []string{"--session", args[1]}, nil
	}
	return nil, fmt.Errorf(tuiUsage)
}

// tuiApp dice si se pide la interfaz en TypeScript y devuelve las opciones que quedan. Convive con
// esta hasta igualarla: `--ts` va siempre delante.
func tuiApp(args []string) (bool, []string) {
	if len(args) > 0 && args[0] == "--ts" {
		return true, args[1:]
	}
	return false, args
}

func launchTUI(packageRoot, project string, args []string) error {
	ts, args := tuiApp(args)
	demo := len(args) == 1 && args[0] == "--demo"
	var session []string
	if !demo {
		chosen, err := tuiSession(args)
		if err != nil {
			return err
		}
		session = chosen
	}
	if !isTerminal(os.Stdin) || !isTerminal(os.Stdout) || os.Getenv("TERM") == "dumb" {
		return fmt.Errorf("nein tui necesita una terminal; sin ella, usa bin/n-ein-dev --print")
	}
	// [FLOW] La interfaz en TypeScript lleva Pi dentro: el lanzador de Pi la abre y hace también el relevo.
	if ts {
		launcher := filepath.Join(packageRoot, "bin", "n-ein-dev")
		if err := os.Chdir(project); err != nil {
			return err
		}
		if demo {
			session = args
		}
		return syscall.Exec(launcher, append([]string{launcher}, session...), append(os.Environ(), "N_EIN_SESSION_APP=ts"))
	}
	channel := packageChannel(packageRoot)
	// Un lang.json ilegible no impide abrir: readLang devuelve entonces el idioma por defecto.
	lang, _, _ := readLang(channel)
	// La demo es la misma interfaz con un guion por motor: no arranca Pi ni apunta sesiones.
	if demo {
		return tui.Demo(tui.Options{Project: project, Channel: channel, Lang: lang.Chat, Motion: motion(channel), SaveMotion: saveMotion(channel)})
	}
	handoff, err := tui.Open(packageRoot, tui.Options{
		Project: project, Channel: channel, Lang: lang.Chat, Remember: rememberTUISession(channel),
		HideThinking: hideThinking(channel), SaveHideThinking: saveHideThinking(channel),
		Motion: motion(channel), SaveMotion: saveMotion(channel),
		Sessions: func() []tui.SessionInfo { return piSessions(channel, project) },
	}, session)
	if err != nil || handoff == "" {
		return err
	}
	// [FLOW] Relevo: Pi ya terminó y la interfaz soltó la terminal; Claude la recibe entera.
	launcher := filepath.Join(packageRoot, "bin", "n-ein-claude-dev")
	if err := os.Chdir(project); err != nil {
		return err
	}
	return syscall.Exec(launcher, []string{launcher, "--handoff", handoff}, os.Environ())
}
