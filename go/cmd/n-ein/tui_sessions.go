package main

// =============================================================================
// [DATA] LAS SESIONES QUE SE USARON EN nein tui
// Pi y n_ein-tui comparten las mismas sesiones, así que el fichero de
// una sesión no dice con qué interfaz se usó. nein tui apunta las que abre
// (session/src/stored.ts), y «Elegir una sesión» reabre cada una donde se usó
// por última vez.
// =============================================================================

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"slices"

	"n_ein/internal/layout"
)

var sessionShape = regexp.MustCompile(`^[0-9A-Za-z-]{36}$`)

func tuiSessionsPath(channel string) string {
	root, err := layout.Root()
	if err != nil {
		return ""
	}
	return filepath.Join(root, channel, "tui-sessions.json")
}

// readTUISessions devuelve los ids apuntados, del más antiguo al más reciente. Sin fichero, o con
// uno que no se entiende, no hay ninguno.
func readTUISessions(channel string) []string {
	var stored struct {
		Schema   int      `json:"schema"`
		Sessions []string `json:"sessions"`
	}
	data, err := os.ReadFile(tuiSessionsPath(channel))
	if err != nil || json.Unmarshal(data, &stored) != nil || stored.Schema != 1 {
		return nil
	}
	return slices.DeleteFunc(stored.Sessions, func(id string) bool { return !sessionShape.MatchString(id) })
}

func tuiSessions(channel string) map[string]bool {
	set := map[string]bool{}
	for _, id := range readTUISessions(channel) {
		set[id] = true
	}
	return set
}

func writeTUISessions(channel string, ids []string) {
	path := tuiSessionsPath(channel)
	if path == "" {
		return
	}
	data, err := json.Marshal(map[string]any{"schema": 1, "sessions": ids})
	if err != nil || os.MkdirAll(filepath.Dir(path), 0o700) != nil {
		return
	}
	// Se sustituye de una vez: otra sesión puede estar leyéndolo.
	temporary := path + ".tmp"
	if os.WriteFile(temporary, append(data, '\n'), 0o600) != nil || os.Rename(temporary, path) != nil {
		os.Remove(temporary)
	}
}

// forgetTUISession retira una sesión de lo apuntado: se abrió con Pi a propósito.
func forgetTUISession(channel, id string) {
	ids := readTUISessions(channel)
	if kept := slices.DeleteFunc(slices.Clone(ids), func(known string) bool { return known == id }); len(kept) != len(ids) {
		writeTUISessions(channel, kept)
	}
}
