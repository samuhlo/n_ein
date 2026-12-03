package reviewer

// =============================================================================
// [FLOW] HERDR
// Herdr organiza la terminal en pestañas y reconoce qué agente hay en cada
// panel. Se le habla por su CLI, que responde JSON. Solo dentro de Herdr
// (HERDR_ENV=1): fuera, nadie abre pestañas ni escribe en otro panel.
// =============================================================================

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os/exec"
	"strings"
	"time"
)

const herdrTimeout = 10 * time.Second

// Herdr es la sesión de Herdr desde la que se llama: su binario y el panel que llama.
type Herdr struct {
	Bin       string
	Workspace string
	Pane      string
	Tab       string
}

// DetectHerdr dice si este proceso corre dentro de un panel de Herdr con su CLI a mano.
func DetectHerdr(env func(string) string, lookPath func(string) (string, error)) (Herdr, bool) {
	if env("HERDR_ENV") != "1" || env("HERDR_WORKSPACE_ID") == "" {
		return Herdr{}, false
	}
	bin, err := lookPath("herdr")
	if err != nil {
		return Herdr{}, false
	}
	return Herdr{Bin: bin, Workspace: env("HERDR_WORKSPACE_ID"), Pane: env("HERDR_PANE_ID"), Tab: env("HERDR_TAB_ID")}, true
}

func (h Herdr) call(result any, args ...string) error {
	ctx, cancel := context.WithTimeout(context.Background(), herdrTimeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, h.Bin, args...)
	var stderr strings.Builder
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		// Los errores del servidor llegan como JSON por stderr: se enseña su mensaje, no el volcado.
		var failure struct {
			Error struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		if json.Unmarshal([]byte(stderr.String()), &failure) == nil && failure.Error.Message != "" {
			return errors.New(failure.Error.Message)
		}
		if detail := strings.TrimSpace(stderr.String()); detail != "" {
			return fmt.Errorf("herdr %s: %s", args[0], detail)
		}
		return fmt.Errorf("herdr %s: %w", args[0], err)
	}
	if result == nil {
		return nil
	}
	var envelope struct {
		Result json.RawMessage `json:"result"`
	}
	if err := json.Unmarshal(out, &envelope); err != nil || len(envelope.Result) == 0 {
		return fmt.Errorf("herdr %s: respuesta ilegible", args[0])
	}
	return json.Unmarshal(envelope.Result, result)
}

type herdrTab struct {
	ID    string `json:"tab_id"`
	Label string `json:"label"`
}

type herdrPane struct {
	ID string `json:"pane_id"`
}

// HerdrAgent es lo que Herdr sabe del agente de un panel.
type HerdrAgent struct {
	Agent  *string `json:"agent"`
	Status string  `json:"agent_status"`
	Cwd    *string `json:"cwd"`
	Pane   string  `json:"pane_id"`
	Tab    string  `json:"tab_id"`
}

func (h Herdr) Tabs() ([]herdrTab, error) {
	var result struct {
		Tabs []herdrTab `json:"tabs"`
	}
	err := h.call(&result, "tab", "list", "--workspace", h.Workspace)
	return result.Tabs, err
}

func (h Herdr) Focus(tab string) error {
	return h.call(nil, "tab", "focus", tab)
}

// CreateTab abre una pestaña con foco y devuelve su id y el de su panel.
func (h Herdr) CreateTab(cwd, label string, env []string) (string, string, error) {
	args := []string{"tab", "create", "--workspace", h.Workspace, "--cwd", cwd, "--label", label, "--focus"}
	for _, pair := range env {
		args = append(args, "--env", pair)
	}
	var result struct {
		Tab  herdrTab  `json:"tab"`
		Root herdrPane `json:"root_pane"`
	}
	if err := h.call(&result, args...); err != nil {
		return "", "", err
	}
	if result.Tab.ID == "" || result.Root.ID == "" {
		return "", "", errors.New("herdr tab create: sin pestaña o panel en la respuesta")
	}
	return result.Tab.ID, result.Root.ID, nil
}

func (h Herdr) RunIn(pane, command string) error {
	return h.call(nil, "pane", "run", pane, command)
}

func (h Herdr) Agent(target string) (HerdrAgent, error) {
	var result struct {
		Agent HerdrAgent `json:"agent"`
	}
	err := h.call(&result, "agent", "get", target)
	return result.Agent, err
}

func (h Herdr) Prompt(target, text string) error {
	return h.call(nil, "agent", "prompt", target, text)
}

func (h Herdr) Notify(title, body string) error {
	return h.call(nil, "notification", "show", title, "--body", body, "--sound", "done")
}
