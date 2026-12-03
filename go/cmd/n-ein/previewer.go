// =============================================================================
// [FLOW] REVISOR DESDE EL LAUNCHER
// `nein previewer` abre la TUI del revisor; los demás verbos (review, chain,
// handoff…) pasan a bin/n-ein-previewer. El launcher no lee el almacén, solo el
// resumen que da `status`, y una revisión solo empieza cuando el usuario la
// elige: cuesta modelo y tiempo.
// =============================================================================
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"

	"github.com/charmbracelet/x/term"

	"n_ein/internal/reviewer"
)

type previewerStatus struct {
	Head       string  `json:"head"`
	Reviewable bool    `json:"reviewable"`
	Session    *string `json:"session"`
	Reviewed   *string `json:"reviewed"`
	Current    int     `json:"current"`
}

func readPreviewer(root, project string) (previewerStatus, bool) {
	bin := filepath.Join(root, "bin", "n-ein-previewer")
	if _, err := os.Stat(bin); err != nil {
		return previewerStatus{}, false
	}
	var status previewerStatus
	if err := json.Unmarshal([]byte(command(project, bin, "status")), &status); err != nil || status.Head == "" {
		return previewerStatus{}, false
	}
	return status, true
}

// previewerItem abre lo ya revisado y propone revisar cuando el head no lo está.
func previewerItem(status previewerStatus, ok bool) menuItem {
	item := menuItem{label: "Revisor", key: "r"}
	switch {
	case !ok:
		item.note = "no disponible"
	case status.Reviewed != nil && *status.Reviewed == status.Head:
		item.action = "previewer:open"
		switch status.Current {
		case 0:
			item.note = "sin hallazgos"
		case 1:
			item.note = "1 vigente"
		default:
			item.note = fmt.Sprintf("%d vigentes", status.Current)
		}
	case !status.Reviewable:
		item.note = "sin cambios propios"
	case status.Reviewed != nil:
		item.note, item.action = "volver a revisar", "previewer:review"
	default:
		item.note, item.action = "revisar la rama", "previewer:review"
	}
	return item
}

// opensReviewer distingue abrir (`nein previewer`, `open`, o solo opciones como --chain) de los verbos de TS.
func opensReviewer(args []string) bool {
	return len(args) == 0 || args[0] == "open" || strings.HasPrefix(args[0], "--")
}

// openArgs lee `open [--chain NOMBRE] [--once]`; abrir no acepta nada más.
func openArgs(args []string) (string, bool, error) {
	if len(args) > 0 && args[0] == "open" {
		args = args[1:]
	}
	chain, once := "", false
	for i := 0; i < len(args); i++ {
		switch {
		case args[i] == "--once" && !once:
			once = true
		case args[i] == "--chain" && chain == "" && i+1 < len(args) && args[i+1] != "":
			chain = args[i+1]
			i++
		default:
			return "", false, fmt.Errorf("uso: nein previewer [open] [--chain NOMBRE] [--once]")
		}
	}
	return chain, once, nil
}

// launchPreviewer abre la TUI con una terminal delante; el resto lo hace bin/n-ein-previewer,
// que recibe el proceso: ctrl+c le llega directo, cancela la revisión y borra su copia.
func launchPreviewer(packageRoot, project string, args []string) error {
	if opensReviewer(args) {
		chain, once, err := openArgs(args)
		if err != nil {
			return err
		}
		options := reviewer.Options{PackageRoot: packageRoot, Project: project, Chain: chain}
		if once {
			// Una pasada sin color: con terminal, a su ancho; sin ella, al del launcher.
			width := defaultWidth + 32
			if columns, _, sizeErr := term.GetSize(os.Stdout.Fd()); sizeErr == nil && columns > 0 {
				width = columns
			}
			var text string
			if text, err = reviewer.Print(options, width); err == nil {
				fmt.Print(text)
			}
		} else if isTerminal(os.Stdin) && isTerminal(os.Stdout) && os.Getenv("TERM") != "dumb" {
			err = reviewer.Open(options)
		} else {
			err = openElsewhere(packageRoot, project, chain)
		}
		var none reviewer.NoReviewError
		if errors.As(err, &none) {
			fmt.Println(none.Error())
			os.Exit(1)
		}
		return err
	}
	if len(args) == 0 {
		args = []string{"open"}
	}
	bin := filepath.Join(packageRoot, "bin", "n-ein-previewer")
	if err := os.Chdir(project); err != nil {
		return err
	}
	return syscall.Exec(bin, append([]string{bin}, args...), os.Environ())
}

// openElsewhere atiende al agente y a los comandos de Pi y Claude: su terminal está ocupada,
// así que la TUI va a una pestaña de Herdr o se dice qué escribir.
func openElsewhere(packageRoot, project, chain string) error {
	client, err := reviewer.Connect(packageRoot, project)
	if err != nil {
		return err
	}
	_, found, err := reviewer.Locate(client, project, chain)
	_ = client.Close()
	if err != nil {
		return err
	}
	herdr, inHerdr := reviewer.DetectHerdr(os.Getenv, exec.LookPath)
	self, err := os.Executable()
	if err != nil {
		return err
	}
	origins, err := reviewer.OriginsPath(packageRoot, os.Getenv)
	if err != nil {
		return err
	}
	// La pestaña nueva usa el mismo canal, hogar y almacén que quien la pide.
	channel := filepath.Base(filepath.Dir(filepath.Dir(origins)))
	env := []string{"N_EIN_CHANNEL=" + channel}
	for _, name := range []string{"N_EIN_HOME", "N_EIN_PREVIEWER_DB"} {
		if value := os.Getenv(name); value != "" {
			env = append(env, name+"="+value)
		}
	}
	fmt.Println(reviewer.OpenElsewhere(herdr, inHerdr, found, reviewer.Launch{Launcher: self, PackageRoot: packageRoot, Chain: chain, Env: env}, origins))
	return nil
}

// launchWork abre el encargo portable con el mismo hogar y ejecutor del paquete.
func launchWork(packageRoot, project string, args []string) error {
	if len(args) == 0 {
		args = []string{"status"}
	}
	bin := filepath.Join(packageRoot, "bin", "n-ein-work")
	if err := os.Chdir(project); err != nil {
		return err
	}
	return syscall.Exec(bin, append([]string{bin}, args...), os.Environ())
}
