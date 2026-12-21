package reviewer

// =============================================================================
// [AUTH] DEVOLVER LA SELECCIÓN AL AGENTE
// `a` entrega «aplica la revisión» a la TUI de origen por su canal privado
// o, para otros clientes, por Herdr. Escribir en un panel ajeno es
// delicado: solo se hace tras confirmar, y solo si ese panel sigue teniendo un
// agente, está libre, trabaja en el mismo repositorio y ese repositorio
// sigue en la rama revisada. Se comprueba al preguntar y otra vez justo
// antes de enviar.
// =============================================================================

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// applyError dice por qué no se envía; el modelo lo traduce con sus palabras.
type applyError struct {
	code   string
	detail string
}

func (e applyError) Error() string { return e.code + ": " + e.detail }

// HerdrApplier entrega la selección al agente de origen: a `nein tui` por su socket y al resto a
// través de Herdr. Branch es la rama de la sesión; vacía en una cadena, que lleva su nombre en
// Chain y el agente sitúa en su propia rama de trabajo. checked es el destino ya confirmado y
// direct, si era `nein tui` por su socket.
type HerdrApplier struct {
	Herdr   Herdr
	Origins string
	Key     string
	Repo    string
	Branch  string
	Chain   string
	checked *Origin
	direct  bool
}

// activeBranch es la rama del repositorio, o «HEAD suelto» si no hay ninguna.
func activeBranch(repo string) string {
	out, err := exec.Command("git", "-C", repo, "symbolic-ref", "--quiet", "--short", "HEAD").Output()
	if err != nil {
		return "HEAD suelto"
	}
	return strings.TrimSpace(string(out))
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

// target comprueba el destino y dice si es la TUI de origen por su socket. Con phrase, además
// se la entrega por ahí; por Herdr solo comprueba, y escribir queda para Send.
func (a HerdrApplier) target(phrase string) (Origin, HerdrAgent, bool, error) {
	origin, ok := ReadOrigin(a.Origins, a.Key)
	if !ok {
		return Origin{}, HerdrAgent{}, false, applyError{code: "no-origin"}
	}
	// BLINDAJE -> Si el revisor se volvió a abrir desde otro sitio tras preguntar, el destino confirmado ya no vale.
	if phrase != "" && a.checked != nil && origin != *a.checked {
		return origin, HerdrAgent{}, false, applyError{code: "no-origin"}
	}
	if origin.Socket != "" && origin.Session != "" {
		name := "n_ein"
		err := a.deliver(origin, phrase)
		// Sin nadie escuchando, esa terminal ya no tiene `nein tui`: puede haber otro agente (un relevo a Claude).
		if !errors.Is(err, errNoListener) {
			return origin, HerdrAgent{Agent: &name, Tab: origin.Tab}, true, err
		}
		// BLINDAJE -> Lo confirmado fue `nein tui`: si se cerró entretanto, otro agente del panel no lo hereda.
		if phrase != "" && a.direct {
			return origin, HerdrAgent{}, false, applyError{code: "no-agent"}
		}
	}
	agent, err := a.Herdr.Agent(origin.Pane)
	if err != nil {
		return origin, agent, false, applyError{code: "gone", detail: err.Error()}
	}
	if agent.Agent == nil || *agent.Agent == "" {
		return origin, agent, false, applyError{code: "no-agent"}
	}
	// BLINDAJE -> Un agente trabajando o esperando una respuesta recibiría la frase a mitad de otra cosa.
	if agent.Status != "idle" && agent.Status != "done" {
		return origin, agent, false, applyError{code: "busy", detail: agent.Status}
	}
	if agent.Cwd == nil || !within(a.Repo, *agent.Cwd) {
		cwd := "?"
		if agent.Cwd != nil {
			cwd = *agent.Cwd
		}
		return origin, agent, false, applyError{code: "elsewhere", detail: cwd}
	}
	// BLINDAJE -> «aplica la revisión» lee la sesión de la rama activa: con otra, aplicaría otra selección.
	if a.Branch != "" {
		if current := activeBranch(a.Repo); current != a.Branch {
			return origin, agent, false, applyError{code: "branch", detail: current}
		}
	}
	return origin, agent, false, nil
}

// Check dice a quién iría la selección, sin escribir nada, y recuerda ese destino para Send.
func (a *HerdrApplier) Check() (string, error) {
	origin, agent, direct, err := a.target("")
	if err != nil {
		return "", err
	}
	a.checked, a.direct = &origin, direct
	return *agent.Agent + " · " + origin.Pane, nil
}

// Send vuelve a comprobar, entrega la frase al agente y enfoca su pestaña.
func (a *HerdrApplier) Send(phrase string) (string, error) {
	origin, agent, delivered, err := a.target(phrase)
	if err != nil {
		return "", err
	}
	if !delivered {
		if err := a.Herdr.Prompt(origin.Pane, phrase); err != nil {
			return "", applyError{code: "gone", detail: err.Error()}
		}
	}
	// Enfocar es comodidad: si falla, la frase ya está enviada.
	_ = a.Herdr.Focus(agent.Tab)
	return *agent.Agent, nil
}
