package reviewer

// =============================================================================
// [FLOW] ABRIR CUANDO NO HAY TERMINAL DELANTE
// Lo piden el agente al acabar una revisión o los comandos de Pi y Claude: su
// terminal está ocupada, así que la TUI no puede abrirse aquí. Dentro de
// Herdr va a una pestaña nueva con foco, o se enfoca la que ya enseñaba esa
// rama; fuera, se dice qué escribir. Nunca una ventana gráfica: por SSH
// saldría en la pantalla del Mac mini, no en la del usuario.
// =============================================================================

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"n_ein/internal/layout"
)

// Launch es lo que la pestaña nueva ejecuta: el launcher del mismo paquete y su entorno.
type Launch struct {
	Launcher    string
	PackageRoot string
	Chain       string
	Env         []string
}

// Origin es el panel del agente que pidió abrir el revisor: a quien `a` devuelve la selección.
// Socket y Session solo los lleva `nein tui`: su canal directo y la conversación que tenía abierta.
type Origin struct {
	Pane    string `json:"pane"`
	Tab     string `json:"tab"`
	At      string `json:"at"`
	Socket  string `json:"socket,omitempty"`
	Session string `json:"session,omitempty"`
}

func tabLabel(found Found) string {
	return "revisor · " + filepath.Base(found.Repo) + "/" + found.Name
}

func originKey(found Found) string {
	return found.Repo + "#" + found.Name
}

// quote entrecomilla para fish y para sh; una ruta con comilla o barra invertida no se arriesga.
func quote(text string) (string, bool) {
	if text == "" || strings.ContainsAny(text, "'\\\n") {
		return "", false
	}
	return "'" + text + "'", true
}

func (l Launch) command(repo string) (string, bool) {
	parts := []string{"exec"}
	for _, value := range []string{l.Launcher, "--root", l.PackageRoot, "--project", repo, "previewer"} {
		if strings.HasPrefix(value, "-") || value == "previewer" {
			parts = append(parts, value)
			continue
		}
		quoted, ok := quote(value)
		if !ok {
			return "", false
		}
		parts = append(parts, quoted)
	}
	if l.Chain != "" {
		quoted, ok := quote(l.Chain)
		if !ok {
			return "", false
		}
		parts = append(parts, "--chain", quoted)
	}
	return strings.Join(parts, " "), true
}

// manual es la orden que el usuario escribe en una terminal cuando no hay Herdr.
func manual(found Found, chain string) string {
	command := "nein --project " + found.Repo + " previewer"
	if quoted, ok := quote(found.Repo); ok {
		command = "nein --project " + quoted + " previewer"
	}
	if chain != "" {
		command += " --chain " + chain
	}
	return "// 003 REVISOR · ábrelo en una terminal: " + command
}

// OpenElsewhere abre la TUI fuera de esta terminal y dice dónde quedó.
func OpenElsewhere(h Herdr, inHerdr bool, found Found, launch Launch, origins string) string {
	if !inHerdr {
		return manual(found, launch.Chain)
	}
	label := tabLabel(found)
	remember := func() {
		if h.Pane != "" {
			origin := Origin{Pane: h.Pane, Tab: h.Tab, At: time.Now().UTC().Format(time.RFC3339Nano)}
			// Desde `nein tui` se apunta además su socket y la conversación abierta: Herdr no siempre la reconoce.
			if socket := os.Getenv(ReviewSocket); socket != "" && os.Getenv("N_EIN_SESSION_UI") == "rpc" {
				data, _ := os.ReadFile(os.Getenv("N_EIN_RESUME_FILE"))
				if session, _, _ := strings.Cut(string(data), "\n"); session != "" {
					origin.Socket, origin.Session = socket, session
				}
			}
			_ = RecordOrigin(origins, originKey(found), origin)
		}
	}
	tabs, err := h.Tabs()
	if err == nil {
		for _, tab := range tabs {
			if tab.Label == label {
				if err = h.Focus(tab.ID); err == nil {
					remember()
					return fmt.Sprintf("// 003 REVISOR · enfocada la pestaña «%s» de Herdr", label)
				}
				break
			}
		}
	}
	command, ok := launch.command(found.Repo)
	if err == nil && !ok {
		err = fmt.Errorf("la ruta no se puede pasar con seguridad a la pestaña")
	}
	if err == nil {
		var pane string
		if _, pane, err = h.CreateTab(found.Repo, label, launch.Env); err == nil {
			err = h.RunIn(pane, command)
		}
	}
	if err != nil {
		return manual(found, launch.Chain) + "\n▏ Herdr no la abrió: " + err.Error()
	}
	remember()
	return fmt.Sprintf("// 003 REVISOR · abierto en la pestaña «%s» de Herdr", label)
}

// OriginsPath es el registro de orígenes del canal: `~/.n_ein/<canal>/previewer/herdr-origins.json`.
func OriginsPath(packageRoot string, env func(string) string) (string, error) {
	channel := env("N_EIN_CHANNEL")
	if channel == "" {
		channel = "dev"
		if marker, err := os.ReadFile(filepath.Join(packageRoot, ".n-ein-channel")); err == nil {
			channel = strings.TrimSpace(string(marker))
		}
	}
	if channel != "dev" && channel != "preview" && channel != "stable" {
		return "", fmt.Errorf("canal inválido: %s", channel)
	}
	root, err := layout.Root()
	if err != nil {
		return "", err
	}
	return filepath.Join(root, channel, "previewer", "herdr-origins.json"), nil
}

func readOrigins(path string) map[string]Origin {
	origins := map[string]Origin{}
	if data, err := os.ReadFile(path); err == nil {
		_ = json.Unmarshal(data, &origins)
	}
	return origins
}

// RecordOrigin guarda el panel de origen de una rama con escritura atómica.
func RecordOrigin(path, key string, origin Origin) error {
	origins := readOrigins(path)
	origins[key] = origin
	data, err := json.MarshalIndent(origins, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	temp, err := os.CreateTemp(filepath.Dir(path), ".herdr-origins-*")
	if err != nil {
		return err
	}
	defer os.Remove(temp.Name())
	if _, err := temp.Write(append(data, '\n')); err != nil {
		temp.Close()
		return err
	}
	if err := temp.Chmod(0o600); err != nil {
		temp.Close()
		return err
	}
	if err := temp.Close(); err != nil {
		return err
	}
	return os.Rename(temp.Name(), path)
}

func ReadOrigin(path, key string) (Origin, bool) {
	origin, ok := readOrigins(path)[key]
	return origin, ok && origin.Pane != ""
}
