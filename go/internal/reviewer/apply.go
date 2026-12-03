package reviewer

// =============================================================================
// [AUTH] DEVOLVER LA SELECCIÓN AL AGENTE
// `a` escribe «aplica la revisión» en el panel del agente que pidió abrir el
// revisor, como si lo tecleara el usuario. Escribir en un panel ajeno es
// delicado: solo se hace tras confirmar, y solo si ese panel sigue teniendo un
// agente, está libre y trabaja en el mismo repositorio. Se comprueba al
// preguntar y otra vez justo antes de enviar.
// =============================================================================

import (
	"os"
	"path/filepath"
	"strings"
)

// applyError dice por qué no se envía; el modelo lo traduce con sus palabras.
type applyError struct {
	code   string
	detail string
}

func (e applyError) Error() string { return e.code + ": " + e.detail }

// HerdrApplier entrega la selección al agente de origen a través de Herdr.
type HerdrApplier struct {
	Herdr   Herdr
	Origins string
	Key     string
	Repo    string
}

// within dice si path está dentro de root, resolviendo enlaces (en macOS /tmp es /private/tmp).
func within(root, path string) bool {
	resolve := func(value string) string {
		if real, err := filepath.EvalSymlinks(value); err == nil {
			return real
		}
		return filepath.Clean(value)
	}
	rel, err := filepath.Rel(resolve(root), resolve(path))
	return err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(os.PathSeparator))
}

func (a HerdrApplier) target() (Origin, HerdrAgent, error) {
	origin, ok := ReadOrigin(a.Origins, a.Key)
	if !ok {
		return Origin{}, HerdrAgent{}, applyError{code: "no-origin"}
	}
	agent, err := a.Herdr.Agent(origin.Pane)
	if err != nil {
		return origin, agent, applyError{code: "gone", detail: err.Error()}
	}
	if agent.Agent == nil || *agent.Agent == "" {
		return origin, agent, applyError{code: "no-agent"}
	}
	// BLINDAJE -> Un agente trabajando o esperando una respuesta recibiría la frase a mitad de otra cosa.
	if agent.Status != "idle" && agent.Status != "done" {
		return origin, agent, applyError{code: "busy", detail: agent.Status}
	}
	if agent.Cwd == nil || !within(a.Repo, *agent.Cwd) {
		cwd := "?"
		if agent.Cwd != nil {
			cwd = *agent.Cwd
		}
		return origin, agent, applyError{code: "elsewhere", detail: cwd}
	}
	return origin, agent, nil
}

// Check dice a quién iría la selección, sin escribir nada.
func (a HerdrApplier) Check() (string, error) {
	origin, agent, err := a.target()
	if err != nil {
		return "", err
	}
	return *agent.Agent + " · " + origin.Pane, nil
}

// Send vuelve a comprobar, escribe la frase en el panel del agente y enfoca su pestaña.
func (a HerdrApplier) Send(phrase string) (string, error) {
	origin, agent, err := a.target()
	if err != nil {
		return "", err
	}
	if err := a.Herdr.Prompt(origin.Pane, phrase); err != nil {
		return "", applyError{code: "gone", detail: err.Error()}
	}
	// Enfocar es comodidad: si falla, la frase ya está enviada.
	_ = a.Herdr.Focus(agent.Tab)
	return *agent.Agent, nil
}
