package main

import (
	"n_ein/internal/models"
)

type modelSelection = models.Choice

// [DATA] Los ajustes del canal sobreviven al reemplazo del paquete instalado.
// Devuelve la configuración efectiva y, por uso, de dónde viene su valor: runtime.json, models.json
// o el perfil activo.
func applyModelSelections(config runtimeConfig, channel string) (runtimeConfig, map[string]string, error) {
	sources := map[string]string{"principal": "runtime.json", "mecanico": "runtime.json", "ordinario": "runtime.json", "riesgo": "runtime.json", "abierto": "runtime.json"}
	path, err := models.Path(channel)
	if err != nil {
		return config, sources, err
	}
	saved, err := models.Read(path)
	if err != nil {
		return config, sources, err
	}
	// Claude no elige modelo en n_ein: solo su esfuerzo, con los niveles que acepta Claude Code.
	config.Claude.Effort = saved.Claude
	// La tabla se copia antes de tocarla: el mapa de runtime.json no debe cambiar por los ajustes del canal.
	source := "models.json"
	if saved.Profile != "" {
		source = "perfil " + saved.Profile
	}
	routing := make(map[string]modelSelection, len(config.Routing))
	for class, value := range config.Routing {
		routing[class] = value
	}
	config.Routing = routing
	for role, value := range saved.Agents {
		if role == models.Principal {
			config.Pi.Model, config.Pi.Thinking = value.Model, value.Thinking
		} else if _, ok := sources[role]; ok {
			config.Routing[role] = value
		} else {
			continue
		}
		sources[role] = source
	}
	return config, sources, nil
}
