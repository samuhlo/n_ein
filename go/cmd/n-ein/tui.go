// =============================================================================
// [FLOW] SESIÓN PROPIA DESDE EL LAUNCHER
// `nein tui` abre la interfaz de sesión de n_ein, con Pi sin interfaz como
// motor. Es una entrada más: `nein` sigue abriendo la TUI de Pi y Claude.
// =============================================================================
package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"n_ein/internal/tui"
)

func packageChannel(root string) string {
	if marker, err := os.ReadFile(filepath.Join(root, ".n-ein-channel")); err == nil {
		return strings.TrimSpace(string(marker))
	}
	return "dev"
}

func launchTUI(packageRoot, project string, args []string) error {
	if len(args) != 0 {
		return fmt.Errorf("uso: nein tui")
	}
	if !isTerminal(os.Stdin) || !isTerminal(os.Stdout) || os.Getenv("TERM") == "dumb" {
		return fmt.Errorf("nein tui necesita una terminal; sin ella, usa bin/n-ein-dev --print")
	}
	channel := packageChannel(packageRoot)
	// Un lang.json ilegible no impide abrir: readLang devuelve entonces el idioma por defecto.
	lang, _, _ := readLang(channel)
	return tui.Open(packageRoot, tui.Options{Project: project, Channel: channel, Lang: lang.Chat})
}
