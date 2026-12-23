package main

import (
	"strings"
	"testing"
)

func TestTUISessionArguments(t *testing.T) {
	for _, c := range []struct {
		args []string
		want string
	}{
		{nil, ""},
		{[]string{"--continue"}, "--continue"},
		{[]string{"-c"}, "--continue"},
		{[]string{"--session", "01a26411"}, "--session 01a26411"},
		{[]string{"--session"}, "error"},
		{[]string{"--session", "--continue"}, "error"},
		{[]string{"--continue", "más"}, "error"},
		{[]string{"--resume"}, "error"},
		{[]string{"hola"}, "error"},
		// La demo no es una sesión: quien la pide con algo más recibe el uso.
		{[]string{"--demo", "más"}, "error"},
	} {
		got, err := tuiSession(c.args)
		text := strings.Join(got, " ")
		if err != nil {
			text = "error"
			if err.Error() != "uso: nein tui [--ts] [--continue | --session ID | --demo]" {
				t.Errorf("%q: mensaje %q", c.args, err)
			}
		}
		if text != c.want {
			t.Errorf("%q: %q, esperado %q", c.args, text, c.want)
		}
	}
}

// --ts elige la interfaz en TypeScript, con las mismas opciones de sesión detrás.
func TestTUIChoosesTheTypeScriptApp(t *testing.T) {
	for _, c := range []struct {
		args []string
		ts   bool
		rest string
	}{
		{nil, false, ""},
		{[]string{"--continue"}, false, "--continue"},
		{[]string{"--ts"}, true, ""},
		{[]string{"--ts", "--session", "01a26411"}, true, "--session 01a26411"},
		{[]string{"--session", "--ts"}, false, "--session --ts"},
	} {
		ts, rest := tuiApp(c.args)
		if ts != c.ts || strings.Join(rest, " ") != c.rest {
			t.Errorf("%q: %v %q", c.args, ts, rest)
		}
	}
	// La demo es solo de la interfaz en Go.
	if err := launchTUI(t.TempDir(), t.TempDir(), []string{"--ts", "--demo"}); err == nil || !strings.HasPrefix(err.Error(), "uso: nein tui") {
		t.Fatalf("--ts --demo: %v", err)
	}
	if err := launchTUI(t.TempDir(), t.TempDir(), []string{"--ts"}); err == nil || !strings.Contains(err.Error(), "necesita una terminal") {
		t.Fatalf("--ts sin terminal: %v", err)
	}
}

func TestTUIRefusesWhatItCannotOpen(t *testing.T) {
	if err := launchTUI(t.TempDir(), t.TempDir(), []string{"--resume"}); err == nil || !strings.HasPrefix(err.Error(), "uso: nein tui") {
		t.Fatalf("con argumentos: %v", err)
	}
	// Los tests no tienen terminal: ni la sesión ni la demo se abren a ciegas.
	for _, args := range [][]string{nil, {"--demo"}} {
		if err := launchTUI(t.TempDir(), t.TempDir(), args); err == nil || !strings.Contains(err.Error(), "necesita una terminal") {
			t.Fatalf("%q sin terminal: %v", args, err)
		}
	}
}
