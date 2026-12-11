package main

import (
	"strings"
	"testing"
)

func TestTUIRefusesWhatItCannotOpen(t *testing.T) {
	if err := launchTUI(t.TempDir(), t.TempDir(), []string{"--resume"}); err == nil || err.Error() != "uso: nein tui" {
		t.Fatalf("con argumentos: %v", err)
	}
	// Los tests no tienen terminal: la sesión no se abre a ciegas.
	if err := launchTUI(t.TempDir(), t.TempDir(), nil); err == nil || !strings.Contains(err.Error(), "necesita una terminal") {
		t.Fatalf("sin terminal: %v", err)
	}
}
