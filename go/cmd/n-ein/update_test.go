package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/brand"
)

func TestNewerReleaseAsksOnceAndCaches(t *testing.T) {
	platform := runtime.GOOS + "-" + runtime.GOARCH
	calls, rawCalls, failing := 0, 0, false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/issues" {
			if r.URL.Query().Get("labels") != "runtimes" || r.URL.Query().Get("state") != "open" {
				t.Errorf("consulta de issues inesperada: %s", r.URL.RawQuery)
			}
			fmt.Fprint(w, `[{"body":"Rompe.\n<!-- n_ein-runtimes {\"kind\":\"blocked\",\"versions\":{\"pi\":\"1.6.0\"}} -->"},{"body":"<!-- n_ein-runtimes {\"kind\":\"review\",\"versions\":{\"claudeBridge\":\"0.14.0\"}} -->"},{"body":"<!-- n_ein-runtimes {\"kind\":\"blocked\",\"versions\":{\"pi\":\"9.0.0\"}} -->","pull_request":{}}]`)
			return
		}
		if r.URL.Path == "/v0.2.0-alpha.2/docs/releases/0.2.0-alpha.2.md" {
			rawCalls++
			fmt.Fprint(w, "# n_ein 0.2.0-alpha.2\n\n<!-- n_ein-release {\"code\":\"0.2.0-alpha.1\"} -->\n")
			return
		}
		if r.URL.Path == "/v0.2.0-alpha.2/runtime.json" {
			rawCalls++
			fmt.Fprint(w, `{"pi":{"version":"1.5.2"},"claude":{"version":"2.1.311"},"claudeBridge":{"version":"0.12.0"},"codegraph":{"version":"1.6.2"}}`)
			return
		}
		calls++
		if failing {
			w.WriteHeader(http.StatusBadGateway)
			return
		}
		name := "n-ein-0.2.0-alpha.2-" + platform + ".tar.gz"
		older := "n-ein-0.2.0-alpha.1-" + platform + ".tar.gz"
		fmt.Fprintf(w, `[{"tag_name":"v0.2.0-alpha.1","prerelease":true,"assets":[{"name":%q,"browser_download_url":"https://example.org/c"},{"name":%q,"browser_download_url":"https://example.org/d"}]},{"tag_name":"v0.2.0-alpha.2","prerelease":true,"assets":[{"name":%q,"browser_download_url":"https://example.org/a"},{"name":%q,"browser_download_url":"https://example.org/b"}]}]`, older, older+".sha256", name, name+".sha256")
	}))
	defer server.Close()
	t.Setenv("N_EIN_RELEASE_API", server.URL)
	t.Setenv("N_EIN_RELEASE_RAW", server.URL)
	t.Setenv("N_EIN_HOME", t.TempDir())
	now := time.Now()
	if found := newerRelease("preview", "0.1.0-preview.3", now); found.version != "0.2.0-alpha.2" || found.runtimes["pi"] != "1.5.2" || found.runtimes["claudeBridge"] != "0.12.0" {
		t.Fatalf("versión nueva o sus runtimes no detectados: %+v", found)
	}
	found := newerRelease("preview", "0.1.0-preview.3", now.Add(time.Minute))
	if found.version != "0.2.0-alpha.2" || found.runtimes["codegraph"] != "1.6.2" || calls != 1 || rawCalls != 2 {
		t.Fatalf("la caché no guardó versión y runtimes: %+v, %d+%d consultas", found, calls, rawCalls)
	}
	if found.maintenance || strings.Join(found.versions, ",") != "0.2.0-alpha.2,0.2.0-alpha.1" {
		t.Fatalf("desde una versión anterior al código de la release, no es solo de programas base; las novedades cubren cada versión: %+v", found)
	}
	if found := newerRelease("preview", "0.2.0-alpha.1", now.Add(time.Minute)); !found.maintenance || strings.Join(found.versions, ",") != "0.2.0-alpha.2" {
		t.Fatalf("con el código de n_ein ya instalado, la versión solo trae programas base: %+v", found)
	}
	if want := (pendingRuntime{Version: "1.6.0", Kind: "blocked"}); found.pending["pi"] != want || found.pending["claudeBridge"].Kind != "review" || len(found.pending) != 2 {
		t.Fatalf("lo que el vigía no publicó no llega, o cuenta una PR: %+v", found.pending)
	}
	if found := newerRelease("preview", "0.2.0-alpha.2", now.Add(time.Minute)); found.version != "" || found.pending["pi"].Version != "1.6.0" || calls != 1 {
		t.Fatalf("sin versión nueva, lo pendiente sigue llegando y la caché evita la consulta: %+v, %d consultas", found, calls)
	}
	failing = true
	if found := newerRelease("preview", "0.1.0-preview.3", now.Add(updateCacheTTL+time.Minute)); found.version != "" {
		t.Fatalf("un fallo de la API no debe avisar: %+v", found)
	}
	if found := newerRelease("dev", "checkout de desarrollo", now); found.version != "" || calls != 2 {
		t.Fatalf("el checkout de desarrollo no consulta releases: %+v, %d", found, calls)
	}
}

func TestSystemShowsWhatTheWatcherHeldBack(t *testing.T) {
	state := appState{
		home:  homeContext{channel: "preview", runtimes: map[string]string{"pi": "1.5.2", "claudeBridge": "0.12.0", "codegraph": "1.6.3"}},
		views: []panel{{0, "INICIO", nil}, {4, "SISTEMA", []row{{"actualizaciones", "desconocido", "sin remoto", ""}}}},
	}
	m := newUIModel(state, homeView, false)
	updated, _ := m.Update(updateFound{pending: map[string]pendingRuntime{
		"pi":           {Version: "1.6.0", Kind: "blocked"},
		"claudeBridge": {Version: "0.14.0", Kind: "review"},
		"codegraph":    {Version: "1.6.3", Kind: "blocked"},
	}})
	m = updated.(uiModel)
	var values []string
	for _, item := range m.state.views[1].rows {
		if item.label == "pendiente" {
			values = append(values, item.value)
		}
	}
	if strings.Join(values, " | ") != "Pi 1.6.0 · necesita adaptar n_ein | puente 0.14.0 · espera tu revisión del código" {
		t.Fatalf("Sistema no enseña lo pendiente, o enseña lo que ya está instalado: %q", values)
	}
	if m.update != "" || len(m.state.menu) != 0 {
		t.Fatal("lo pendiente no es una actualización: la portada no ofrece u")
	}
}

func TestRuntimeChangesNameWhatTheReleaseBrings(t *testing.T) {
	local := map[string]string{"pi": "1.0.2", "claude": "2.1.311", "claudeBridge": "0.9.3", "codegraph": "1.6.1"}
	remote := map[string]string{"pi": "1.5.2", "claude": "2.1.311", "claudeBridge": "0.12.0", "codegraph": "1.6.2"}
	if got := strings.Join(runtimeChanges(local, remote), " · "); got != "Pi 1.0.2 → 1.5.2 · puente 0.9.3 → 0.12.0 · CodeGraph 1.6.1 → 1.6.2" {
		t.Fatalf("lo que trae la versión: %q", got)
	}
	if got := runtimeChanges(local, nil); len(got) != 0 {
		t.Fatalf("sin runtime.json remoto no se inventa nada: %v", got)
	}
	if got := runtimeChanges(nil, map[string]string{"claude": "2.1.331"}); strings.Join(got, "") != "Claude Code 2.1.331" {
		t.Fatalf("sin versión local se nombra solo la nueva: %v", got)
	}
}

func TestUpdateNoticeKeepsFocusAndOffersU(t *testing.T) {
	state := appState{
		menu: []menuItem{{"Pi", "", "p", "pi"}, {"Claude Code", "", "c", "claude"}},
		home: homeContext{channel: "preview", version: "0.1.0-preview.3", runtimes: map[string]string{"pi": "1.0.2", "claude": "2.1.311"}},
		views: []panel{
			{0, "INICIO", []row{{"Pi", "", "p", "pi"}, {"Claude Code", "", "c", "claude"}}},
			{4, "SISTEMA", []row{{"actualizaciones", "desconocido", "sin remoto", ""}, {"Pi", "1.0.2", "runtime Pi de n_ein", ""}, {"Claude", "2.1.311", "runtime Claude de n_ein", ""}}},
		},
	}
	m := newUIModel(state, homeView, false)
	updated, _ := m.Update(updateFound{version: "0.2.0-alpha.2", runtimes: map[string]string{"pi": "1.5.2", "claude": "2.1.311"}})
	m = updated.(uiModel)
	if m.row != 2 || m.state.menu[m.row].action != "pi" || m.state.menu[1].action != "notes" {
		t.Fatalf("el aviso movió el foco: fila %d", m.row)
	}
	system := m.state.views[1].rows
	if got := system[0].value; !strings.Contains(got, "0.2.0-alpha.2") || !strings.Contains(got, "trae Pi 1.0.2 → 1.5.2") {
		t.Fatalf("Sistema no anota la versión ni lo que trae: %q", got)
	}
	if system[1].value != "1.0.2 → 1.5.2 con u" || system[2].value != "2.1.311" {
		t.Fatalf("Sistema no marca solo los runtimes que cambian: %#v", system)
	}
	drawn := renderHome(m.state, m.row, brand.Painter{}, screen{elapsed: brand.IntroSeconds, update: m.update, brings: m.brings})
	if !strings.Contains(drawn, "nueva versión 0.2.0-alpha.2") || strings.Contains(drawn, "solo programas base") || !strings.Contains(drawn, "trae Pi 1.0.2 → 1.5.2") || !strings.Contains(drawn, "Novedades") {
		t.Fatalf("la portada no avisa de qué trae:\n%s", drawn)
	}
	updated, _ = m.Update(key('u', "u"))
	if updated.(uiModel).launch != "update" {
		t.Fatal("u no lanza la actualización")
	}
	updated, _ = m.Update(key('n', "n"))
	if updated.(uiModel).launch != "notes" {
		t.Fatal("n no abre las novedades")
	}
}

func TestMaintenanceNoticeNamesEachProgramAndFits(t *testing.T) {
	state := appState{
		menu:  []menuItem{{"Pi", "", "p", "pi"}},
		home:  homeContext{name: "demo", channel: "preview", version: "0.9.0-alpha.5"},
		views: []panel{{0, "INICIO", []row{{"Pi", "", "p", "pi"}}}},
	}
	brings := "Claude Code 2.1.326 → 2.1.331 · CodeGraph 1.6.4 → 1.6.5 · puente 0.13.0 → 0.13.1"
	wide := renderHome(state, 0, brand.Painter{}, screen{width: 120, elapsed: brand.IntroSeconds, update: "0.9.0-alpha.6", brings: brings, maintenance: true})
	if !strings.Contains(wide, "nueva versión 0.9.0-alpha.6 · solo programas base · u actualizar · n novedades") || strings.Contains(wide, "trae") {
		t.Fatalf("la versión de mantenimiento no se distingue:\n%s", wide)
	}
	narrow := renderHome(state, 0, brand.Painter{}, screen{width: 50, elapsed: brand.IntroSeconds, update: "0.9.0-alpha.6", brings: brings, maintenance: true})
	for _, want := range []string{"solo programas base", "Claude Code 2.1.326 → 2.1.331", "CodeGraph 1.6.4 → 1.6.5", "puente 0.13.0 → 0.13.1", "u actualizar · n novedades"} {
		if !strings.Contains(narrow, want) {
			t.Fatalf("en una pantalla estrecha se pierde %q:\n%s", want, narrow)
		}
	}
	for _, line := range strings.Split(narrow, "\n") {
		if visibleWidth(line) > 48 {
			t.Fatalf("una línea del aviso se sale de la pantalla (%d): %q", visibleWidth(line), line)
		}
	}
}

func TestNotesPrintEachVersionWithoutMarker(t *testing.T) {
	notes := map[string]string{"0.9.0-alpha.7": "# n_ein 0.9.0-alpha.7\n\n## Novedades\n\n### Claude Code 2.1.326 → 2.1.331\n\n- Added a box\n\nNotas oficiales: https://example.org/cc\n\n<!-- n_ein-release {\"code\":\"0.9.0-alpha.1\"} -->\n"}
	var out strings.Builder
	printNotes(&out, brand.Painter{}, []string{"0.9.0-alpha.7", "0.9.0-alpha.6"}, func(version string) string { return notes[version] })
	text := out.String()
	for _, want := range []string{"// 001  n_ein 0.9.0-alpha.7", "Claude Code 2.1.326 → 2.1.331", "- Added a box", "Notas oficiales: https://example.org/cc", "// 002  n_ein 0.9.0-alpha.6", "notas no disponibles: https://github.com/samuhlo/n_ein/releases/tag/v0.9.0-alpha.6"} {
		if !strings.Contains(text, want) {
			t.Fatalf("faltan las novedades %q:\n%s", want, text)
		}
	}
	if strings.Contains(text, "n_ein-release") {
		t.Fatalf("la marca de la release no es para leerla:\n%s", text)
	}
}

func TestNoticeBlinksTwiceThenStays(t *testing.T) {
	changes := 0
	for ms, last := 0, true; ms < 2000; ms += 20 {
		on := blink(float64(ms) / 1000)
		if on != last {
			changes++
		}
		last = on
	}
	if changes != 4 || !blink(0) || !blink(5) {
		t.Fatalf("el aviso debe apagarse y volver dos veces y quedarse fijo: %d cambios", changes)
	}
}

func TestNoticeKeepsMenuStillAndStopsTicking(t *testing.T) {
	state := appState{
		menu:  []menuItem{{"Pi", "", "p", "pi"}},
		home:  homeContext{name: "demo", channel: "preview", version: "0.1.0"},
		views: []panel{{0, "INICIO", []row{{"Pi", "", "p", "pi"}}}},
	}
	on := renderHome(state, 0, brand.Painter{}, screen{elapsed: brand.IntroSeconds, update: "0.2.0", brings: "Pi 1.5.2"})
	off := renderHome(state, 0, brand.Painter{}, screen{elapsed: brand.IntroSeconds, update: "0.2.0", brings: "Pi 1.5.2", blinkOff: true})
	if strings.Contains(off, "nueva versión") || strings.Count(on, "\n") != strings.Count(off, "\n") {
		t.Fatalf("el parpadeo mueve la portada:\n%s\n---\n%s", on, off)
	}
	row := func(drawn string) int { return strings.Count(drawn[:strings.Index(drawn, "▸ Pi")], "\n") }
	if row(on) != row(off) {
		t.Fatal("el menú cambia de sitio con el parpadeo")
	}
	m := newUIModel(state, homeView, false)
	updated, cmd := m.Update(updateFound{version: "0.2.0"})
	if cmd == nil {
		t.Fatal("el aviso no arranca su parpadeo")
	}
	m = updated.(uiModel)
	if _, cmd = m.Update(introTick(m.noticeAt.Add(2 * time.Second))); cmd != nil {
		t.Fatal("el aviso sigue animándose después de parpadear")
	}
}

func TestHomeShowsInstalledVersion(t *testing.T) {
	state := appState{home: homeContext{name: "demo", channel: "preview", version: "0.3.0-alpha.5"}}
	if drawn := renderHome(state, 0, brand.Painter{}, screen{elapsed: brand.IntroSeconds}); !strings.Contains(drawn, "n_ein 0.3.0-alpha.5 · preview") {
		t.Fatalf("la portada no dice qué versión está instalada:\n%s", drawn)
	}
}

// Comprobar ahora no espera a que caduque lo guardado: una versión publicada hace un rato aparece.
func TestCheckNowIgnoresTheCache(t *testing.T) {
	platform := runtime.GOOS + "-" + runtime.GOARCH
	latest, calls, failing := "0.11.0-alpha.1", 0, false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/releases" {
			fmt.Fprint(w, `[]`)
			return
		}
		calls++
		if failing {
			w.WriteHeader(http.StatusBadGateway)
			return
		}
		name := "n-ein-" + latest + "-" + platform + ".tar.gz"
		fmt.Fprintf(w, `[{"tag_name":"v%s","prerelease":true,"assets":[{"name":%q,"browser_download_url":"https://example.org/a"},{"name":%q,"browser_download_url":"https://example.org/b"}]}]`, latest, name, name+".sha256")
	}))
	defer server.Close()
	t.Setenv("N_EIN_RELEASE_API", server.URL)
	t.Setenv("N_EIN_RELEASE_RAW", server.URL)
	t.Setenv("N_EIN_HOME", t.TempDir())
	now := time.Now()
	if found := newerRelease("preview", "0.11.0-alpha.1", now); found.version != "" || calls != 1 {
		t.Fatalf("al día: %+v, %d consultas", found, calls)
	}
	// Sale una versión tres minutos después de la última comprobación.
	latest = "0.11.0-alpha.2"
	if found := newerRelease("preview", "0.11.0-alpha.1", now.Add(3*time.Minute)); found.version != "" || calls != 1 {
		t.Fatalf("dentro del plazo se sigue a lo guardado: %+v, %d consultas", found, calls)
	}
	found, reached := lookForRelease("preview", "0.11.0-alpha.1", now.Add(3*time.Minute), true)
	if !reached || found.version != "0.11.0-alpha.2" || calls != 2 {
		t.Fatalf("comprobar ahora: %+v, alcanzado %v, %d consultas", found, reached, calls)
	}
	// Lo comprobado queda guardado: la siguiente apertura ya lo sabe sin preguntar.
	if found := newerRelease("preview", "0.11.0-alpha.1", now.Add(4*time.Minute)); found.version != "0.11.0-alpha.2" || calls != 2 {
		t.Fatalf("tras comprobar: %+v, %d consultas", found, calls)
	}
	// Sin respuesta se dice, y lo guardado no se pierde.
	failing = true
	if found, reached := lookForRelease("preview", "0.11.0-alpha.1", now.Add(5*time.Minute), true); reached || found.version != "" {
		t.Fatalf("sin respuesta: %+v, alcanzado %v", found, reached)
	}
	if found := newerRelease("preview", "0.11.0-alpha.1", now.Add(5*time.Minute)); found.version != "0.11.0-alpha.2" {
		t.Fatalf("lo guardado se perdió: %+v", found)
	}
	// Estar al día también es una respuesta.
	failing = false
	if found, reached := lookForRelease("preview", "0.11.0-alpha.2", now.Add(5*time.Minute), true); !reached || found.version != "" {
		t.Fatalf("al día: %+v, alcanzado %v", found, reached)
	}
	if _, reached := lookForRelease("dev", "checkout de desarrollo", now, true); reached {
		t.Fatal("el checkout de desarrollo no tiene releases que comprobar")
	}
}

// Una versión recién publicada aparece sola al abrir el launcher diez minutos después de la última
// comprobación, sin tener que pedirlo: con un plazo de horas quedaba oculta media jornada.
func TestANewReleaseShowsUpWithinTenMinutes(t *testing.T) {
	platform := runtime.GOOS + "-" + runtime.GOARCH
	latest, calls := "0.12.0-alpha.3", 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/releases" {
			fmt.Fprint(w, `[]`)
			return
		}
		calls++
		name := "n-ein-" + latest + "-" + platform + ".tar.gz"
		fmt.Fprintf(w, `[{"tag_name":"v%s","prerelease":true,"assets":[{"name":%q,"browser_download_url":"https://example.org/a"},{"name":%q,"browser_download_url":"https://example.org/b"}]}]`, latest, name, name+".sha256")
	}))
	defer server.Close()
	t.Setenv("N_EIN_RELEASE_API", server.URL)
	t.Setenv("N_EIN_RELEASE_RAW", server.URL)
	t.Setenv("N_EIN_HOME", t.TempDir())
	now := time.Now()
	if found := newerRelease("preview", "0.12.0-alpha.3", now); found.version != "" || calls != 1 {
		t.Fatalf("al día: %+v, %d consultas", found, calls)
	}
	latest = "0.13.0-alpha.1"
	// Abrir varias veces seguidas no gasta la cuota de la API: sin token son 60 consultas por hora.
	if found := newerRelease("preview", "0.12.0-alpha.3", now.Add(9*time.Minute)); found.version != "" || calls != 1 {
		t.Fatalf("dentro del plazo: %+v, %d consultas", found, calls)
	}
	if found := newerRelease("preview", "0.12.0-alpha.3", now.Add(10*time.Minute)); found.version != "0.13.0-alpha.1" || calls != 2 {
		t.Fatalf("a los diez minutos: %+v, %d consultas", found, calls)
	}
}

func TestSystemChecksForUpdatesOnDemand(t *testing.T) {
	state := appState{
		menu: []menuItem{{"Pi", "", "p", "pi"}},
		home: homeContext{channel: "preview", version: "0.11.0-alpha.1"},
		views: []panel{
			{0, "INICIO", []row{{"Pi", "", "p", "pi"}}},
			{4, "SISTEMA", []row{{"paquete", "0.11.0-alpha.1", "install.json", ""}, {"actualizaciones", "enter comprueba ahora", "releases preview", "check-update"}}},
		},
	}
	value := func(m uiModel) row { return m.state.views[1].rows[1] }
	m := uiModel{state: state, view: 1, row: 1}
	updated, cmd := m.Update(key(tea.KeyEnter, ""))
	m = updated.(uiModel)
	if cmd == nil || m.launch != "" || value(m).value != "comprobando…" {
		t.Fatalf("enter debía comprobar sin salir: %+v, launch %q", value(m), m.launch)
	}
	updated, _ = m.Update(updateChecked{reached: false})
	m = updated.(uiModel)
	if got := value(m); !strings.Contains(got.value, "sin respuesta de GitHub") || got.action != "check-update" {
		t.Fatalf("sin respuesta: %+v", got)
	}
	updated, _ = m.Update(updateChecked{reached: true})
	m = updated.(uiModel)
	if got := value(m); got.value != "al día · 0.11.0-alpha.1 es la última" || got.action != "check-update" || m.update != "" {
		t.Fatalf("al día: %+v", got)
	}
	updated, _ = m.Update(updateChecked{reached: true, found: updateFound{version: "0.11.0-alpha.2", versions: []string{"0.11.0-alpha.2"}}})
	m = updated.(uiModel)
	if got := m.state.views[1].rows[1]; m.update != "0.11.0-alpha.2" || got.action != "update" || !strings.Contains(got.value, "0.11.0-alpha.2 disponible") {
		t.Fatalf("versión nueva: %+v, aviso %q", got, m.update)
	}
	if m.state.menu[0].action != "update" {
		t.Fatalf("la portada no ofrece actualizar: %+v", m.state.menu)
	}
}

// La fila solo ofrece comprobar donde hay releases que mirar: una instalación de un canal.
func TestSystemOffersTheCheckOnlyToAnInstalledChannel(t *testing.T) {
	root, project := sessionsHome(t)
	find := func(state appState) row {
		for _, panel := range state.views {
			for _, item := range panel.rows {
				if item.label == "actualizaciones" {
					return item
				}
			}
		}
		t.Fatal("sin fila de actualizaciones")
		return row{}
	}
	if got := find(loadState(root, project)); got.action != "" {
		t.Fatalf("un checkout no comprueba releases: %+v", got)
	}
	write(t, filepath.Join(root, ".n-ein-channel"), "preview\n")
	write(t, filepath.Join(root, "install.json"), `{"version":"0.11.0-alpha.1","channel":"preview","files":[]}`)
	if got := find(loadState(root, project)); got.action != "check-update" || got.value != "enter comprueba ahora" || got.source != "releases preview" {
		t.Fatalf("instalada en preview: %+v", got)
	}
}
