package reviewer

// =============================================================================
// [FLOW] ABRIR LA TUI EN ESTA TERMINAL
// Arranca el canal stdio del paquete, busca la sesión de la rama (o de la
// cadena) y cede la terminal a la TUI. Sin revisiones no hay nada que abrir:
// se dice cómo pedir una, sin revisar por cuenta propia.
// =============================================================================

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"time"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/brand"
)

type Options struct {
	PackageRoot string
	Project     string
	Chain       string
}

// NoReviewError no es un fallo: la rama todavía no tiene revisiones.
type NoReviewError struct{ Name string }

func (e NoReviewError) Error() string {
	return fmt.Sprintf(spanish.noSession, e.Name)
}

// Connect arranca `n-ein-previewer serve --stdio` del paquete en el proyecto.
func Connect(packageRoot, project string) (*Process, error) {
	cmd := exec.Command(filepath.Join(packageRoot, "bin", "n-ein-previewer"), "serve", "--stdio")
	cmd.Dir = project
	return Start(cmd)
}

// Locate devuelve la sesión de la rama o de la cadena, o NoReviewError si no hay.
func Locate(client Client, project, chain string) (string, Found, error) {
	found, err := client.Find(project, chain)
	if err != nil {
		return "", found, err
	}
	if found.Session == nil {
		return "", found, NoReviewError{Name: found.Name}
	}
	return *found.Session, found, nil
}

// Open abre la TUI en la terminal actual hasta que el usuario sale. Dentro de Herdr,
// `a` puede devolver la selección al agente que pidió abrir esta rama.
func Open(options Options) error {
	client, err := Connect(options.PackageRoot, options.Project)
	if err != nil {
		return err
	}
	defer client.Close()
	session, found, err := Locate(client, options.Project, options.Chain)
	if err != nil {
		return err
	}
	model := New(client, session, brand.Painter{Color: brand.Enabled()})
	model.packageRoot = options.PackageRoot
	// La misma salida que `nein tui`: con el ratón pedido, seleccionar texto exige mayús.
	model.noMouse = os.Getenv("N_EIN_TUI_MOUSE") == "0"
	if herdr, ok := DetectHerdr(os.Getenv, exec.LookPath); ok {
		model.notify = herdr
		if origins, err := OriginsPath(options.PackageRoot, os.Getenv); err == nil {
			apply := HerdrApplier{Herdr: herdr, Origins: origins, Key: originKey(found), Repo: found.Repo}
			if options.Chain == "" {
				apply.Branch = found.Name
			}
			apply.Chain = options.Chain
			model.apply = &apply
		}
	}
	final, err := tea.NewProgram(model).Run()
	// BLINDAJE -> Una revisión lanzada con R no sigue sola al salir: se cancela y borra su copia.
	if last, ok := final.(Model); ok && last.job != nil && last.job.Stop(time.Minute) {
		fmt.Println("// 003 REVISOR · revisión cancelada al salir")
	}
	return err
}

// Print escribe la revisión una vez, sin color: para un script, un agente o una terminal sin TUI.
func Print(options Options, width int) (string, error) {
	client, err := Connect(options.PackageRoot, options.Project)
	if err != nil {
		return "", err
	}
	defer client.Close()
	session, _, err := Locate(client, options.Project, options.Chain)
	if err != nil {
		return "", err
	}
	view, err := client.View(session, "")
	if err != nil {
		return "", err
	}
	return Printed(view, width), nil
}
