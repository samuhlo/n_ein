// Package main provides the repair path for local n_ein installations.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"n_ein/internal/layout"
	"n_ein/internal/release"
)

func main() {
	self, err := os.Executable()
	if err != nil {
		fmt.Fprintln(os.Stderr, "[ERR] :: SELF_PATH :: reason: "+err.Error())
		os.Exit(1)
	}
	if err := run(os.Args[1:], os.Stdout, self); err != nil {
		fmt.Fprintln(os.Stderr, "[ERR] :: INSTALL_FAIL :: reason: "+err.Error())
		os.Exit(1)
	}
}

func run(args []string, output io.Writer, self string) error {
	if len(args) == 0 {
		return fmt.Errorf("uso: n-ein-install <setup|package|runtime|install|update|doctor|activate|restore|uninstall> [flags]")
	}
	verb := args[0]
	if verb == "fetch" {
		return fetch(args[1:], output)
	}
	if verb == "version" {
		if len(args) != 2 {
			return fmt.Errorf("uso: version <semver>")
		}
		parsed, err := release.Parse(args[1])
		if err != nil {
			return err
		}
		fmt.Fprintln(output, parsed.Channel())
		return nil
	}
	if verb != "setup" && verb != "package" && verb != "runtime" && verb != "install" && verb != "update" && verb != "doctor" && verb != "activate" && verb != "restore" && verb != "uninstall" && verb != "runtime-path" && verb != "claude-path" {
		return fmt.Errorf("verbo desconocido: %s", verb)
	}

	flags := flag.NewFlagSet(verb, flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	source := flags.String("source", ".", "directorio fuente de n_ein")
	artifactPath := flags.String("output", "", "salida inmutable del paquete local")
	target := flags.String("target", "", "directorio de código instalado")
	channel := flags.String("channel", "preview", "preview o stable")
	dryRun := flags.Bool("dry-run", false, "mostrar sin mutar")
	runtime := flags.Bool("runtime", false, "comprobar Bun, Pi y CodeGraph (doctor)")
	if err := flags.Parse(args[1:]); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return fmt.Errorf("argumentos inesperados: %v", flags.Args())
	}
	if *channel != "preview" && *channel != "stable" {
		return fmt.Errorf("canal inválido: %s", *channel)
	}
	if *runtime && verb != "doctor" {
		return fmt.Errorf("--runtime solo se usa con doctor")
	}
	if verb == "claude-path" {
		absSource, err := filepath.Abs(*source)
		if err != nil {
			return err
		}
		bin, origin := layout.Claude(absSource)
		if bin == "" {
			return fmt.Errorf("Claude Code no disponible; ejecuta nein-setup")
		}
		fmt.Fprintf(output, "%s\t%s\n", bin, origin)
		return nil
	}
	if verb == "runtime-path" {
		path, err := layout.DependencyPath(*source)
		if err != nil {
			return err
		}
		fmt.Fprintln(output, path)
		return nil
	}
	if verb == "package" {
		if *artifactPath == "" {
			return fmt.Errorf("package requiere --output")
		}
		absSource, err := filepath.Abs(*source)
		if err != nil {
			return err
		}
		absOutput, err := filepath.Abs(*artifactPath)
		if err != nil {
			return err
		}
		return packageArtifact(absSource, absOutput, self, *dryRun, output)
	}
	if verb == "setup" {
		absSource, err := filepath.Abs(*source)
		if err != nil {
			return err
		}
		return setup(absSource, *channel, self, *dryRun, output)
	}
	if verb == "runtime" {
		absSource, err := filepath.Abs(*source)
		if err != nil {
			return err
		}
		if err := installDependencies(absSource, *dryRun, output); err != nil {
			return err
		}
		if err := layout.UseDependencies(absSource); err != nil {
			return err
		}
		if err := installPiRuntime(absSource, *dryRun, output); err != nil {
			return err
		}
		if err := installClaudeRuntime(absSource, *dryRun, output); err != nil {
			return err
		}
		if err := installClaudeBridgeRuntime(absSource, *dryRun, output); err != nil {
			return err
		}
		return installCodeGraphRuntime(absSource, *dryRun, output)
	}
	if *target == "" {
		managed, err := layout.Installation(*channel)
		if err != nil {
			return err
		}
		*target = managed
	}
	absTarget, err := filepath.Abs(*target)
	if err != nil {
		return err
	}
	if err := protectTarget(absTarget); err != nil {
		return err
	}

	switch verb {
	case "install", "update":
		absSource, err := filepath.Abs(*source)
		if err != nil {
			return err
		}
		if err := separate(absSource, absTarget); err != nil {
			return err
		}
		return install(absSource, absTarget, *channel, self, verb == "update", *dryRun, output)
	case "doctor":
		manifest, err := validate(absTarget)
		if err != nil {
			return err
		}
		say(output, "// 000 ESTADO · %s · %s · %d archivos verificados\n", manifest.Channel, manifest.Version, len(manifest.Files))
		if *runtime {
			return checkRuntime(absTarget, output)
		}
		return nil
	case "activate":
		return activateLauncher(absTarget, *channel, *dryRun, output)
	case "restore":
		return restore(absTarget, *dryRun, output)
	default:
		return uninstall(absTarget, *dryRun, output)
	}
}

func separate(source, target string) error {
	actualSource, err := resolvedPath(source)
	if err != nil {
		return err
	}
	actualTarget, err := resolvedPath(target)
	if err != nil {
		return err
	}
	if inside(actualSource, actualTarget) || inside(actualTarget, actualSource) {
		return fmt.Errorf("fuente y destino no pueden solaparse")
	}
	return nil
}

// [FLOW] Diagnóstico opcional: la integridad del paquete no depende de tener Pi instalado.
func checkRuntime(root string, output io.Writer) error {
	if err := layout.UseDependencies(root); err != nil {
		return err
	}
	pins, err := dependencyPins(root)
	if err != nil {
		return err
	}
	home, err := layout.Root()
	if err != nil {
		return err
	}
	for name, pin := range pins {
		asset := pin.Assets[runtime.GOOS+"-"+runtime.GOARCH]
		if !dependencyValid(filepath.Join(home, "runtimes", name, pin.Version), name, pin, asset) {
			return fmt.Errorf("%s gestionado ausente o dañado; ejecuta nein-setup", name)
		}
	}

	var config struct {
		Schema int `json:"schema"`
		Pi     struct {
			Version string `json:"version"`
		} `json:"pi"`
		CodeGraph struct {
			Version string `json:"version"`
		} `json:"codegraph"`
	}
	data, err := os.ReadFile(filepath.Join(root, "runtime.json"))
	if err != nil {
		return err
	}
	if err := json.Unmarshal(data, &config); err != nil || config.Schema != 1 || config.Pi.Version == "" {
		return fmt.Errorf("runtime.json inválido para diagnóstico")
	}
	if _, err := exec.LookPath("bun"); err != nil {
		return fmt.Errorf("Bun no disponible en PATH")
	}
	piBin := os.Getenv("N_EIN_PI_BIN")
	if piBin == "" {
		piBin, err = layout.PiBinary(config.Pi.Version)
		if err != nil {
			return err
		}
	}
	piPath, err := exec.LookPath(piBin)
	if err != nil {
		return fmt.Errorf("Pi no disponible: %s", piBin)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	data, err = exec.CommandContext(ctx, piPath, "--version").Output()
	if err != nil {
		return fmt.Errorf("Pi --version falló: %w", err)
	}
	actual := strings.TrimSpace(string(data))
	if actual != config.Pi.Version {
		return fmt.Errorf("versión de Pi incompatible: esperada %s, observada %s", config.Pi.Version, actual)
	}
	say(output, "// 001 RUNTIME · Pi %s · Bun disponible · autenticación no comprobada\n", actual)
	if err := checkLauncher(root); err != nil {
		return err
	}
	if err := checkCodeGraph(config.CodeGraph.Version, output); err != nil {
		return err
	}
	if err := checkPreviewer(root, output); err != nil {
		return err
	}
	checkClaudeBridge(root, output)
	if err := checkPiExtensions(root, output); err != nil {
		return err
	}
	checkSession(root, output)
	return nil
}

// checkLauncher exige que `nein` abra: compilado depende del Bun exacto, y sin él no hay desde dónde volver atrás.
func checkLauncher(root string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, filepath.Join(root, "bin", "n-ein"), "--root", root, "--project", root, "--view", "sistema", "--once")
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	data, err := cmd.Output()
	if err != nil || !bytes.Contains(data, []byte("SISTEMA")) {
		return fmt.Errorf("el launcher no abre: %v: %s", err, lastLines(stderr.String(), 3))
	}
	return nil
}

// checkSession informa sin exigir: n_ein-tui (`nein tui`) lleva Pi dentro. Si con esta versión de Pi
// no abre, Pi y Claude se siguen abriendo con sus interfaces. Los paquetes con la interfaz en Go no
// tienen esta comprobación.
func checkSession(root string, output io.Writer) {
	launcher := filepath.Join(root, "bin", "n-ein-dev")
	if _, err := os.Stat(filepath.Join(root, "session", "src", "main.ts")); err != nil || !executable(launcher) {
		return
	}
	area, err := os.MkdirTemp("", "n-ein-doctor-")
	if err != nil {
		return
	}
	defer os.RemoveAll(area)
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, launcher, "--check", "--no-session")
	cmd.Dir = area
	cmd.Env = append(os.Environ(), "N_EIN_SESSION_APP=nein",
		"N_EIN_AGENT_DIR="+filepath.Join(area, "agent"), "N_EIN_CLAUDE_DIR="+filepath.Join(area, "claude"),
		"N_EIN_MODELS_FILE="+filepath.Join(area, "models.json"), "N_EIN_LANG_FILE="+filepath.Join(area, "lang.json"),
		"N_EIN_PREFERENCES_FILE="+filepath.Join(area, "preferences.md"),
		"N_EIN_PI_EXTENSIONS_FILE="+filepath.Join(area, "pi-extensions"),
		"N_EIN_SYSTEM_TMPDIR="+area, "PI_OFFLINE=1")
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if cmd.Run() == nil {
		say(output, "// 006 SESIÓN · nein tui abre con este Pi\n")
		return
	}
	say(output, "// 006 SESIÓN · nein tui no disponible (%s); Pi y Claude se abren igual\n", lastLines(stderr.String(), 2))
}

// checkPiExtensions arranca el Pi instalado con las extensiones de n_ein y un proveedor local:
// sin red ni modelo, prueba que esta combinación de Pi, puente y paquete carga y responde.
// Los paquetes anteriores al proveedor de doctor no tienen esta comprobación.
func checkPiExtensions(root string, output io.Writer) error {
	launcher := filepath.Join(root, "bin", "n-ein-dev")
	provider := filepath.Join(root, "pi-package", "doctor-provider.ts")
	if _, err := os.Stat(provider); err != nil || !executable(launcher) {
		return nil
	}
	area, err := os.MkdirTemp("", "n-ein-doctor-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(area)
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, launcher, "--mode", "json", "--print", "--no-session", "-e", provider, "--provider", "nein-doctor", "--model", "ok", "doctor")
	cmd.Dir = area
	// BLINDAJE -> Hogares y ajustes temporales: el diagnóstico no toca sesiones ni login, y un ajuste
	// personal inválido no hace fallar (ni revertir) una instalación sana.
	cmd.Env = append(os.Environ(),
		"N_EIN_AGENT_DIR="+filepath.Join(area, "agent"), "N_EIN_CLAUDE_DIR="+filepath.Join(area, "claude"),
		"N_EIN_MODELS_FILE="+filepath.Join(area, "models.json"), "N_EIN_LANG_FILE="+filepath.Join(area, "lang.json"),
		"N_EIN_PREFERENCES_FILE="+filepath.Join(area, "preferences.md"),
		"N_EIN_PI_EXTENSIONS_FILE="+filepath.Join(area, "pi-extensions"),
		"N_EIN_SYSTEM_TMPDIR="+area, "PI_OFFLINE=1")
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	data, err := cmd.Output()
	if err != nil {
		return fmt.Errorf("Pi no arranca con las extensiones de n_ein: %w: %s", err, lastLines(stderr.String(), 6))
	}
	if !bytes.Contains(data, []byte("nein-doctor-ok")) || !bytes.Contains(data, []byte("codegraph_explore")) {
		return fmt.Errorf("Pi arrancó sin las extensiones de n_ein: %s", lastLines(stderr.String(), 6))
	}
	say(output, "// 005 EXTENSIONES · Pi carga n_ein y responde sin red\n")
	return nil
}

func lastLines(text string, count int) string {
	lines := strings.Split(strings.TrimSpace(text), "\n")
	if len(lines) > count {
		lines = lines[len(lines)-count:]
	}
	return strings.Join(lines, " | ")
}

// checkClaudeBridge informa sin exigir: Pi funciona sin el puente y Opus en Pi es una opción.
func checkClaudeBridge(root string, output io.Writer) {
	version, err := claudeBridgeVersionFrom(root)
	if err != nil || version == "" {
		return
	}
	target, err := layout.ClaudeBridgeRuntime(version)
	if err == nil && inspectRuntime(claudeBridgeRuntime(version), target) == nil {
		say(output, "// 004 PUENTE · %s · modelos de Claude en Pi con la suscripción\n", version)
		return
	}
	say(output, "// 004 PUENTE · %s · ausente: nein-setup lo instala; Pi funciona sin él\n", version)
}

// checkPreviewer pregunta al revisor instalado: el aislamiento se detecta con la misma lógica que usa al revisar.
// Sin aislamiento no falla, porque el revisor sigue sirviendo en solo lectura; una web que no compila, sí.
func checkPreviewer(root string, output io.Writer) error {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	data, err := exec.CommandContext(ctx, filepath.Join(root, "bin", "n-ein-previewer"), "check").Output()
	if err != nil {
		detail := err.Error()
		if exit, ok := err.(*exec.ExitError); ok && len(exit.Stderr) > 0 {
			detail = strings.TrimSpace(string(exit.Stderr))
		}
		return fmt.Errorf("revisor no disponible: %s", detail)
	}
	if line := strings.TrimSpace(string(data)); line != "" {
		say(output, "%s", line)
	}
	return nil
}

// checkCodeGraph exige el índice de código: sin él, los agentes vuelven al grep a ciegas.
func checkCodeGraph(version string, output io.Writer) error {
	if version == "" {
		return fmt.Errorf("runtime.json no fija CodeGraph")
	}
	binary := os.Getenv("N_EIN_CODEGRAPH_BIN")
	if binary == "" {
		managed, err := layout.CodeGraphBinary(version)
		if err != nil {
			return err
		}
		binary = managed
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	command := exec.CommandContext(ctx, binary, "--version")
	command.Env = append(os.Environ(), "DO_NOT_TRACK=1")
	data, err := command.Output()
	if err != nil {
		return fmt.Errorf("CodeGraph no disponible: %s; fix: n-ein-install runtime", binary)
	}
	if actual := strings.TrimSpace(string(data)); actual != version {
		return fmt.Errorf("versión de CodeGraph incompatible: esperada %s, observada %s", version, actual)
	}
	say(output, "// 002 CODEGRAPH · %s · índice por proyecto al abrir un agente", version)
	return nil
}
