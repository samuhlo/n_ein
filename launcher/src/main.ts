// =============================================================================
// [FLOW] ENTRADA DEL LAUNCHER
// `nein` abre la portada; con una opción o una orden va directo a lo que se
// pide. Lo que abre recibe este mismo proceso: la terminal, las señales y el
// código de salida son los suyos.
// =============================================================================
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { colorEnabled, painter, C } from "../../session/src/paint.ts";
import { modeNamed } from "../../pi-package/extensions/permission-core.ts";
import { useDependencies } from "./home.ts";
import { Launcher, type World } from "./launcher.ts";
import { screen } from "./screen.ts";
import { cycleLang, forgetTuiSession, langRows, loadState, previousInstall, type AppState } from "./state.ts";
import { show } from "./terminal.ts";
import { lookForRelease, notesText, releaseNotes } from "./update.ts";
import { acquire, runWorker } from "./worker.ts";

const USAGE = `uso: nein [--project CARPETA] [--view VISTA] [--once] [--no-intro]
     nein [--project CARPETA] --runtime pi|claude [-- argumentos]
     nein [--project CARPETA] tui [--continue | --session ID | --demo] [--permission-mode MODO]
     nein [--project CARPETA] previewer [orden]
     nein [--project CARPETA] work [orden]
vistas: inicio, estado, configuracion, sesiones, sistema`;
const TUI_USAGE = "uso: nein tui [--continue | --session ID | --demo] [--permission-mode auto|manual|acceptEdits|plan] [--dangerously-skip-permissions]";
// runtime era la vista con Pi y Claude; ahora eso vive en la portada.
const VIEWS: Record<string, number> = { inicio: 0, runtime: 0, estado: 1, configuracion: 2, sesiones: 3, sistema: 4 };

// -----------------------------------------------------------------------------
// ARGUMENTOS
// -----------------------------------------------------------------------------

const VALUES = ["worker-cwd", "project", "root", "view", "runtime"] as const;
const SWITCHES = ["worker-host", "worker-probe", "once", "no-intro", "help"] as const;
type Options = Partial<Record<(typeof VALUES)[number], string>> & Partial<Record<(typeof SWITCHES)[number], true>>;

/** Las opciones van antes de la orden; lo que la sigue es suyo, también si empieza por guion. */
export function parseOptions(argv: string[]): { options: Options; rest: string[] } {
  const options: Options = {};
  for (let at = 0; at < argv.length; at++) {
    const [, name = "", , given] = /^--?([a-z][a-z-]*)(=([\s\S]*))?$/.exec(argv[at]!) ?? [];
    if (argv[at] === "--") return { options, rest: argv.slice(at + 1) };
    if (!argv[at]!.startsWith("-")) return { options, rest: argv.slice(at) };
    const value = VALUES.find((one) => one === name), flag = SWITCHES.find((one) => one === (name === "h" ? "help" : name));
    if (value) {
      const text = given ?? argv[++at];
      if (text === undefined) throw new Error(`--${name} necesita un valor`);
      options[value] = text;
    } else if (flag && given === undefined) options[flag] = true;
    else throw new Error(`opción desconocida: ${argv[at]}\n${USAGE}`);
  }
  return { options, rest: [] };
}

/** Qué conversación abre `nein tui`: ninguna opción empieza una nueva. */
export function tuiArgs(args: string[]): string[] {
  const which: string[] = [], permissions: string[] = [];
  for (let at = 0; at < args.length; at++) {
    const arg = args[at]!;
    if (arg === "--dangerously-skip-permissions") permissions.push(arg);
    else if (arg === "--permission-mode") {
      const mode = args[++at] ?? "";
      if (!modeNamed(mode)) throw new Error(TUI_USAGE);
      permissions.push(arg, mode);
    } else which.push(arg);
  }
  const [option = "", id = ""] = which;
  if (which.length === 0 || (which.length === 1 && (option === "--continue" || option === "--demo"))) return [...which, ...permissions];
  if (which.length === 1 && option === "-c") return ["--continue", ...permissions];
  if (which.length === 2 && option === "--session" && id && !id.startsWith("-")) return [...which, ...permissions];
  throw new Error(TUI_USAGE);
}

/** `nein previewer` a secas, o solo con opciones, es `open`. */
export const previewerArgs = (args: string[]): string[] => (args.length === 0 || args[0]!.startsWith("--") ? ["open", ...args] : args);

// -----------------------------------------------------------------------------
// ABRIR
// -----------------------------------------------------------------------------

const interactive = (): boolean => process.stdin.isTTY === true && process.stdout.isTTY === true && process.env.TERM !== "dumb";

/** El proyecto y el paquete sobre los que se trabaja, y cómo se volvió a llamar al launcher. */
type Place = { root: string; project: string; argv: string[] };

/** Sigue siendo este proceso, ya como ese programa. */
function become(cwd: string, bin: string, args: string[], env: Record<string, string> = {}): never {
  process.chdir(cwd);
  if (!existsSync(bin)) throw new Error(`no está ${bin}`);
  return process.execve!(bin, [bin, ...args], { ...process.env, ...env } as Record<string, string>);
}

const again = ({ root, argv }: Place): never => become(process.cwd(), join(root, "bin/n-ein"), argv);
const line = (): Promise<string> => new Promise((done) => {
  const reader = createInterface({ input: process.stdin });
  let said = "";
  reader.once("line", (text) => { said = text; reader.close(); });
  reader.once("close", () => { process.stdin.pause(); done(said); });
});

function installer({ root, project }: Place, what: string, args: string[]): void {
  const { status, error } = spawnSync(join(root, "bin/n-ein-install"), args, { cwd: project, stdio: "inherit" });
  if (status !== 0) throw new Error(`${what}: ${error?.message ?? `exit status ${status}`}`);
}

function openRuntime({ root, project }: Place, runtime: string, args: string[]): never {
  const bin = { pi: "bin/n-ein-dev", claude: "bin/n-ein-claude-dev" }[runtime];
  if (!bin) throw new Error(`runtime desconocido: ${runtime}`);
  return become(project, join(root, bin), args);
}

function openTui({ root, project }: Place, args: string[]): never {
  const session = tuiArgs(args);
  if (!interactive()) throw new Error("nein tui necesita una terminal; sin ella, usa bin/n-ein-dev --print");
  // El lanzador de Pi abre la interfaz con el mismo aislamiento que Pi, y hace también el relevo a Claude.
  return become(project, join(root, "bin/n-ein-dev"), session, { N_EIN_SESSION_APP: "nein" });
}

const openReviewer = ({ root, project }: Place, args: string[]): never => become(project, join(root, "bin/n-ein-previewer"), previewerArgs(args));
const openWork = ({ root, project }: Place, args: string[]): never => become(project, join(root, "bin/n-ein-work"), args.length > 0 ? args : ["status"]);

// -----------------------------------------------------------------------------
// LO QUE SE ELIGE EN LA PORTADA
// -----------------------------------------------------------------------------

async function follow(place: Place, action: string, { home }: AppState, versions: string[]): Promise<void> {
  const { root } = place, [verb = "", ...parts] = action.split(":"), what = parts.join(":");
  switch (verb) {
    case "": return;
    case "pi": case "claude": return openRuntime(place, verb, []);
    case "tui": return openTui(place, []);
    case "previewer": return openReviewer(place, [what]);
    case "work": return openWork(place, [what]);
    // Abrir con Pi una sesión elegida es decir dónde se quiere seguir.
    case "resume-pi": forgetTuiSession(home.channel, what); return openRuntime(place, "pi", ["--session", what]);
    case "resume-claude": return openRuntime(place, "claude", ["--resume", what]);
    case "resume-tui": return openTui(place, ["--session", what]);
    case "doctor": return installer(place, "doctor", ["doctor", "--target", root, "--runtime"]);
    case "update":
      // El instalador del paquete actual descarga y verifica la release; la portada vuelve ya con la nueva.
      installer(place, "actualización", ["fetch", "--channel", home.channel]);
      return again(place);
    case "restore": {
      const previous = previousInstall(root);
      process.stdout.write(`\n  Volver de ${home.version} a ${previous}.\n  Las sesiones creadas con un Pi más nuevo pueden no abrirse con el anterior.\n  ¿Seguir? [s/N] `);
      // Volver atrás exige un sí explícito.
      if (!previous || !/^(s|si|sí|y|yes)$/i.test((await line()).trim())) return;
      installer(place, "vuelta atrás", ["restore", "--target", root, "--channel", home.channel]);
      return again(place);
    }
    case "notes": {
      const p = painter(colorEnabled());
      const notes = await Promise.all(versions.map(async (version) => ({ version, text: await releaseNotes(version) })));
      // Las notas quedan en el terminal; la portada vuelve cuando se han leído.
      process.stdout.write(`\n${notesText(p, notes)}\n  ${p.fg(C.faint, "enter vuelve a la portada")} `);
      await line();
      return again(place);
    }
  }
  throw new Error(`acción desconocida: ${action}`);
}

async function home(place: Place, view: number, options: Options): Promise<void> {
  const { root, project } = place, state = await loadState(root, project), { channel, version } = state.home;
  let action = "", close = (): void => {};
  const closed = new Promise<void>((done) => { close = done; });
  const world: World = {
    now: Date.now,
    check: (force) => lookForRelease(channel, version, force),
    cycleLang: (axis) => { cycleLang(root, channel, axis); return langRows(root, channel); },
    leave: (chosen) => { action = chosen; close(); },
  };
  const l = new Launcher(world, state, view, options["no-intro"] !== true && options.once !== true && interactive());
  if (options.once || !interactive()) {
    console.log(screen(l, painter(process.stdout.isTTY === true && colorEnabled())).join("\n"));
    if (!interactive()) console.log("\n[terminal] vista única · sin TTY");
    return;
  }
  for (const signal of ["SIGTERM", "SIGHUP"] as const) process.once(signal, close);
  await show(l, closed);
  await follow(place, action, l.state, l.update?.versions ?? []);
}

/** `own` es el paquete de bin/n-ein: compilado, el programa no sabe dónde vive. */
async function main(own: string, argv: string[]): Promise<void> {
  const { options, rest } = parseOptions(argv), [order = "", ...args] = rest;
  if (options.help) return console.log(USAGE);
  const cwd = options["worker-cwd"];
  if (options["worker-host"]) return runWorker(options.project ?? ".", cwd || (options.project ?? "."), rest);
  if (options["worker-probe"]) { acquire(options.project ?? ".", cwd || (options.project ?? ".")); return; }
  if (cwd) throw new Error("--worker-cwd requiere --worker-host o --worker-probe");
  if (options.runtime && options.once) throw new Error("--runtime y --once no se pueden combinar");
  if (order && !options.runtime && !["tui", "previewer", "work"].includes(order)) throw new Error(`argumentos inesperados: ${rest.join(" ")}\n${USAGE}`);
  // CodeGraph y sus hijos heredan esto: sin telemetría ni avisos de versión, que la fija runtime.json.
  process.env.DO_NOT_TRACK = "1";
  const place: Place = { project: resolve(options.project ?? "."), root: resolve(options.root || own), argv };
  if (!statSync(place.project, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`proyecto no disponible: ${place.project}`);
  if (!existsSync(join(place.root, "runtime.json"))) throw new Error(`runtime.json no encontrado en ${place.root}; usa --root`);
  useDependencies(place.root);
  if (options.runtime) return openRuntime(place, options.runtime, rest);
  if (order === "tui") return openTui(place, args);
  if (order === "previewer") return openReviewer(place, args);
  if (order === "work") return openWork(place, args);
  const view = VIEWS[(options.view ?? "inicio").toLowerCase()];
  if (view === undefined) throw new Error(`vista desconocida: ${options.view}`);
  return home(place, view, options);
}

if (import.meta.main) {
  try {
    const [own = "", ...argv] = process.argv.slice(2);
    await main(own, argv);
    process.exit(0);
  } catch (error) {
    console.error(`[ERR] :: LAUNCH_FAIL :: reason: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
