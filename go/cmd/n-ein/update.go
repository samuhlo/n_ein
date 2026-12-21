package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/brand"
	"n_ein/internal/layout"
	"n_ein/internal/release"
)

// =============================================================================
// [FLOW] AVISO DE VERSIÓN NUEVA
// El launcher pregunta a las releases de su canal en segundo plano: la portada
// nunca espera a la red. La respuesta se guarda diez minutos porque la API de
// GitHub sin token admite 60 consultas por hora y por IP, y cada comprobación
// gasta dos; sus respuestas 304 también cuentan, así que un ETag no ahorra nada. Con la versión se lee
// su runtime.json para decir qué runtimes trae: el vigía de CI publica versiones
// que solo suben Pi, el puente, Claude Code o CodeGraph, y la marca de sus notas
// dice de qué versión es el código de n_ein. Sus issues abiertos dicen qué
// versiones no publicó y por qué. Las notas se leen enteras solo al pedir novedades.
// =============================================================================

// Con seis horas, una versión publicada después de la última comprobación quedaba oculta media
// jornada. Diez minutos son como mucho doce consultas por hora.
const updateCacheTTL = 10 * time.Minute

// updateFound es la versión nueva, si la hay, con los runtimes que fija (nil si no se pudo leer) y lo que
// el vigía dejó sin publicar (issues abiertos con la etiqueta runtimes).
type updateFound struct {
	version  string
	runtimes map[string]string
	pending  map[string]pendingRuntime
	// maintenance: el código de n_ein es el instalado y solo cambian programas base.
	maintenance bool
	// versions: las publicadas después de la instalada, de la más nueva a la más vieja.
	versions []string
}

// pendingRuntime es una versión que el vigía no publicó: rompe n_ein (blocked) o espera revisión (review).
type pendingRuntime struct {
	Version string `json:"version"`
	Kind    string `json:"kind"`
}

type updateCache struct {
	Checked  time.Time                 `json:"checked"`
	Latest   string                    `json:"latest"`
	Versions []string                  `json:"versions,omitempty"`
	Code     string                    `json:"code,omitempty"`
	Runtimes map[string]string         `json:"runtimes,omitempty"`
	Pending  map[string]pendingRuntime `json:"pending,omitempty"`
}

// runtimeOrder y runtimeNames: cómo se nombra cada runtime en el aviso y su fila en Sistema.
var runtimeOrder = []string{"pi", "claude", "claudeBridge", "codegraph"}
var runtimeNames = map[string]string{"pi": "Pi", "claude": "Claude Code", "claudeBridge": "puente", "codegraph": "CodeGraph"}
var runtimeRows = map[string]string{"Pi": "pi", "Claude": "claude", "puente": "claudeBridge", "CodeGraph": "codegraph"}

// pinsFrom lee las versiones de runtimes de un runtime.json; las que faltan no aparecen.
// Cada runtime se lee por separado: el resto de claves de runtime.json tiene otra forma.
func pinsFrom(data []byte) map[string]string {
	pins := map[string]string{}
	var raw map[string]json.RawMessage
	if json.Unmarshal(data, &raw) != nil {
		return pins
	}
	for _, name := range runtimeOrder {
		var entry struct {
			Version string `json:"version"`
		}
		if json.Unmarshal(raw[name], &entry) == nil && entry.Version != "" {
			pins[name] = entry.Version
		}
	}
	return pins
}

// releaseFile lee un archivo de una versión publicada, sin pasar por la API de GitHub.
func releaseFile(version, path string) ([]byte, bool) {
	base := os.Getenv("N_EIN_RELEASE_RAW")
	if base == "" {
		base = "https://raw.githubusercontent.com/samuhlo/n_ein"
	}
	client := &http.Client{Timeout: 4 * time.Second}
	response, err := client.Get(strings.TrimRight(base, "/") + "/v" + version + "/" + path)
	if err != nil {
		return nil, false
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, false
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	return data, err == nil
}

// releaseRuntimes lee el runtime.json de una versión publicada.
func releaseRuntimes(version string) map[string]string {
	data, ok := releaseFile(version, "runtime.json")
	if !ok {
		return nil
	}
	return pinsFrom(data)
}

// releaseNotes lee las notas de una versión publicada; "" si no están.
func releaseNotes(version string) string {
	data, ok := releaseFile(version, "docs/releases/"+version+".md")
	if !ok {
		return ""
	}
	return string(data)
}

var releaseMarker = regexp.MustCompile(`<!-- n_ein-release (\{.*?\}) -->`)

// releaseCode es la versión de n_ein cuyo código lleva una release de mantenimiento; "" en las demás.
func releaseCode(notes string) string {
	match := releaseMarker.FindStringSubmatch(notes)
	if match == nil {
		return ""
	}
	var marker struct {
		Code string `json:"code"`
	}
	if json.Unmarshal([]byte(match[1]), &marker) != nil {
		return ""
	}
	if _, err := release.Parse(marker.Code); err != nil {
		return ""
	}
	return marker.Code
}

// newerRelease devuelve la última versión del canal y sus runtimes si supera a la instalada (versión "" si no),
// y lo que el vigía dejó pendiente.
func newerRelease(channel, installed string, now time.Time) updateFound {
	found, _ := lookForRelease(channel, installed, now, false)
	return found
}

// lookForRelease es newerRelease con la opción de no fiarse de lo guardado: force pregunta a GitHub
// aunque la última comprobación sea reciente. reached dice si se supo la respuesta; sin red no se
// sabe, y lo guardado se conserva.
func lookForRelease(channel, installed string, now time.Time, force bool) (updateFound, bool) {
	current, err := release.Parse(installed)
	if err != nil || (channel != "preview" && channel != "stable") {
		return updateFound{}, false
	}
	cachePath := ""
	if root, err := layout.Root(); err == nil {
		cachePath = filepath.Join(root, "cache", "update-"+channel+".json")
	}
	var cached updateCache
	if data, err := os.ReadFile(cachePath); force || err != nil || json.Unmarshal(data, &cached) != nil || now.Sub(cached.Checked) >= updateCacheTTL {
		client := release.Client{API: os.Getenv("N_EIN_RELEASE_API"), HTTP: &http.Client{Timeout: 4 * time.Second}}
		published, err := client.Candidates(channel, runtime.GOOS+"-"+runtime.GOARCH)
		if err != nil || len(published) == 0 {
			// Sin red o sin release no hay aviso; tampoco se guarda, para reintentar en la próxima apertura.
			return updateFound{}, false
		}
		cached = updateCache{Checked: now, Latest: published[0].Version}
		for _, item := range published[:min(len(published), maxNotes)] {
			cached.Versions = append(cached.Versions, item.Version)
		}
		if next, err := release.Parse(cached.Latest); err == nil && next.Compare(current) > 0 {
			cached.Runtimes = releaseRuntimes(cached.Latest)
			cached.Code = releaseCode(releaseNotes(cached.Latest))
		}
		if issues, err := client.OpenIssues("runtimes"); err == nil {
			cached.Pending = pendingFrom(issues)
		}
		if data, err := json.Marshal(cached); err == nil && cachePath != "" {
			if os.MkdirAll(filepath.Dir(cachePath), 0o700) == nil {
				_ = os.WriteFile(cachePath, data, 0o600)
			}
		}
	}
	found := updateFound{pending: cached.Pending}
	if next, err := release.Parse(cached.Latest); err == nil && next.Compare(current) > 0 {
		found.version, found.runtimes = cached.Latest, cached.Runtimes
		if code, err := release.Parse(cached.Code); err == nil && code.Compare(current) <= 0 {
			found.maintenance = true
		}
		// Una caché anterior a la lista de versiones solo conoce la última.
		versions := cached.Versions
		if len(versions) == 0 {
			versions = []string{cached.Latest}
		}
		for _, version := range versions {
			if parsed, err := release.Parse(version); err == nil && parsed.Compare(current) > 0 {
				found.versions = append(found.versions, version)
			}
		}
	}
	return found, true
}

// updateChecked es el resultado de comprobar a petición: también cuando no hay versión nueva.
type updateChecked struct {
	found   updateFound
	reached bool
}

func checkUpdateNow(channel, installed string) tea.Cmd {
	return func() tea.Msg {
		found, reached := lookForRelease(channel, installed, time.Now(), true)
		return updateChecked{found, reached}
	}
}

// maxNotes: las novedades enseñan como mucho las notas de estas versiones, empezando por la más nueva.
const maxNotes = 10

func checkUpdate(channel, installed string) tea.Cmd {
	return func() tea.Msg {
		if found := newerRelease(channel, installed, time.Now()); found.version != "" || len(found.pending) > 0 {
			return found
		}
		return nil
	}
}

var runtimeMarker = regexp.MustCompile(`<!-- n_ein-runtimes (\{.*?\}) -->`)

// pendingFrom lee los marcadores que deja el vigía (scripts/runtimes/resolve.ts); por runtime, la versión más nueva.
func pendingFrom(issues []release.Issue) map[string]pendingRuntime {
	pending := map[string]pendingRuntime{}
	for _, issue := range issues {
		match := runtimeMarker.FindStringSubmatch(issue.Body)
		if match == nil {
			continue
		}
		var marker struct {
			Kind     string            `json:"kind"`
			Versions map[string]string `json:"versions"`
		}
		if json.Unmarshal([]byte(match[1]), &marker) != nil || (marker.Kind != "blocked" && marker.Kind != "review") {
			continue
		}
		for name, version := range marker.Versions {
			next, err := release.Parse(version)
			if err != nil {
				continue
			}
			if known, ok := pending[name]; ok {
				if old, err := release.Parse(known.Version); err == nil && old.Compare(next) >= 0 {
					continue
				}
			}
			pending[name] = pendingRuntime{Version: version, Kind: marker.Kind}
		}
	}
	return pending
}

// withPending anota en Sistema lo que el vigía no publicó y aún no está instalado; no ofrece actualizar.
func withPending(state appState, pending map[string]pendingRuntime) appState {
	var rows []row
	for _, name := range runtimeOrder {
		item, ok := pending[name]
		if !ok {
			continue
		}
		next, err := release.Parse(item.Version)
		if err != nil {
			continue
		}
		if local, err := release.Parse(state.home.runtimes[name]); err == nil && local.Compare(next) >= 0 {
			continue
		}
		reason := "necesita adaptar n_ein"
		if item.Kind == "review" {
			reason = "espera tu revisión del código"
		}
		rows = append(rows, row{"pendiente", runtimeNames[name] + " " + item.Version + " · " + reason, "issues runtimes", ""})
	}
	if len(rows) == 0 {
		return state
	}
	views := append([]panel(nil), state.views...)
	for i, panel := range views {
		if panel.title == "SISTEMA" {
			views[i].rows = append(append([]row(nil), panel.rows...), rows...)
		}
	}
	state.views = views
	return state
}

// runtimeChanges nombra los runtimes que la versión nueva cambia respecto a los instalados, con la versión de origen.
func runtimeChanges(local, remote map[string]string) []string {
	var changes []string
	for _, name := range runtimeOrder {
		version := remote[name]
		if version == "" || version == local[name] {
			continue
		}
		if from := local[name]; from != "" {
			version = from + " → " + version
		}
		changes = append(changes, runtimeNames[name]+" "+version)
	}
	return changes
}

// withUpdate pone «Actualizar» y «Novedades» en cabeza del menú y lo anota en Sistema, con los runtimes que cambian.
func withUpdate(state appState, found updateFound) appState {
	version := found.version
	item := menuItem{"Actualizar", "→ " + version, "u", "update"}
	notes := menuItem{"Novedades", "qué trae", "n", "notes"}
	state.menu = append([]menuItem{item, notes}, state.menu...)
	views := append([]panel(nil), state.views...)
	homeRows := []row{{item.label, item.note, item.key, item.action}, {notes.label, notes.note, notes.key, notes.action}}
	views[homeView].rows = append(homeRows, views[homeView].rows...)
	for i, panel := range views {
		rows := append([]row(nil), panel.rows...)
		for j, item := range rows {
			if item.label == "actualizaciones" {
				value := version + " disponible"
				if brings := runtimeChanges(state.home.runtimes, found.runtimes); len(brings) > 0 {
					value += " · trae " + strings.Join(brings, " · ")
				}
				rows[j] = row{"actualizaciones", value + " · u en la portada", "releases " + state.home.channel, "update"}
			}
			if name, ok := runtimeRows[item.label]; ok && panel.title == "SISTEMA" {
				if next := found.runtimes[name]; next != "" && next != state.home.runtimes[name] {
					rows[j].value = item.value + " → " + next + " con u"
				}
			}
		}
		views[i].rows = rows
	}
	state.views = views
	return state
}

// printNotes escribe las notas de cada versión, de la más nueva a la más vieja; sin ellas, el enlace a la release.
func printNotes(out io.Writer, p brand.Painter, versions []string, read func(string) string) {
	for index, version := range versions {
		if index > 0 {
			fmt.Fprintln(out)
		}
		notes := read(version)
		if notes == "" {
			fmt.Fprintf(out, "  %s\n\n  notas no disponibles: https://github.com/samuhlo/n_ein/releases/tag/v%s\n", p.Heading(index+1, "n_ein "+version), version)
			continue
		}
		for _, line := range strings.Split(strings.TrimRight(notes, "\n"), "\n") {
			switch {
			case releaseMarker.MatchString(line):
				continue
			case strings.HasPrefix(line, "# "):
				line = p.Heading(index+1, strings.TrimPrefix(line, "# "))
			case strings.HasPrefix(line, "## "):
				line = p.Bold(p.Fg(brand.Concrete, strings.TrimPrefix(line, "## ")))
			case strings.HasPrefix(line, "### "):
				line = p.Fg(brand.Yellow, strings.TrimPrefix(line, "### "))
			}
			fmt.Fprintln(out, strings.TrimRight("  "+line, " "))
		}
	}
}

// blinkSeconds es lo que dura el parpadeo; después el aviso queda fijo y la portada deja de redibujarse.
const blinkSeconds = 1.2

// blink dice si el aviso se ve: aparece, se apaga y vuelve dos veces, y se queda.
func blink(seconds float64) bool {
	return seconds >= blinkSeconds || int(seconds/0.3)%2 == 0
}
