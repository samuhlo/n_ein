// Package models lee los ajustes de modelos de un canal.
package models

// =============================================================================
// [DATA] AJUSTES DE MODELOS DEL CANAL
// models.json guarda lo que el usuario fijó sobre los valores del paquete: el
// modelo principal, el de cada clase de encargo y el esfuerzo de Claude, y los
// perfiles: juegos de modelos con nombre entre los que cambiar. Vive
// en la carpeta del canal y sobrevive al reemplazo del código instalado. Lo
// escriben los paneles de modelos (pi-package/models.ts); el launcher solo lo
// lee, con las mismas reglas: tests/fixtures/models-settings.json y
// models-profiles.json fijan el formato para los dos lados.
// =============================================================================

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"unicode/utf8"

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
	// Thinking son los niveles de razonamiento, de menos a más.
	Thinking = []string{"off", "minimal", "low", "medium", "high", "xhigh", "max"}
	// ClaudeEffort son los niveles que acepta Claude Code.
	ClaudeEffort = []string{"low", "medium", "high", "xhigh", "max"}

	identifier  = regexp.MustCompile(`^[A-Za-z0-9._-]+/[A-Za-z0-9._:/+-]+$`)
	profileName = regexp.MustCompile(`^[\p{L}\p{N}][\p{L}\p{N} _.-]*$`)
)

// PackageProfile es el nombre que los paneles dan a los valores del paquete; ningún perfil guardado puede llamarse así.
const PackageProfile = "paquete"

// maxProfileName cabe en una fila del panel y en la pregunta del límite de uso.
const maxProfileName = 24

// ValidProfileName dice si un perfil se puede llamar así: letras, cifras, espacios y `_.-`.
func ValidProfileName(name string) bool {
	return profileName.MatchString(name) && utf8.RuneCountInString(name) <= maxProfileName &&
		strings.TrimSpace(name) == name && !strings.EqualFold(name, PackageProfile)
}

// ValidModel dice si un id tiene la forma `proveedor/modelo`.
func ValidModel(id string) bool { return identifier.MatchString(id) }

// Valid dice si la elección se puede guardar.
func (c Choice) Valid() bool {
	return ValidModel(c.Model) && slices.Contains(Thinking, c.Thinking)
}

// Saved es lo que el usuario fijó. Un uso que no está en Agents vale lo que diga el paquete;
// Claude vacío deja el esfuerzo a Claude Code.
//
// [DATA] Agents es la tabla efectiva, la única que leen el enrutador, el revisor y el launcher.
// Profiles guarda juegos con nombre y Profile dice cuál está activo.
type Saved struct {
	Agents   map[string]Choice
	Claude   string
	Profile  string
	Profiles map[string]map[string]Choice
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

// Read lee los ajustes guardados. Sin fichero no hay ninguno.
func Read(path string) (Saved, error) {
	saved := Saved{Agents: map[string]Choice{}}
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return saved, nil
	}
	if err != nil {
		return saved, err
	}
	var raw map[string]json.RawMessage
	var schema float64
	var agents map[string]json.RawMessage
	if json.Unmarshal(data, &raw) != nil || raw == nil || json.Unmarshal(raw["schema"], &schema) != nil || schema != 1 ||
		json.Unmarshal(raw["agents"], &agents) != nil || agents == nil {
		return saved, errInvalid
	}
	roles := make([]string, 0, len(agents))
	for role := range agents {
		roles = append(roles, role)
	}
	sort.Strings(roles)
	for _, role := range roles {
		var choice Choice
		if json.Unmarshal(agents[role], &choice) != nil || !choice.Valid() {
			return saved, invalid(role)
		}
		saved.Agents[role] = choice
	}
	if claude, ok := raw["claude"]; ok {
		var value struct {
			Effort string `json:"effort"`
		}
		if json.Unmarshal(claude, &value) != nil || !slices.Contains(ClaudeEffort, value.Effort) {
			return saved, invalid("claude")
		}
		saved.Claude = value.Effort
	}
	if profiles, ok := raw["profiles"]; ok {
		var byName map[string]map[string]Choice
		if json.Unmarshal(profiles, &byName) != nil || byName == nil {
			return saved, invalid("profiles")
		}
		for name, profile := range byName {
			if !ValidProfileName(name) || profile == nil {
				return saved, invalid("perfil " + name)
			}
			for _, choice := range profile {
				if !choice.Valid() {
					return saved, invalid("perfil " + name)
				}
			}
		}
		saved.Profiles = byName
	}
	if profile, ok := raw["profile"]; ok {
		if json.Unmarshal(profile, &saved.Profile) != nil || saved.Profiles[saved.Profile] == nil {
			return saved, invalid("profile")
		}
	}
	return saved, nil
}
