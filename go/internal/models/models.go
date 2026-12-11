// Package models lee y escribe los ajustes de modelos de un canal.
package models

// =============================================================================
// [DATA] AJUSTES DE MODELOS DEL CANAL
// models.json guarda lo que el usuario fijó sobre los valores del paquete: el
// modelo principal, el de cada clase de encargo y el esfuerzo de Claude. Vive
// en la carpeta del canal y sobrevive al reemplazo del código instalado. Lo
// escriben también el panel /nein:models de Pi (pi-package/models.ts), con las
// mismas reglas: un fichero de ejemplo compartido por los tests de los dos
// lados (tests/fixtures/models-settings.json) fija el formato.
// =============================================================================

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"

	"n_ein/internal/layout"
)

// Choice es un modelo (`proveedor/id`) con su esfuerzo de razonamiento.
type Choice struct {
	Model    string `json:"model"`
	Thinking string `json:"thinking"`
}

// Principal es el uso del modelo con el que se abre una sesión; el resto de usos son las clases.
const Principal = "principal"

var (
	// Classes son las clases de encargo del enrutador, de la más barata de equivocar a la más abierta.
	Classes = []string{"mecanico", "ordinario", "riesgo", "abierto"}
	// Thinking son los niveles de razonamiento, de menos a más.
	Thinking = []string{"off", "minimal", "low", "medium", "high", "xhigh", "max"}
	// ClaudeEffort son los niveles que acepta Claude Code.
	ClaudeEffort = []string{"low", "medium", "high", "xhigh", "max"}

	identifier = regexp.MustCompile(`^[A-Za-z0-9._-]+/[A-Za-z0-9._:/+-]+$`)
)

// ValidModel dice si un id tiene la forma `proveedor/modelo`.
func ValidModel(id string) bool { return identifier.MatchString(id) }

// Valid dice si la elección se puede guardar.
func (c Choice) Valid() bool {
	return ValidModel(c.Model) && slices.Contains(Thinking, c.Thinking)
}

// Saved es lo que el usuario fijó. Un uso que no está en Agents vale lo que diga el paquete;
// Claude vacío deja el esfuerzo a Claude Code.
type Saved struct {
	Agents map[string]Choice
	Claude string
}

// Path es el fichero de ajustes del canal; N_EIN_MODELS_FILE lo sustituye.
func Path(channel string) (string, error) {
	if custom := os.Getenv("N_EIN_MODELS_FILE"); custom != "" {
		return custom, nil
	}
	home, err := layout.Root()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, channel, "models.json"), nil
}

var errInvalid = errors.New("models.json inválido")

func invalid(what string) error { return fmt.Errorf("%w: %s", errInvalid, what) }

// load devuelve el fichero entero, con las claves que esta versión no conoce, y lo que entiende de él.
func load(path string) (map[string]json.RawMessage, Saved, error) {
	saved := Saved{Agents: map[string]Choice{}}
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, saved, nil
	}
	if err != nil {
		return nil, saved, err
	}
	var raw map[string]json.RawMessage
	var schema float64
	var agents map[string]json.RawMessage
	if json.Unmarshal(data, &raw) != nil || raw == nil || json.Unmarshal(raw["schema"], &schema) != nil || schema != 1 ||
		json.Unmarshal(raw["agents"], &agents) != nil || agents == nil {
		return nil, saved, errInvalid
	}
	roles := make([]string, 0, len(agents))
	for role := range agents {
		roles = append(roles, role)
	}
	sort.Strings(roles)
	for _, role := range roles {
		var choice Choice
		if json.Unmarshal(agents[role], &choice) != nil || !choice.Valid() {
			return nil, saved, invalid(role)
		}
		saved.Agents[role] = choice
	}
	if claude, ok := raw["claude"]; ok {
		var value struct {
			Effort string `json:"effort"`
		}
		if json.Unmarshal(claude, &value) != nil || !slices.Contains(ClaudeEffort, value.Effort) {
			return nil, saved, invalid("claude")
		}
		saved.Claude = value.Effort
	}
	return raw, saved, nil
}

// Read lee los ajustes guardados. Sin fichero no hay ninguno.
func Read(path string) (Saved, error) {
	_, saved, err := load(path)
	return saved, err
}

// Update aplica un cambio sobre lo guardado y lo escribe de una vez. Un fichero que no se entiende
// no se pisa, y un cambio inválido no se guarda. Lo que change no toca queda como estaba.
func Update(path string, change func(*Saved)) error {
	raw, saved, err := load(path)
	if err != nil {
		return err
	}
	change(&saved)
	for role, choice := range saved.Agents {
		if !choice.Valid() {
			return fmt.Errorf("modelo o esfuerzo inválido: %s", role)
		}
	}
	if saved.Claude != "" && !slices.Contains(ClaudeEffort, saved.Claude) {
		return fmt.Errorf("esfuerzo de Claude inválido: %s", saved.Claude)
	}
	// Volver al paquete sin nada guardado no crea el fichero.
	if raw == nil && len(saved.Agents) == 0 && saved.Claude == "" {
		return nil
	}
	if raw == nil {
		raw = map[string]json.RawMessage{}
	}
	raw["schema"] = json.RawMessage("1")
	raw["agents"], _ = json.Marshal(saved.Agents)
	delete(raw, "claude")
	if saved.Claude != "" {
		raw["claude"], _ = json.Marshal(map[string]string{"effort": saved.Claude})
	}
	data, err := json.MarshalIndent(raw, "", "  ")
	if err != nil {
		return err
	}
	return replace(path, append(data, '\n'))
}

// replace deja el contenido en path sin que nadie llegue a leer un fichero a medias.
func replace(path string, data []byte) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	suffix := make([]byte, 8)
	if _, err := rand.Read(suffix); err != nil {
		return err
	}
	temporary := fmt.Sprintf("%s.%d.%s.tmp", path, os.Getpid(), hex.EncodeToString(suffix))
	if err := os.WriteFile(temporary, data, 0o600); err != nil {
		return err
	}
	if err := os.Rename(temporary, path); err != nil {
		os.Remove(temporary)
		return err
	}
	return nil
}

// Defaults son los valores del paquete por uso: el principal y cada clase que runtime.json define.
func Defaults(packageRoot string) (map[string]Choice, error) {
	data, err := os.ReadFile(filepath.Join(packageRoot, "runtime.json"))
	if err != nil {
		return nil, err
	}
	var config struct {
		Pi      Choice            `json:"pi"`
		Routing map[string]Choice `json:"routing"`
	}
	if err := json.Unmarshal(data, &config); err != nil {
		return nil, fmt.Errorf("runtime.json inválido: %w", err)
	}
	defaults := map[string]Choice{}
	if config.Pi.Valid() {
		defaults[Principal] = config.Pi
	}
	for _, class := range Classes {
		if choice, ok := config.Routing[class]; ok && choice.Valid() {
			defaults[class] = choice
		}
	}
	return defaults, nil
}
