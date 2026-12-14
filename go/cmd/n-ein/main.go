// Package main presents n_ein's project and runtime state outside the agent.
package main

import (
	"bufio"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/term"

	"n_ein/internal/brand"
	"n_ein/internal/layout"
)

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "[ERR] :: LAUNCH_FAIL :: reason: "+err.Error())
		os.Exit(1)
	}
}

func run(args []string) error {
	flags := flag.NewFlagSet("n-ein", flag.ContinueOnError)
	worker := flags.Bool("worker-host", false, "ejecución interna con propietario")
	workerCwd := flags.String("worker-cwd", "", "directorio de lectura del trabajador interno")
	probe := flags.Bool("worker-probe", false, "comprobar que el árbol está libre")
	project := flags.String("project", ".", "proyecto que mostrar")
	root := flags.String("root", "", "raíz del paquete (desarrollo)")
	viewName := flags.String("view", "inicio", "inicio, estado, configuracion, sesiones o sistema")
	once := flags.Bool("once", false, "pintar una vez y salir")
	noIntro := flags.Bool("no-intro", false, "omitir la introducción")
	runtime := flags.String("runtime", "", "abrir pi o claude directamente; sus argumentos van tras --")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if *worker {
		if *workerCwd == "" {
			*workerCwd = *project
		}
		lease, err := workerLeaseFromEnv()
		if err != nil {
			return err
		}
		return runOwnedWorker(*project, *workerCwd, flags.Args(), os.Stdin, os.Stdout, os.Stderr, lease)
	}
	if *probe {
		var lease *os.File
		var err error
		if *workerCwd != "" && *workerCwd != *project {
			lease, err = acquireDirectoryLease(*project)
		} else {
			lease, err = acquireProjectLease(*project)
		}
		if err != nil {
			return err
		}
		return lease.Close()
	}
	if *workerCwd != "" {
		return fmt.Errorf("--worker-cwd requiere --worker-host o --worker-probe")
	}
	previewer := *runtime == "" && flags.Arg(0) == "previewer"
	work := *runtime == "" && flags.Arg(0) == "work"
	session := *runtime == "" && flags.Arg(0) == "tui"
	if flags.NArg() != 0 && *runtime == "" && !previewer && !work && !session {
		return fmt.Errorf("argumentos inesperados: %v", flags.Args())
	}
	if *runtime != "" && *once {
		return fmt.Errorf("--runtime y --once no se pueden combinar")
	}
	// CodeGraph y sus hijos heredan esto: sin telemetría ni avisos de versión, que la fija runtime.json.
	_ = os.Setenv("DO_NOT_TRACK", "1")
	absProject, err := filepath.Abs(*project)
	if err != nil {
		return err
	}
	info, err := os.Stat(absProject)
	if err != nil || !info.IsDir() {
		return fmt.Errorf("proyecto no disponible: %s", absProject)
	}
	packageRoot, err := findPackageRoot(*root)
	if err != nil {
		return err
	}
	if err := layout.UseDependencies(packageRoot); err != nil {
		return err
	}
	if *runtime != "" {
		return launchRuntime(packageRoot, absProject, *runtime, flags.Args())
	}
	if work {
		return launchWork(packageRoot, absProject, flags.Args()[1:])
	}
	if previewer {
		return launchPreviewer(packageRoot, absProject, flags.Args()[1:])
	}
	if session {
		return launchTUI(packageRoot, absProject, flags.Args()[1:])
	}
	state := loadState(packageRoot, absProject)
	view := viewIndex(*viewName)
	if view < 0 {
		return fmt.Errorf("vista desconocida: %s", *viewName)
	}
	interactive := isTerminal(os.Stdin) && isTerminal(os.Stdout) && os.Getenv("TERM") != "dumb"
	if *once || !interactive {
		fmt.Fprint(os.Stdout, render(state, view, 0, "", false, brand.ForWriter(os.Stdout), screen{elapsed: brand.IntroSeconds}))
		if !interactive {
			fmt.Fprintln(os.Stdout, "\n[terminal] vista única · sin TTY")
		}
		return nil
	}
	final, err := tea.NewProgram(newUIModel(state, view, !*noIntro)).Run()
	if err != nil {
		// Un fallo de pintura no impide abrir Pi o Claude desde sus lanzadores.
		return fmt.Errorf("interfaz: %w; usa bin/n-ein-dev o bin/n-ein-claude-dev", err)
	}
	selected := final.(uiModel)
	if selected.launch == "" {
		return nil
	}
	if selected.launch == "update" {
		// El instalador del paquete actual descarga y verifica la release, como el curl.
		cmd := exec.Command(filepath.Join(packageRoot, "bin", "n-ein-install"), "fetch", "--channel", state.home.channel)
		cmd.Dir = absProject
		cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
		if err := cmd.Run(); err != nil {
			return fmt.Errorf("actualización: %w", err)
		}
		// La portada vuelve a abrirse con el launcher recién instalado en el mismo sitio.
		launcher := filepath.Join(packageRoot, "bin", "n-ein")
		return syscall.Exec(launcher, append([]string{launcher}, args...), os.Environ())
	}
	if selected.launch == "restore" {
		previous := previousInstall(packageRoot)
		if previous == "" || !confirmRestore(os.Stdin, os.Stdout, state.home.version, previous) {
			return nil
		}
		cmd := exec.Command(filepath.Join(packageRoot, "bin", "n-ein-install"), "restore", "--target", packageRoot, "--channel", state.home.channel)
		cmd.Dir = absProject
		cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
		if err := cmd.Run(); err != nil {
			return fmt.Errorf("vuelta atrás: %w", err)
		}
		launcher := filepath.Join(packageRoot, "bin", "n-ein")
		return syscall.Exec(launcher, append([]string{launcher}, args...), os.Environ())
	}
	if selected.launch == "notes" {
		painter := brand.ForWriter(os.Stdout)
		fmt.Fprintln(os.Stdout)
		printNotes(os.Stdout, painter, selected.notes, releaseNotes)
		// Las notas quedan en el terminal; la portada vuelve cuando se han leído.
		fmt.Fprintf(os.Stdout, "\n  %s ", painter.Fg(brand.Faint, "enter vuelve a la portada"))
		_, _ = bufio.NewReader(os.Stdin).ReadString('\n')
		launcher := filepath.Join(packageRoot, "bin", "n-ein")
		return syscall.Exec(launcher, append([]string{launcher}, args...), os.Environ())
	}
	if selected.launch == "doctor" {
		cmd := exec.Command(filepath.Join(packageRoot, "bin", "n-ein-install"), "doctor", "--target", packageRoot, "--runtime")
		cmd.Dir = absProject
		cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
		return cmd.Run()
	}
	if verb, ok := strings.CutPrefix(selected.launch, "previewer:"); ok {
		return launchPreviewer(packageRoot, absProject, []string{verb})
	}
	if verb, ok := strings.CutPrefix(selected.launch, "work:"); ok {
		return launchWork(packageRoot, absProject, []string{verb})
	}
	if selected.launch == "tui" {
		return launchTUI(packageRoot, absProject, nil)
	}
	runtimeName, launchArgs, err := resumeTarget(selected.launch)
	if err != nil {
		return err
	}
	if runtimeName == "tui" {
		return launchTUI(packageRoot, absProject, launchArgs)
	}
	// Abrir con Pi una sesión elegida es decir dónde se quiere seguir.
	if runtimeName == "pi" && len(launchArgs) == 2 {
		forgetTUISession(packageChannel(packageRoot), launchArgs[1])
	}
	return launchRuntime(packageRoot, absProject, runtimeName, launchArgs)
}

// resumeTarget traduce la acción de una fila en qué abrir y con qué argumentos: un runtime tal
// cual, o `resume-<interfaz>:<id>` para seguir una sesión en Pi, en nein tui o en Claude.
func resumeTarget(action string) (string, []string, error) {
	rest, resuming := strings.CutPrefix(action, "resume-")
	if !resuming {
		return action, nil, nil
	}
	name, id, ok := strings.Cut(rest, ":")
	if !ok || name == "" || id == "" {
		return "", nil, fmt.Errorf("sesión inválida")
	}
	if name == "claude" {
		return name, []string{"--resume", id}, nil
	}
	return name, []string{"--session", id}, nil
}

func findPackageRoot(explicit string) (string, error) {
	if explicit != "" {
		return filepath.Abs(explicit)
	}
	if env := os.Getenv("N_EIN_ROOT"); env != "" {
		return filepath.Abs(env)
	}
	self, err := os.Executable()
	if err != nil {
		return "", err
	}
	root := filepath.Dir(filepath.Dir(self))
	if _, err := os.Stat(filepath.Join(root, "runtime.json")); err == nil {
		return root, nil
	}
	return "", fmt.Errorf("runtime.json no encontrado junto al launcher; usa --root")
}

func viewIndex(name string) int {
	names := []string{"inicio", "estado", "configuracion", "sesiones", "sistema"}
	for index, candidate := range names {
		if strings.EqualFold(name, candidate) {
			return index
		}
	}
	// runtime era la vista con Pi y Claude; ahora eso vive en la portada.
	if strings.EqualFold(name, "runtime") {
		return homeView
	}
	return -1
}

func isTerminal(file *os.File) bool {
	return term.IsTerminal(file.Fd())
}
