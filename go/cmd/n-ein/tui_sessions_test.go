package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/brand"
	"n_ein/internal/tui"
)

const (
	ownSession = "11111111-1111-4111-8111-111111111111"
	piSession  = "22222222-2222-4222-8222-222222222222"
)

// sessionsHome prepara un hogar con dos sesiones de Pi del mismo proyecto.
func sessionsHome(t *testing.T) (root, project string) {
	t.Helper()
	home := t.TempDir()
	project = t.TempDir()
	t.Setenv("N_EIN_HOME", home)
	t.Setenv("N_EIN_AGENT_DIR", filepath.Join(home, "dev", "pi-agent"))
	t.Setenv("N_EIN_CLAUDE_DIR", filepath.Join(home, "dev", "claude"))
	t.Setenv("N_EIN_MODELS_FILE", filepath.Join(home, "no-models.json"))
	for id, prompt := range map[string]string{ownSession: "Encargo en la interfaz propia", piSession: "Encargo en Pi"} {
		write(t, filepath.Join(home, "dev", "pi-agent", "sessions", "2026-12-14_"+id+".jsonl"),
			`{"type":"session","id":"`+id+`","cwd":"`+project+`"}`+"\n"+`{"type":"message","message":{"role":"user","content":"`+prompt+`"}}`+"\n")
	}
	root = t.TempDir()
	write(t, filepath.Join(root, "runtime.json"), `{"pi":{"version":"1.9.0","model":"nein/auto","thinking":"medium"}}`)
	return root, project
}

func sessionRow(t *testing.T, state appState, id string) row {
	t.Helper()
	for _, item := range state.views[3].rows {
		if strings.HasSuffix(item.action, ":"+id) {
			return item
		}
	}
	t.Fatalf("sin fila para %s: %+v", id, state.views[3].rows)
	return row{}
}

// Una sesión se reabre donde se usó: las que abrió nein tui vuelven a nein tui; las demás, a Pi.
func TestSessionsReopenWhereTheyWereUsed(t *testing.T) {
	root, project := sessionsHome(t)
	state := loadState(root, project)
	if own := sessionRow(t, state, ownSession); own.action != "resume-pi:"+ownSession || !strings.HasPrefix(own.label, "Pi ") {
		t.Fatalf("antes de usarla en nein tui es una sesión de Pi: %+v", own)
	}
	remember := rememberTUISession("dev")
	remember(ownSession)
	remember(ownSession)
	state = loadState(root, project)
	own, other := sessionRow(t, state, ownSession), sessionRow(t, state, piSession)
	if own.action != "resume-tui:"+ownSession || !strings.HasPrefix(own.label, "tui ") || own.source != "nein tui" || !strings.Contains(own.value, "interfaz propia") {
		t.Fatalf("la sesión usada en nein tui: %+v", own)
	}
	if other.action != "resume-pi:"+piSession || !strings.HasPrefix(other.label, "Pi ") || other.source != "sesión" {
		t.Fatalf("la sesión de Pi: %+v", other)
	}
	// Lo apuntado sobrevive a otro proceso, no se repite y solo lo lee su dueño.
	path := filepath.Join(os.Getenv("N_EIN_HOME"), "dev", "tui-sessions.json")
	data, _ := os.ReadFile(path)
	if strings.Count(string(data), ownSession) != 1 {
		t.Fatalf("apuntado: %s", data)
	}
	if info, err := os.Stat(path); err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("permisos: %v %v", info, err)
	}
	rememberTUISession("dev")(piSession)
	if sessions := tuiSessions("dev"); !sessions[ownSession] || !sessions[piSession] {
		t.Fatalf("apuntadas: %v", sessions)
	}
	// Abrirla con Pi desde el launcher la devuelve a Pi.
	forgetTUISession("dev", ownSession)
	if sessions := tuiSessions("dev"); sessions[ownSession] || !sessions[piSession] {
		t.Fatalf("apuntadas: %v", sessions)
	}
	// Un fichero ilegible no rompe la vista: todas vuelven a ser de Pi, y se puede volver a apuntar.
	os.WriteFile(path, []byte("{roto"), 0o600)
	if own := sessionRow(t, loadState(root, project), ownSession); own.action != "resume-pi:"+ownSession {
		t.Fatalf("con el fichero roto: %+v", own)
	}
	rememberTUISession("dev")(ownSession)
	if !tuiSessions("dev")[ownSession] {
		t.Fatal("no se pudo volver a apuntar")
	}
	// Un id que no es de sesión no se apunta.
	rememberTUISession("dev")("")
	rememberTUISession("dev")("../../otro")
	if data, _ := os.ReadFile(path); strings.Contains(string(data), "otro") || strings.Contains(string(data), `""`) {
		t.Fatalf("apuntado: %s", data)
	}
}

// En la vista de sesiones, t y p eligen la interfaz sin depender de dónde se usó.
func TestSessionKeysChooseTheInterface(t *testing.T) {
	sessions := panel{3, "SESIONES", []row{
		{"Pi 14/12 12:30", "Encargo en Pi", "sesión", "resume-pi:" + piSession},
		{"tui 14/12 12:10", "Encargo propio", "nein tui", "resume-tui:" + ownSession},
		{"Claude 14/12 11:00", "Encargo en Claude", "sesión", "resume-claude:33333333-3333-4333-8333-333333333333"},
		{"recientes", "sin más", "sesiones", ""},
	}}
	open := func(row int, pressed string) uiModel {
		m := uiModel{state: appState{views: []panel{{}, {}, {}, sessions}}, view: 3, row: row}
		updated, _ := m.Update(key(rune(pressed[0]), pressed))
		return updated.(uiModel)
	}
	for _, c := range []struct {
		row     int
		pressed string
		want    string
	}{
		{0, "t", "resume-tui:" + piSession},
		{0, "p", "resume-pi:" + piSession},
		{1, "p", "resume-pi:" + ownSession},
		{1, "t", "resume-tui:" + ownSession},
		// Una sesión de Claude solo se abre en Claude, y una fila sin sesión no abre nada.
		{2, "t", ""},
		{2, "p", ""},
		{3, "t", ""},
	} {
		if got := open(c.row, c.pressed).launch; got != c.want {
			t.Errorf("fila %d, %s: %q", c.row, c.pressed, got)
		}
	}
	// enter abre cada una donde dice su fila.
	m := uiModel{state: appState{views: []panel{{}, {}, {}, sessions}}, view: 3, row: 1}
	updated, _ := m.Update(key(tea.KeyEnter, ""))
	if got := updated.(uiModel).launch; got != "resume-tui:"+ownSession {
		t.Fatalf("enter: %q", got)
	}
	// La vista dice qué teclas hay; las demás vistas no cambian.
	plain := screen{width: 100, height: 30}
	if text := renderPanel(appState{}, sessions, 0, "", false, brand.Painter{}, plain); !strings.Contains(text, "enter abrir · t en nein tui · p en Pi · q salir") {
		t.Fatalf("pie:\n%s", text)
	}
	other := panel{1, "RUNTIME", []row{{"Pi", "abrir", "test", "pi"}}}
	if text := renderPanel(appState{}, other, 0, "", false, brand.Painter{}, plain); !strings.Contains(text, "enter abrir · q salir") || strings.Contains(text, "nein tui") {
		t.Fatalf("pie:\n%s", text)
	}
}

func TestResumeActionsNameTheInterface(t *testing.T) {
	for action, want := range map[string]string{
		"resume-pi:" + piSession:     "pi --session " + piSession,
		"resume-tui:" + ownSession:   "tui --session " + ownSession,
		"resume-claude:" + piSession: "claude --resume " + piSession,
		"pi":                         "pi",
		"claude":                     "claude",
	} {
		name, args, err := resumeTarget(action)
		if got := strings.TrimSpace(name + " " + strings.Join(args, " ")); err != nil || got != want {
			t.Errorf("%s: %q, %v", action, got, err)
		}
	}
	for _, action := range []string{"resume-pi", "resume-:x", "resume-pi:"} {
		if _, _, err := resumeTarget(action); err == nil {
			t.Errorf("%s: debía rechazarse", action)
		}
	}
}

// Ocultar el razonamiento es una preferencia que se conserva entre sesiones, por canal.
func TestHideThinkingIsRemembered(t *testing.T) {
	t.Setenv("N_EIN_HOME", t.TempDir())
	if hideThinking("dev") {
		t.Fatal("sin preferencia guardada, el razonamiento se ve")
	}
	saveHideThinking("dev")(true)
	if !hideThinking("dev") || hideThinking("preview") {
		t.Fatalf("dev %v, preview %v", hideThinking("dev"), hideThinking("preview"))
	}
	path := filepath.Join(os.Getenv("N_EIN_HOME"), "dev", "tui.json")
	if info, err := os.Stat(path); err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("permisos: %v %v", info, err)
	}
	saveHideThinking("dev")(false)
	if hideThinking("dev") {
		t.Fatal("volver a enseñarlo también se guarda")
	}
	// Un fichero que no se entiende equivale a no tener preferencia.
	os.WriteFile(path, []byte("{roto"), 0o600)
	if hideThinking("dev") {
		t.Fatal("con el fichero roto se enseña")
	}
}

// El nivel de movimiento se conserva por canal, y guardarlo no pisa la otra preferencia.
func TestMotionIsRememberedBesideHideThinking(t *testing.T) {
	t.Setenv("N_EIN_HOME", t.TempDir())
	if got := motion("dev"); got != tui.MotionFull {
		t.Fatalf("sin preferencia guardada, movimiento completo: %v", got)
	}
	saveHideThinking("dev")(true)
	saveMotion("dev")(tui.MotionOff)
	if got := motion("dev"); got != tui.MotionOff || !hideThinking("dev") {
		t.Fatalf("movimiento %v, razonamiento oculto %v", got, hideThinking("dev"))
	}
	saveHideThinking("dev")(false)
	if got := motion("dev"); got != tui.MotionOff || motion("preview") != tui.MotionFull {
		t.Fatalf("tras cambiar la otra preferencia: %v; en otro canal: %v", got, motion("preview"))
	}
	// Un nivel que no se entiende equivale a no tener preferencia.
	path := filepath.Join(os.Getenv("N_EIN_HOME"), "dev", "tui.json")
	os.WriteFile(path, []byte(`{"schema":1,"motion":"potato"}`), 0o600)
	if got := motion("dev"); got != tui.MotionFull {
		t.Fatalf("nivel desconocido: %v", got)
	}
}
