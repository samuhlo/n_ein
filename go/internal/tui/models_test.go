package tui

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/engine"
)

var allLevels = []string{"off", "minimal", "low", "medium", "high", "xhigh", "max"}

// modelling abre una sesión con un paquete, un canal sin ajustes guardados y un catálogo con las
// formas que tiene el de Pi: el enrutador, modelos con y sin «off» y uno que no razona.
func modelling(t *testing.T, width, height int) *harness {
	t.Helper()
	h := open(t, width, height)
	root := t.TempDir()
	runtime := `{"schema":1,"pi":{"version":"1.7.0","model":"nein/auto","thinking":"medium"},"routing":{
		"mecanico":{"model":"openai-codex/gpt-6-luna","thinking":"high"},
		"ordinario":{"model":"openai-codex/gpt-6.2-sol","thinking":"medium"},
		"riesgo":{"model":"openai-codex/gpt-6.2-sol","thinking":"high"},
		"abierto":{"model":"openai-codex/gpt-6.2-sol","thinking":"high"}}}`
	if err := os.WriteFile(filepath.Join(root, "runtime.json"), []byte(runtime), 0o644); err != nil {
		t.Fatal(err)
	}
	t.Setenv("N_EIN_MODELS_FILE", filepath.Join(root, "canal", "models.json"))
	h.model.options.Package = root
	h.engine.models = []engine.ModelInfo{
		{Provider: "nein", ID: "auto", Name: "n_ein · un modelo por encargo", Context: 272_000, Levels: []string{"medium"}},
		{Provider: "openai-codex", ID: "gpt-6-luna", Name: "GPT-6 Luna", Context: 272_000, Levels: allLevels},
		{Provider: "openai-codex", ID: "gpt-6.2-sol", Name: "GPT-6.2 Sol", Context: 500_000, Levels: allLevels[1:]},
		{Provider: "claude-bridge", ID: "claude-opus-5-5", Name: "Claude Opus 5.5 1M", Context: 1_000_000, Levels: allLevels[2:]},
		{Provider: "local", ID: "eco", Name: "Eco", Context: 32_000, Levels: []string{"off"}},
	}
	h.engine.stats = engine.Stats{Model: "nein/auto", Thinking: "medium", ContextPercent: -1}
	return h
}

func (h *harness) openModels() {
	h.t.Helper()
	h.typeText("/modelos")
	h.key(tea.KeyEnter, 0)
	if h.model.models == nil {
		h.t.Fatalf("el panel no se abrió:\n%s", h.model.screen())
	}
}

// settings es lo guardado en el canal, o nil si el fichero no existe.
func (h *harness) settings() map[string]any {
	h.t.Helper()
	data, err := os.ReadFile(os.Getenv("N_EIN_MODELS_FILE"))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	var value map[string]any
	if err != nil || json.Unmarshal(data, &value) != nil {
		h.t.Fatalf("models.json: %v\n%s", err, data)
	}
	return value
}

func (h *harness) keep(content string) {
	h.t.Helper()
	path := os.Getenv("N_EIN_MODELS_FILE")
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		h.t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		h.t.Fatal(err)
	}
}

func (h *harness) down(times int) {
	for range times {
		h.key(tea.KeyDown, 0)
	}
}

func TestModelsPanelShowsEveryUse(t *testing.T) {
	h := modelling(t, 104, 22)
	h.keep(`{"schema":1,"agents":{"abierto":{"model":"claude-bridge/claude-opus-5-5","thinking":"high"}},"claude":{"effort":"xhigh"}}`)
	h.event(engine.Route{Model: "openai-codex/gpt-6.2-sol", Thinking: "high", Class: "riesgo"})
	h.openModels()
	h.expectScreen(`
  n_ein   modelos                                                                   proyecto · preview

  // 001  MODELOS  perfil sin nombre   p cambia · g guarda como

  uso          modelo                                                   esfuerzo             origen
▸ sesión       nein/auto → gpt-6.2-sol                                  ▰▰▰▰▱▱▱ medium       ahora
  principal    nein/auto                                                ▰▰▰▰▱▱▱ medium       paquete
  mecánico     openai-codex/gpt-6-luna                                  ▰▰▰▰▰▱▱ high         paquete
  ordinario    openai-codex/gpt-6.2-sol                                 ▰▰▰▰▱▱▱ medium       paquete
  riesgo       openai-codex/gpt-6.2-sol                                 ▰▰▰▰▰▱▱ high         paquete
  abierto      claude-bridge/claude-opus-5-5                            ▰▰▰▰▰▱▱ high         ajuste
  claude       el de Claude Code                                        ▰▰▰▰▱   xhigh        ajuste




  ────────────────────────────────────────────────────────────────────────────────────────────────────
    ahora responde gpt-6.2-sol · high (riesgo) · cambia al guardar, solo aquí

  ↑↓ mover · enter modelo · e esfuerzo · r restablece · s guarda · esc cierra
  gpt-6.2-sol high
`)
	// Cada uso dice para qué sirve y desde cuándo vale lo que se guarde.
	for row, hint := range []string{
		"", "el modelo con el que se abre una sesión · vale al abrir la siguiente", "documentación, textos y estilos", "comportamiento acotado",
		"datos, permisos, contratos y despliegue · vale desde el próximo encargo", "diseño y decisiones sin cerrar", "solo esfuerzo: el modelo es el de Claude Code",
	} {
		if row > 0 {
			h.key(tea.KeyDown, 0)
		}
		if !strings.Contains(h.model.screen(), hint) {
			t.Fatalf("fila %d sin %q:\n%s", row, hint, h.model.screen())
		}
	}
	// El cursor no se sale de la tabla.
	h.down(3)
	if !strings.Contains(h.model.screen(), "▸ claude ") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
}

func TestModelsPanelSavesAClassForTheNextJob(t *testing.T) {
	h := modelling(t, 104, 24)
	h.openModels()
	h.down(4)
	h.key(tea.KeyEnter, 0)
	h.typeText("opus")
	h.key(tea.KeyEnter, 0)
	screen := h.model.screen()
	// El esfuerzo que tenía la clase se conserva; lo cambiado se marca y aún no se ha escrito nada.
	if !strings.Contains(screen, "▸ riesgo       claude-bridge/claude-opus-5-5                            ▰▰▰▰▰▱▱ high         ajuste  •") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	if h.settings() != nil {
		t.Fatalf("se escribió antes de guardar: %v", h.settings())
	}
	h.typeText("e")
	if !strings.Contains(h.model.screen(), "▰▰▰▰▰▰▱ xhigh        ajuste  •") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.typeText("s")
	want := map[string]any{"schema": 1.0, "agents": map[string]any{"riesgo": map[string]any{"model": "claude-bridge/claude-opus-5-5", "thinking": "xhigh"}}}
	if got := h.settings(); !reflect.DeepEqual(got, want) {
		t.Fatalf("guardado: %v", got)
	}
	screen = h.model.screen()
	if h.model.models != nil || !strings.Contains(screen, "· riesgo: claude-bridge/claude-opus-5-5 · xhigh · desde el próximo encargo") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	// Guardar una clase no cambia el modelo de esta conversación ni le dice nada a Pi.
	if h.engine.model != "" || len(h.engine.prompts) != 0 || len(h.engine.answers) != 0 {
		t.Fatalf("modelo %q, encargos %q, respuestas %v", h.engine.model, h.engine.prompts, h.engine.answers)
	}
}

// Guardar toca solo las filas cambiadas: lo que otro escribió mientras el panel estaba abierto
// (el panel de Pi, otra sesión) sigue ahí, y solo se anuncia lo que cambió aquí.
func TestModelsPanelSavesOnlyWhatChangedHere(t *testing.T) {
	h := modelling(t, 104, 24)
	h.keep(`{"schema":1,"agents":{"abierto":{"model":"claude-bridge/claude-opus-5-5","thinking":"high"}},"claude":{"effort":"low"}}`)
	h.openModels()
	h.keep(`{"schema":1,"agents":{"ordinario":{"model":"openai-codex/gpt-6-luna","thinking":"low"}},"claude":{"effort":"max"}}`)
	h.down(4)
	h.typeText("e")
	h.typeText("s")
	want := map[string]any{"schema": 1.0, "claude": map[string]any{"effort": "max"}, "agents": map[string]any{
		"ordinario": map[string]any{"model": "openai-codex/gpt-6-luna", "thinking": "low"},
		"riesgo":    map[string]any{"model": "openai-codex/gpt-6.2-sol", "thinking": "xhigh"},
	}}
	if got := h.settings(); !reflect.DeepEqual(got, want) {
		t.Fatalf("guardado: %v", got)
	}
	screen := h.model.screen()
	if strings.Count(screen, "desde el próximo encargo") != 1 || strings.Contains(screen, "al abrir") {
		t.Fatalf("pantalla:\n%s", screen)
	}
}

func TestModelsPanelSessionRowAppliesNow(t *testing.T) {
	h := modelling(t, 104, 24)
	h.event(engine.Route{Model: "openai-codex/gpt-6-luna", Thinking: "high", Class: "mecanico"})
	h.openModels()
	h.key(tea.KeyEnter, 0)
	h.typeText("sol")
	h.key(tea.KeyEnter, 0)
	h.typeText("e")
	if h.engine.model != "" {
		t.Fatalf("el modelo cambió antes de guardar: %q", h.engine.model)
	}
	if !strings.Contains(h.model.screen(), "▸ sesión       openai-codex/gpt-6.2-sol                                 ▰▰▰▰▰▱▱ high         ahora   •") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	before := h.surveys
	h.key('s', tea.ModCtrl)
	if h.engine.model != "openai-codex/gpt-6.2-sol" || h.engine.stats.Thinking != "high" {
		t.Fatalf("modelo %q, esfuerzo %q", h.engine.model, h.engine.stats.Thinking)
	}
	screen := h.model.screen()
	if h.model.models != nil || !strings.Contains(screen, "· modelo: openai-codex/gpt-6.2-sol · high") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	if h.surveys == before {
		t.Fatal("el carril debía volver a medirse con el modelo nuevo")
	}
	// Un modelo puesto a mano sustituye al enrutador: lo que eligió ya no es lo que responde.
	if h.model.route != (engine.Route{}) {
		t.Fatalf("ruta: %+v", h.model.route)
	}
	// El modelo de la sesión no es un ajuste del canal, un encargo ni una respuesta a Pi.
	if h.settings() != nil || len(h.engine.prompts) != 0 || len(h.engine.answers) != 0 {
		t.Fatalf("guardado %v, encargos %q, respuestas %v", h.settings(), h.engine.prompts, h.engine.answers)
	}
}

func TestModelsPanelOnlyChangesTheEffortWhenTheModelStays(t *testing.T) {
	h := modelling(t, 104, 24)
	h.engine.stats = engine.Stats{Model: "openai-codex/gpt-6-luna", Thinking: "low", ContextPercent: -1}
	h.openModels()
	h.key(tea.KeyLeft, 0)
	h.typeText("s")
	if h.engine.model != "" || h.engine.stats.Thinking != "minimal" {
		t.Fatalf("modelo %q, esfuerzo %q", h.engine.model, h.engine.stats.Thinking)
	}
}

func TestModelsPanelEscWritesNothing(t *testing.T) {
	h := modelling(t, 104, 24)
	h.openModels()
	// Sin cambios, esc cierra a la primera.
	h.key(tea.KeyEscape, 0)
	if h.model.models != nil || strings.Contains(h.model.screen(), "MODELOS") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.openModels()
	h.typeText("e")
	h.down(2)
	h.typeText("e")
	h.key(tea.KeyEscape, 0)
	// Con cambios avisa una vez; cualquier otra tecla retira el aviso.
	if h.model.models == nil || !strings.Contains(h.model.screen(), "cambios sin guardar · s guarda · esc otra vez los descarta") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.key(tea.KeyUp, 0)
	if strings.Contains(h.model.screen(), "cambios sin guardar") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.key(tea.KeyEscape, 0)
	h.key(tea.KeyEscape, 0)
	if h.model.models != nil || h.settings() != nil || h.engine.model != "" || h.engine.stats.Thinking != "medium" {
		t.Fatalf("guardado %v, modelo %q, esfuerzo %q\n%s", h.settings(), h.engine.model, h.engine.stats.Thinking, h.model.screen())
	}
	// Lo descartado no vuelve al abrir otra vez.
	h.openModels()
	if strings.Contains(h.model.screen(), "•") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
}

func TestModelsPanelRestoresThePackageValue(t *testing.T) {
	h := modelling(t, 104, 24)
	h.keep(`{"schema":1,"agents":{"principal":{"model":"openai-codex/gpt-6-luna","thinking":"low"},"riesgo":{"model":"claude-bridge/claude-opus-5-5","thinking":"max"},"futuro":{"model":"a/b","thinking":"low"}},"claude":{"effort":"max"}}`)
	h.openModels()
	h.down(4)
	if !strings.Contains(h.model.screen(), "▸ riesgo       claude-bridge/claude-opus-5-5                            ▰▰▰▰▰▰▰ max          ajuste\n") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.typeText("r")
	if !strings.Contains(h.model.screen(), "▸ riesgo       openai-codex/gpt-6.2-sol                                 ▰▰▰▰▰▱▱ high         paquete •") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.down(2)
	h.typeText("r")
	if !strings.Contains(h.model.screen(), "▸ claude       el de Claude Code                                        ▱▱▱▱▱   por defecto  claude  •") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.typeText("s")
	// Solo cambia lo tocado: el principal y un uso que esta versión no conoce siguen guardados.
	want := map[string]any{"schema": 1.0, "agents": map[string]any{
		"principal": map[string]any{"model": "openai-codex/gpt-6-luna", "thinking": "low"},
		"futuro":    map[string]any{"model": "a/b", "thinking": "low"},
	}}
	if got := h.settings(); !reflect.DeepEqual(got, want) {
		t.Fatalf("guardado: %v", got)
	}
	screen := h.model.screen()
	if !strings.Contains(screen, "· riesgo: valor del paquete · desde el próximo encargo") || !strings.Contains(screen, "· claude: esfuerzo por defecto · al abrir Claude") {
		t.Fatalf("pantalla:\n%s", screen)
	}
}

func TestModelsPanelClaudeOnlyHasEffort(t *testing.T) {
	h := modelling(t, 104, 24)
	h.openModels()
	h.down(6)
	// enter no abre catálogo: Claude usa el modelo de Claude Code.
	h.key(tea.KeyEnter, 0)
	if h.model.models.picking || !strings.Contains(h.model.screen(), "▰▱▱▱▱   low          ajuste  •") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.key(tea.KeyLeft, 0)
	h.key(tea.KeyLeft, 0)
	if !strings.Contains(h.model.screen(), "▰▰▰▰▰   max          ajuste  •") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.typeText("s")
	if got := h.settings(); !reflect.DeepEqual(got["claude"], map[string]any{"effort": "max"}) || len(got["agents"].(map[string]any)) != 0 {
		t.Fatalf("guardado: %v", got)
	}
	if !strings.Contains(h.model.screen(), "· claude: max · al abrir Claude") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
}

// El esfuerzo recorre solo los niveles del modelo, y al cambiar de modelo se ajusta al más cercano.
func TestModelsPanelEffortFollowsTheModel(t *testing.T) {
	h := modelling(t, 104, 24)
	h.openModels()
	// El enrutador solo tiene medium: no hay a dónde moverse y no queda marcado como cambio.
	h.typeText("e")
	h.key(tea.KeyLeft, 0)
	if strings.Contains(h.model.screen(), "•") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	// Mecánico en Luna admite «off»; al pasar a Sol 6.2, que no lo admite, sube a minimal.
	h.down(2)
	for range 4 {
		h.key(tea.KeyLeft, 0)
	}
	if !strings.Contains(h.model.screen(), "▸ mecánico     openai-codex/gpt-6-luna                                  ▰▱▱▱▱▱▱ off          ajuste  •") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	// Desde el primer nivel, hacia atrás se da la vuelta.
	h.key(tea.KeyLeft, 0)
	if !strings.Contains(h.model.screen(), "▰▰▰▰▰▰▰ max ") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.key(tea.KeyRight, 0)
	h.key(tea.KeyEnter, 0)
	h.typeText("6.2")
	h.key(tea.KeyEnter, 0)
	if !strings.Contains(h.model.screen(), "▸ mecánico     openai-codex/gpt-6.2-sol                                 ▰▰▱▱▱▱▱ minimal      ajuste  •") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	// Un modelo que no razona solo tiene «off», venga de donde venga.
	h.down(1)
	h.key(tea.KeyEnter, 0)
	h.typeText("eco")
	h.key(tea.KeyEnter, 0)
	h.typeText("e")
	if !strings.Contains(h.model.screen(), "▸ ordinario    local/eco                                                ▰▱▱▱▱▱▱ off          ajuste  •") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
}

func TestModelsCatalogFiltersAsYouType(t *testing.T) {
	h := modelling(t, 104, 22)
	h.openModels()
	h.down(4)
	h.key(tea.KeyEnter, 0)
	// Una clase no puede enrutar al enrutador: no se ofrece. El cursor empieza en lo que hay.
	h.expectScreen(`
  n_ein   modelos                                                                   proyecto · preview

  // 002  MODELO  para riesgo · 2 de 4

  openai-codex/gpt-6-luna        GPT-6 Luna           272K
▸ openai-codex/gpt-6.2-sol       GPT-6.2 Sol          500K  actual
  claude-bridge/claude-opus-5-5  Claude Opus 5.5 1M     1M
  local/eco                      Eco                   32K









  ────────────────────────────────────────────────────────────────────────────────────────────────────
  ▸ escribe para filtrar

  ↑↓ mover · enter elige · esc vuelve
`)
	// Varias palabras, en cualquier orden y sin distinguir mayúsculas; también por el nombre.
	h.typeText("OPUS claude")
	screen := h.model.screen()
	if !strings.Contains(screen, "  ▸ OPUS claude█\n") || !strings.Contains(screen, "▸ claude-bridge/claude-opus-5-5 ") || strings.Contains(screen, "gpt-6") || !strings.Contains(screen, "1 de 1") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	h.typeText("zz")
	if !strings.Contains(h.model.screen(), "sin coincidencias") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	// enter sin coincidencias no elige nada; al borrar vuelve lo que había.
	h.key(tea.KeyEnter, 0)
	if !h.model.models.picking {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.key(tea.KeyBackspace, 0)
	h.key(tea.KeyBackspace, 0)
	h.key(tea.KeyEnter, 0)
	if !strings.Contains(h.model.screen(), "▸ riesgo       claude-bridge/claude-opus-5-5 ") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	// esc en el catálogo vuelve a la tabla sin tocar la fila.
	h.down(1)
	h.key(tea.KeyEnter, 0)
	h.typeText("luna")
	h.key(tea.KeyEscape, 0)
	if h.model.models == nil || h.model.models.picking || !strings.Contains(h.model.screen(), "▸ abierto      openai-codex/gpt-6.2-sol ") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	// El principal y la sesión sí pueden ser el enrutador.
	h.key(tea.KeyUp, 0)
	h.key(tea.KeyUp, 0)
	h.key(tea.KeyUp, 0)
	h.key(tea.KeyUp, 0)
	h.key(tea.KeyEnter, 0)
	if !strings.Contains(h.model.screen(), "▸ nein/auto ") || !strings.Contains(h.model.screen(), "para principal · 1 de 5") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
}

// Al borrar todo lo escrito el cursor vuelve al modelo que la fila ya tiene, no al primero.
func TestModelsCatalogCursorReturnsToTheCurrentModel(t *testing.T) {
	h := modelling(t, 104, 24)
	h.openModels()
	h.down(4)
	h.key(tea.KeyEnter, 0)
	h.typeText("lu")
	if !strings.Contains(h.model.screen(), "▸ openai-codex/gpt-6-luna ") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.key(tea.KeyBackspace, 0)
	h.key(tea.KeyBackspace, 0)
	if screen := h.model.screen(); !strings.Contains(screen, "▸ openai-codex/gpt-6.2-sol ") || !strings.Contains(screen, "2 de 4") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	h.typeText("lu")
	h.key('u', tea.ModCtrl)
	if !strings.Contains(h.model.screen(), "▸ openai-codex/gpt-6.2-sol ") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
}

func TestModelsCatalogTakesAModelPiDoesNotList(t *testing.T) {
	h := modelling(t, 104, 24)
	h.openModels()
	h.down(3)
	h.key(tea.KeyEnter, 0)
	h.typeText("openai/gpt-7-prueba")
	if !strings.Contains(h.model.screen(), "▸ usar openai/gpt-7-prueba tal cual") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.key(tea.KeyEnter, 0)
	// De un modelo que no está en el catálogo no se saben los niveles: se ofrecen todos.
	h.key(tea.KeyLeft, 0)
	h.key(tea.KeyLeft, 0)
	h.key(tea.KeyLeft, 0)
	if !strings.Contains(h.model.screen(), "▸ ordinario    openai/gpt-7-prueba                                      ▰▱▱▱▱▱▱ off          ajuste  •") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	// Lo que no tiene forma de proveedor/modelo no se ofrece.
	h.key(tea.KeyEnter, 0)
	h.typeText("gpt-7 prueba")
	if strings.Contains(h.model.screen(), "tal cual") || !strings.Contains(h.model.screen(), "sin coincidencias") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	// Un id que ya está en el catálogo es ese modelo, no otro escrito a mano.
	for range len("gpt-7 prueba") {
		h.key(tea.KeyBackspace, 0)
	}
	h.typeText("local/eco")
	if strings.Contains(h.model.screen(), "tal cual") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
}

func TestModelsPanelKeepsOutOfABrokenSettingsFile(t *testing.T) {
	h := modelling(t, 104, 24)
	broken := `{"schema":1,"agents":{"riesgo":{"model":"bad model","thinking":"high"}}}`
	h.keep(broken)
	h.openModels()
	screen := h.model.screen()
	// Solo queda la fila de la sesión, con el motivo a la vista.
	if !strings.Contains(screen, "▸ sesión ") || strings.Contains(screen, "principal") || !strings.Contains(screen, "los ajustes guardados no se pueden editar aquí: models.json inválido: riesgo") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	h.key(tea.KeyEnter, 0)
	h.typeText("luna")
	h.key(tea.KeyEnter, 0)
	h.typeText("s")
	if h.engine.model != "openai-codex/gpt-6-luna" {
		t.Fatalf("modelo: %q", h.engine.model)
	}
	if data, _ := os.ReadFile(os.Getenv("N_EIN_MODELS_FILE")); string(data) != broken {
		t.Fatalf("el fichero cambió: %s", data)
	}
}

func TestModelsPanelStaysOpenWhenSavingFails(t *testing.T) {
	h := modelling(t, 104, 24)
	h.openModels()
	h.typeText("e")
	h.down(4)
	h.typeText("e")
	// Alguien deja el fichero ilegible entre abrir y guardar.
	h.keep(`{roto`)
	h.typeText("s")
	screen := h.model.screen()
	if h.model.models == nil || !strings.Contains(screen, "× models.json inválido") || !strings.Contains(screen, "xhigh        ajuste  •") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	// Nada se aplicó a medias: la sesión tampoco cambió.
	if h.engine.model != "" || h.engine.stats.Thinking != "medium" {
		t.Fatalf("modelo %q, esfuerzo %q", h.engine.model, h.engine.stats.Thinking)
	}
	if data, _ := os.ReadFile(os.Getenv("N_EIN_MODELS_FILE")); string(data) != `{roto` {
		t.Fatalf("el fichero cambió: %s", data)
	}
}

func TestModelsPanelSaysWhenPiRefusesTheModel(t *testing.T) {
	h := modelling(t, 104, 24)
	h.engine.rejected = errors.New("Model not found: openai-codex/gpt-6-luna")
	h.openModels()
	h.key(tea.KeyEnter, 0)
	h.typeText("luna")
	h.key(tea.KeyEnter, 0)
	h.typeText("s")
	screen := h.model.screen()
	if !strings.Contains(screen, "× Model not found: openai-codex/gpt-6-luna") || strings.Contains(screen, "· modelo:") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	if h.engine.stats.Thinking != "medium" {
		t.Fatalf("el esfuerzo se fijó sobre un modelo rechazado: %q", h.engine.stats.Thinking)
	}
}

// Sin paquete (o sin su runtime.json) no hay tabla que enseñar: queda el modelo de la sesión.
func TestModelsPanelWithoutAPackageOnlyHasTheSession(t *testing.T) {
	h := modelling(t, 104, 24)
	h.model.options.Package = ""
	h.openModels()
	screen := h.model.screen()
	if !strings.Contains(screen, "▸ sesión ") || strings.Contains(screen, "principal") || strings.Contains(screen, "no se pueden editar") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	h.model.models = nil
	h.model.options.Package = t.TempDir()
	h.openModels()
	if screen := h.model.screen(); strings.Contains(screen, "principal") || !strings.Contains(screen, "no se pueden editar aquí") {
		t.Fatalf("pantalla:\n%s", screen)
	}
}

// El panel de Pi no cruza por RPC: quien escribe su nombre llega al de aquí.
func TestPiModelsCommandOpensThisPanel(t *testing.T) {
	h := modelling(t, 104, 24)
	h.typeText("/nein:models")
	h.key(tea.KeyEnter, 0)
	if h.model.models == nil || len(h.engine.prompts) != 0 {
		t.Fatalf("encargos %q\n%s", h.engine.prompts, h.model.screen())
	}
}

// Una pregunta de Pi se contesta antes; el panel sigue donde estaba, con su borrador.
func TestModelsPanelYieldsToAQuestion(t *testing.T) {
	h := modelling(t, 104, 24)
	h.openModels()
	h.down(2)
	h.typeText("e")
	h.ask(engine.Question{ID: "q1", Method: engine.AskConfirm, Title: "Comando destructivo", Message: "rm -rf victima"})
	if screen := h.model.screen(); !strings.Contains(screen, "COMANDO DESTRUCTIVO") || strings.Contains(screen, "MODELOS") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	// La rueda, con la pregunta abierta, es de la conversación: no recorre la tabla que hay debajo.
	h.send(tea.MouseWheelMsg{Button: tea.MouseWheelDown})
	h.send(tea.MouseWheelMsg{Button: tea.MouseWheelDown})
	h.key(tea.KeyEnter, 0)
	if screen := h.model.screen(); !strings.Contains(screen, "▸ mecánico     openai-codex/gpt-6-luna                                  ▰▰▰▰▰▰▱ xhigh        ajuste  •") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	if answer, ok := h.engine.answers["q1"]; !ok || answer != engine.Confirm(false) {
		t.Fatalf("respuesta: %v", h.engine.answers)
	}
}

// La rueda recorre las filas de la tabla y los modelos del catálogo; no cambia nada por sí sola.
func TestWheelMovesThroughTheModelsPanel(t *testing.T) {
	h := modelling(t, 104, 24)
	h.openModels()
	h.send(tea.MouseWheelMsg{Button: tea.MouseWheelDown})
	h.send(tea.MouseWheelMsg{Button: tea.MouseWheelDown})
	if !strings.Contains(h.model.screen(), "▸ mecánico ") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.key(tea.KeyEnter, 0)
	h.send(tea.MouseWheelMsg{Button: tea.MouseWheelDown})
	if screen := h.model.screen(); !strings.Contains(screen, "▸ openai-codex/gpt-6.2-sol ") || !strings.Contains(screen, "2 de 4") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	h.send(tea.MouseWheelMsg{Button: tea.MouseWheelUp})
	h.key(tea.KeyEscape, 0)
	if h.model.models.dirty() || h.model.scroll != 0 {
		t.Fatalf("la rueda cambió algo:\n%s", h.model.screen())
	}
}

// En cualquier tamaño que la interfaz admite, la tabla y el catálogo caben en su ancho.
func TestModelsPanelFitsNarrowScreens(t *testing.T) {
	for _, size := range [][2]int{{40, 12}, {58, 16}, {80, 24}, {120, 34}, {200, 50}} {
		h := modelling(t, size[0], size[1])
		h.keep(`{"schema":1,"agents":{"abierto":{"model":"claude-bridge/claude-opus-5-5","thinking":"max"}}}`)
		h.openModels()
		check := func(what string) {
			t.Helper()
			lines := h.screen()
			if len(lines) != size[1] {
				t.Fatalf("%dx%d %s: %d líneas", size[0], size[1], what, len(lines))
			}
			for _, line := range lines {
				if ansi.StringWidth(line) > size[0] {
					t.Fatalf("%dx%d %s: línea de %d columnas: %q", size[0], size[1], what, ansi.StringWidth(line), line)
				}
			}
		}
		check("tabla")
		// Aunque se estreche, de cada uso se ve qué modelo tiene y con qué esfuerzo; en una
		// pantalla baja, al llegar a él con el cursor.
		for row, parts := range [][]string{
			{"sesión", "auto", "medium"}, {"principal", "auto", "medium"}, {"mecánico", "gpt-6-luna", "high"},
			{"ordinario", "gpt-6.2-sol", "medium"}, {"riesgo", "gpt-6.2-sol", "high"}, {"abierto", "claude-opus-5-5", "max"},
		} {
			if row > 0 {
				h.key(tea.KeyDown, 0)
			}
			var focused string
			for _, line := range h.screen() {
				if strings.HasPrefix(line, "▸ "+parts[0]) {
					focused = line
				}
			}
			for _, part := range parts {
				if !strings.Contains(focused, part) {
					t.Fatalf("%dx%d fila %q sin %q:\n%s", size[0], size[1], parts[0], part, h.model.screen())
				}
			}
			check("fila " + parts[0])
		}
		h.typeText("e")
		if !strings.Contains(h.model.screen(), "•") {
			t.Fatalf("%dx%d sin marca de cambio:\n%s", size[0], size[1], h.model.screen())
		}
		h.key(tea.KeyEnter, 0)
		check("catálogo")
		if screen := h.model.screen(); !strings.Contains(screen, "claude-opus-5-5") || !strings.Contains(screen, "▸ ") {
			t.Fatalf("%dx%d catálogo:\n%s", size[0], size[1], screen)
		}
	}
}

// Un catálogo más largo que la pantalla enseña la ventana que contiene el cursor.
func TestModelsCatalogScrollsWithTheCursor(t *testing.T) {
	h := modelling(t, 104, 14)
	var many []engine.ModelInfo
	for index := range 30 {
		many = append(many, engine.ModelInfo{Provider: "prueba", ID: "modelo-" + string(rune('a'+index%26)) + string(rune('0'+index/26)), Levels: allLevels})
	}
	h.engine.models = many
	h.openModels()
	h.key(tea.KeyEnter, 0)
	h.down(40)
	screen := h.model.screen()
	if !strings.Contains(screen, "▸ prueba/modelo-d1") || !strings.Contains(screen, "30 de 30") || strings.Contains(screen, "modelo-a0") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	for range 40 {
		h.key(tea.KeyUp, 0)
	}
	if screen := h.model.screen(); !strings.Contains(screen, "▸ prueba/modelo-a0") || !strings.Contains(screen, "1 de 30") {
		t.Fatalf("pantalla:\n%s", screen)
	}
}

// ----------------------------------------------------------------------------
// PERFILES
// ----------------------------------------------------------------------------

const twoProfiles = `{"schema":1,
	"agents":{"principal":{"model":"claude-bridge/claude-opus-5-5","thinking":"medium"},"riesgo":{"model":"claude-bridge/claude-opus-5-5","thinking":"high"}},
	"profile":"todo claude",
	"profiles":{
		"chatgpt":{"principal":{"model":"openai-codex/gpt-6.2-sol","thinking":"high"}},
		"todo claude":{"principal":{"model":"claude-bridge/claude-opus-5-5","thinking":"medium"},"riesgo":{"model":"claude-bridge/claude-opus-5-5","thinking":"high"}}}}`

func (h *harness) expectOnScreen(texts ...string) {
	h.t.Helper()
	screen := h.model.screen()
	for _, text := range texts {
		if !strings.Contains(screen, text) {
			h.t.Fatalf("falta %q:\n%s", text, screen)
		}
	}
}

func TestModelsPanelSavesTheTableAsAProfile(t *testing.T) {
	h := modelling(t, 104, 24)
	opus := map[string]any{"model": "claude-bridge/claude-opus-5-5", "thinking": "high"}
	h.keep(`{"schema":1,"agents":{"abierto":{"model":"claude-bridge/claude-opus-5-5","thinking":"high"}}}`)
	h.openModels()
	// Una tabla con ajustes y sin perfil no tiene nombre; sin perfil activo no hay nada que renombrar ni borrar.
	h.expectOnScreen("// 001  MODELOS  perfil sin nombre   p cambia · g guarda como")
	if strings.Contains(h.model.screen(), "renombra") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.typeText("g")
	h.expectOnScreen("▸ nombre del perfil", "enter guarda · esc vuelve")
	// Un nombre que no vale deja el campo abierto con el motivo.
	h.typeText("paquete")
	h.key(tea.KeyEnter, 0)
	h.expectOnScreen("× nombre no válido", "▸ paquete")
	h.key('u', tea.ModCtrl)
	h.typeText("mixto")
	h.key(tea.KeyEnter, 0)
	h.expectOnScreen("MODELOS  perfil mixto •   p cambia · g guarda como · n renombra · x borra")
	if got := h.settings(); !reflect.DeepEqual(got, map[string]any{"schema": 1.0, "agents": map[string]any{"abierto": opus}}) {
		t.Fatalf("se escribió antes de guardar: %v", got)
	}
	h.typeText("s")
	want := map[string]any{"schema": 1.0, "agents": map[string]any{"abierto": opus}, "profile": "mixto", "profiles": map[string]any{"mixto": map[string]any{"abierto": opus}}}
	if got := h.settings(); !reflect.DeepEqual(got, want) {
		t.Fatalf("guardado: %v", got)
	}
	// Se anuncia el perfil, no cada fila: ninguna cambió.
	h.expectOnScreen("· perfil: mixto · clases desde el próximo encargo, principal al abrir la próxima sesión")
	if h.model.models != nil || strings.Contains(h.model.screen(), "abierto:") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
}

func TestModelsPanelSwitchesProfile(t *testing.T) {
	h := modelling(t, 104, 24)
	h.keep(twoProfiles)
	h.openModels()
	h.expectOnScreen("MODELOS  perfil todo claude   p cambia", "principal    claude-bridge/claude-opus-5-5")
	// La rueda: paquete, los guardados por orden y vuelta a empezar.
	h.typeText("p")
	h.expectOnScreen("perfil paquete •", "principal    nein/auto", "riesgo       openai-codex/gpt-6.2-sol")
	h.typeText("p")
	h.expectOnScreen("perfil chatgpt •", "principal    openai-codex/gpt-6.2-sol                                 ▰▰▰▰▰▱▱ high         ajuste  •")
	before := h.settings()
	h.typeText("s")
	got := h.settings()
	sol := map[string]any{"model": "openai-codex/gpt-6.2-sol", "thinking": "high"}
	// La tabla efectiva, la que lee el enrutador, es la del perfil; el otro queda como estaba.
	if got["profile"] != "chatgpt" || !reflect.DeepEqual(got["agents"], map[string]any{"principal": sol}) ||
		!reflect.DeepEqual(got["profiles"], before["profiles"]) {
		t.Fatalf("guardado: %v", got)
	}
	// Cambiar de perfil no toca el modelo de esta conversación: el encargo en curso conserva el suyo.
	if h.engine.model != "" || strings.Count(h.model.screen(), "perfil: chatgpt") != 1 || strings.Contains(h.model.screen(), "principal: ") {
		t.Fatalf("modelo %q\n%s", h.engine.model, h.model.screen())
	}
	// Sin cambios al volver a abrir.
	h.openModels()
	if strings.Contains(h.model.screen(), "•") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
}

func TestModelsPanelEditsRenamesAndDeletesProfiles(t *testing.T) {
	h := modelling(t, 104, 24)
	h.keep(twoProfiles)
	h.openModels()
	// Lo editado en un perfil sigue en él tras pasar por los otros.
	h.down(4)
	h.typeText("e")
	h.typeText("ppp")
	h.expectOnScreen("perfil todo claude", "▸ riesgo       claude-bridge/claude-opus-5-5                            ▰▰▰▰▰▰▱ xhigh        ajuste  •")
	// Guardar como no pisa otro perfil.
	h.typeText("g")
	h.typeText("chatgpt")
	h.key(tea.KeyEnter, 0)
	h.expectOnScreen("× ya hay un perfil «chatgpt»")
	h.key(tea.KeyEscape, 0)
	// Renombrar parte del nombre que tiene y no puede pisar otro perfil.
	h.typeText("n")
	h.expectOnScreen("▸ todo claude")
	h.key('u', tea.ModCtrl)
	h.typeText("chatgpt")
	h.key(tea.KeyEnter, 0)
	h.expectOnScreen("× ya hay un perfil «chatgpt»")
	h.key('u', tea.ModCtrl)
	h.typeText("claude")
	h.key(tea.KeyEscape, 0)
	h.expectOnScreen("perfil todo claude")
	h.typeText("n")
	h.key('u', tea.ModCtrl)
	h.typeText("claude")
	h.key(tea.KeyEnter, 0)
	h.expectOnScreen("perfil claude •")
	h.typeText("s")
	got := h.settings()
	xhigh := map[string]any{"model": "claude-bridge/claude-opus-5-5", "thinking": "xhigh"}
	profiles, _ := got["profiles"].(map[string]any)
	if got["profile"] != "claude" || len(profiles) != 2 || !reflect.DeepEqual(profiles["claude"].(map[string]any)["riesgo"], xhigh) ||
		!reflect.DeepEqual(got["agents"].(map[string]any)["riesgo"], xhigh) {
		t.Fatalf("guardado: %v", got)
	}
	// Borrar el activo deja la tabla sin nombre, con sus modelos; esc sin guardar no borra nada.
	h.openModels()
	h.typeText("x")
	h.expectOnScreen("perfil sin nombre •", "riesgo       claude-bridge/claude-opus-5-5")
	h.key(tea.KeyEscape, 0)
	h.expectOnScreen("cambios sin guardar")
	h.key(tea.KeyEscape, 0)
	if !reflect.DeepEqual(h.settings(), got) {
		t.Fatalf("guardado: %v", h.settings())
	}
	h.openModels()
	h.typeText("xs")
	got = h.settings()
	if _, active := got["profile"]; active || len(got["profiles"].(map[string]any)) != 1 || !reflect.DeepEqual(got["agents"].(map[string]any)["riesgo"], xhigh) {
		t.Fatalf("guardado: %v", got)
	}
}

// La tabla sin nombre no se pierde al asomarse a un perfil: la rueda vuelve a ella.
func TestModelsPanelKeepsTheUnnamedTableWhileBrowsingProfiles(t *testing.T) {
	h := modelling(t, 104, 24)
	h.keep(`{"schema":1,"agents":{"abierto":{"model":"claude-bridge/claude-opus-5-5","thinking":"high"}},"profiles":{"chatgpt":{"principal":{"model":"openai-codex/gpt-6.2-sol","thinking":"high"}}}}`)
	h.openModels()
	h.typeText("p")
	// El paquete tampoco es un perfil guardado: lo que cambia son las filas.
	h.expectOnScreen("perfil paquete   p cambia", "abierto      openai-codex/gpt-6.2-sol                                 ▰▰▰▰▰▱▱ high         paquete •")
	h.typeText("p")
	h.expectOnScreen("perfil chatgpt •")
	h.typeText("p")
	h.expectOnScreen("perfil sin nombre   p cambia", "abierto      claude-bridge/claude-opus-5-5")
	if h.model.models.dirty() {
		t.Fatalf("de vuelta donde estaba, no hay nada que guardar:\n%s", h.model.screen())
	}
}

func TestModelsPanelWithoutSettingsHasNoProfiles(t *testing.T) {
	h := modelling(t, 104, 24)
	h.keep(`{roto`)
	h.openModels()
	h.typeText("pgx")
	if strings.Contains(h.model.screen(), "perfil") || h.model.models.naming != "" {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
}

// Al activar otro perfil la tabla entera pasa a ser la suya, también la fila que otro cambió
// con el panel abierto: el perfil activo y la tabla efectiva no pueden quedar distintos.
func TestModelsPanelProfileSwitchWritesTheWholeTable(t *testing.T) {
	h := modelling(t, 104, 24)
	h.keep(twoProfiles)
	h.openModels()
	h.keep(strings.Replace(twoProfiles, `"agents":{`, `"agents":{"ordinario":{"model":"openai-codex/gpt-6-luna","thinking":"low"},`, 1))
	h.typeText("pps")
	got := h.settings()
	sol := map[string]any{"principal": map[string]any{"model": "openai-codex/gpt-6.2-sol", "thinking": "high"}}
	if !reflect.DeepEqual(got["agents"], sol) || !reflect.DeepEqual(got["profiles"].(map[string]any)["chatgpt"], sol) {
		t.Fatalf("guardado: %v", got)
	}
}
