package main

// =============================================================================
// [DATA] SESIONES USADAS EN nein tui
// Pi y la sesión propia comparten las mismas sesiones, así que el fichero de
// una sesión no dice con qué interfaz se usó. nein tui apunta aquí las que
// abre, y «Elegir una sesión» reabre cada una donde se usó por última vez.
// =============================================================================

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sync"

	"n_ein/internal/layout"
)

// tuiSessionsLimit acota lo apuntado: las más antiguas dejan de recordarse y vuelven a abrir Pi.
const tuiSessionsLimit = 500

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
	if len(ids) > tuiSessionsLimit {
		ids = ids[len(ids)-tuiSessionsLimit:]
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

// rememberTUISession devuelve lo que nein tui llama con el id de su sesión cada vez que la mide:
// solo escribe cuando el id cambia. Apuntar es una comodidad: si falla, la sesión sigue.
func rememberTUISession(channel string) func(string) {
	var mu sync.Mutex
	last := ""
	return func(id string) {
		mu.Lock()
		defer mu.Unlock()
		if id == last || !sessionShape.MatchString(id) {
			return
		}
		last = id
		ids := slices.DeleteFunc(readTUISessions(channel), func(known string) bool { return known == id })
		writeTUISessions(channel, append(ids, id))
	}
}

// forgetTUISession retira una sesión de lo apuntado: se abrió con Pi a propósito.
func forgetTUISession(channel, id string) {
	ids := readTUISessions(channel)
	if kept := slices.DeleteFunc(slices.Clone(ids), func(known string) bool { return known == id }); len(kept) != len(ids) {
		writeTUISessions(channel, kept)
	}
}
