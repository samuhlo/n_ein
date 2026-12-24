// =============================================================================
// [FLOW] ABRIR PI
// Pi con su configuración, autenticación y sesiones dentro del hogar de n_ein, y
// solo con los recursos del paquete y los de la lista del usuario. Con
// N_EIN_SESSION_APP=nein lo abre `nein tui`, con todo lo demás igual.
//   uso: pi.ts <paquete> [argumentos de Pi]        (bin/n-ein-dev)
// =============================================================================
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isatty } from "node:tty";
import { memoryDirective } from "../../../pi-package/memory.ts";
import { printResume } from "../../../pi-package/resume.ts";
import { record } from "../../../pi-package/claude-plugin/hooks/receipt-core.ts";
import { prepareIndex } from "./codegraph.ts";
import { become, command, handoffIn, languageOf, modelsOf, openPlace, ownHome, pinned, Refusal, runHere, takeNotes, workingDir, type Notes, type Place } from "./place.ts";

/** Quién enseña la sesión: Pi, `nein tui` o nadie (una comprobación sin terminal). */
type Face = "pi" | "nein" | "check";
export type ReadyPi = {
  bin: string;
  args: string[];
  notes: Notes;
  /** La lista de extensiones del usuario, si trae alguna. */
  list: string | undefined;
  /** El entorno del relevo a Claude: el de Pi, con el temporal del sistema. Claude tiene su propia carpeta. */
  handoffEnv: NodeJS.ProcessEnv;
};

/** Cambia un JSON que comparte con el usuario; lo que él haya puesto se respeta y, si no se entiende, no se toca. */
function adjust(path: string, code: string, place: Place, change: (current: Record<string, unknown>) => Record<string, unknown>): void {
  try {
    const before = existsSync(path) ? record(JSON.parse(readFileSync(path, "utf8"))) : {}, after = change(before);
    if (JSON.stringify(after) !== JSON.stringify(before)) writeFileSync(path, `${JSON.stringify(after, null, 2)}\n`);
  } catch { place.say(`[WARN] :: ${code} :: path: ${path}`); }
}

function findPi({ root, home }: Place, expected: string): string {
  const bin = process.env.N_EIN_PI_BIN || join(home, "runtimes/pi", expected, "bin/pi"), found = Bun.which(bin);
  if (!found) throw new Refusal("PI_MISSING", `binary: ${bin} | fix: n-ein-install runtime --source ${root}`, 69);
  // El Pi gestionado dice su versión en su manifiesto; preguntársela a él es arrancar Node (0,1 s). A otro sí se le pregunta.
  const manifest = join(bin.replace(/\/bin\/pi$/, ""), "global/node_modules/@earendil-works/pi-coding-agent/package.json");
  const actual = existsSync(manifest) ? String(record(JSON.parse(readFileSync(manifest, "utf8"))).version) : spawnSync(found, ["--version"], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).stdout?.trim();
  if (actual !== expected) throw new Refusal("PI_VERSION", `expected: ${expected} | actual: ${actual}`, 69);
  return bin;
}

/**
 * Con el puente instalado, Pi ofrece los modelos de Claude con la suscripción, mediante el Claude Code
 * de n_ein y el mismo hogar y login que `nein claude`. Sin él, Pi arranca igual.
 */
function bridge(place: Place, agentDir: string): string[] {
  const { root, home, channel } = place, version = pinned(root, "claudeBridge");
  const dir = join(home, "runtimes/claude-bridge", version || "none", "global/node_modules/pi-claude-bridge");
  if (!version || !existsSync(join(dir, "package.json"))) return [];
  const claudeDir = ownHome(process.env.N_EIN_CLAUDE_DIR || join(home, channel, "claude"), ".claude", ".claude-ein");
  mkdirSync(claudeDir, { recursive: true });
  // El puente escribe sus sesiones en este hogar y su Claude las retoma desde el mismo.
  process.env.CLAUDE_CONFIG_DIR = claudeDir;
  // BLINDAJE -> El puente arranca Claude con el entorno de Pi; el envoltorio le quita las claves de
  // Anthropic exportadas para que no pase a la API de pago. Sin Claude gestionado, el envoltorio falla.
  const claude = Bun.which(process.env.N_EIN_CLAUDE_BIN || join(home, "runtimes/claude", pinned(root, "claude") || "none", "bin/claude"));
  if (claude) process.env.N_EIN_BRIDGE_CLAUDE_BIN = claude;
  else delete process.env.N_EIN_BRIDGE_CLAUDE_BIN;
  // n_ein fija el Claude del puente y apaga AskClaude salvo que el usuario lo encienda; el resto es suyo.
  const wrapper = join(root, "bin/n-ein-claude-bridge");
  adjust(join(agentDir, "claude-bridge.json"), "BRIDGE_CONFIG_SKIP", place, (before) => ({
    ...before, askClaude: { enabled: false, ...record(before.askClaude) },
    ...(existsSync(wrapper) ? { provider: { ...record(before.provider), pathToClaudeCodeExecutable: wrapper } } : {}),
  }));
  return ["-e", dir];
}

/** Las extensiones del usuario: una ruta absoluta por línea; `#` comenta y `~/` se expande. */
function ownExtensions({ say }: Place, list: string): string[] {
  if (!existsSync(list)) return [];
  const known = join(homedir(), ".pi/agent/extensions");
  return readFileSync(list, "utf8").split("\n").flatMap((line) => {
    const said = line.trim(), path = said.startsWith("~/") ? join(homedir(), said.slice(2)) : said;
    if (!said || said.startsWith("#")) return [];
    const skip = (reason: string): string[] => { say(`[WARN] :: PI_EXT_SKIP :: reason: ${reason} | path: ${path} | list: ${list}`); return []; };
    if (!path.startsWith("/")) return skip("ruta relativa");
    if (!existsSync(path)) return skip("no existe");
    // Los avisos de estas dos ya los da n_ein, en Pi y en la interfaz propia: no se cargan otra vez.
    if (path === join(known, "herdr-agent-state.ts")) return [];
    if (path === join(known, "moshi-hooks.ts")) {
      // La lista anterior ya era una elección explícita. Un Pi sin terminal no representa al panel que lo lanzó.
      if (process.env.N_EIN_SESSION_UI) process.env.N_EIN_MOSHI ||= "1";
      return [];
    }
    return ["-e", path];
  });
}

/**
 * Pi no tiene carpeta temporal propia y sus pruebas acababan en /tmp o en el proyecto. Cada apertura crea
 * una en el temporal del sistema y se la da como TMPDIR. No se borra al salir, para poder revisarla: la
 * limpia un arranque posterior, cuando su dueño (.owner) ya no vive.
 */
function sessionTmp(system: string): string {
  mkdirSync(system, { recursive: true });
  for (const name of readdirSync(system).filter((entry) => entry.startsWith("n-ein-pi."))) {
    const dir = join(system, name);
    try {
      if (!lstatSync(dir).isDirectory()) continue;
      const owner = readFileSync(join(dir, ".owner"), "utf8").split("\n")[0]!;
      // FAIL CLOSED -> Sin un pid legible no se sabe de quién es: se deja.
      if (!/^\d+$/.test(owner) || alive(Number(owner))) continue;
      rmSync(dir, { recursive: true, force: true });
    } catch { /* sin dueño, o ya la está limpiando otro */ }
  }
  const dir = mkdtempSync(join(system, "n-ein-pi."));
  writeFileSync(join(dir, ".owner"), `${process.pid}\n`);
  // FRICTION CUT -> Pi guarda en TMPDIR lo que compila de sus extensiones (jiti) y Node su caché de código:
  // siguen en el temporal del sistema, o cada sesión arrancaría en frío (unos 0,4 s más).
  mkdirSync(join(system, "jiti"), { recursive: true });
  symlinkSync(join(system, "jiti"), join(dir, "jiti"));
  process.env.NODE_COMPILE_CACHE ||= join(system, "node-compile-cache");
  return dir;
}

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (error) { return error instanceof Error && "code" in error && error.code === "EPERM"; }
}

/** Deja listos el hogar, el índice, el puente y el entorno, y devuelve con qué se abre Pi. */
export async function preparePi(place: Place, face: Face, given: string[], signal?: AbortSignal): Promise<ReadyPi> {
  const { root, channel, home, say } = place, own = (name: string): string => join(root, "pi-package", name);
  const { version, principal } = modelsOf(place), language = languageOf(place), memory = memoryDirective();
  const agentDir = ownHome(process.env.N_EIN_AGENT_DIR || join(home, channel, "pi-agent"), ".pi/agent", ".pi-ein", ".pi-ein/agent");
  const bin = findPi(place, version);

  // Un índice que falta se crea antes de que el agente lo consulte.
  const codegraph = await prepareIndex({ root, opening: true, say, quiet: face === "nein", ...(signal ? { signal } : {}) });
  signal?.throwIfAborted();
  if (codegraph) process.env.N_EIN_CODEGRAPH_BIN = codegraph;
  else delete process.env.N_EIN_CODEGRAPH_BIN;
  mkdirSync(agentDir, { recursive: true });
  Object.assign(process.env, {
    DO_NOT_TRACK: "1", PI_CODING_AGENT_DIR: agentDir, PI_CODING_AGENT_SESSION_DIR: join(agentDir, "sessions"),
    // n_ein fija la versión de Pi y la actualiza con su propio instalador: el aviso de `pi update` confundiría.
    PI_SKIP_VERSION_CHECK: "1",
    // Las skills llaman a las herramientas del paquete por esta raíz, como en Claude.
    N_EIN_ROOT: root,
  });
  // RUIDO -> El banner de n_ein sustituye al listado de arranque de Pi; si el usuario fijó quietStartup, se respeta.
  adjust(join(agentDir, "settings.json"), "SETTINGS_SKIP", place, (settings) => ({ ...settings, quietStartup: settings.quietStartup ?? true }));
  // shift+tab cambia el modo de permisos, como en Claude Code. Pi la reserva para el esfuerzo del modelo, que
  // pasa a alt+e; si el usuario ya eligió tecla para él, se respeta.
  adjust(join(agentDir, "keybindings.json"), "KEYBINDINGS_SKIP", place, (keys) => ("app.thinking.cycle" in keys ? keys : { ...keys, "app.thinking.cycle": "alt+e" }));

  delete process.env.N_EIN_SESSION_UI;
  if (face === "nein") process.env.N_EIN_SESSION_UI = "rpc";
  else if (isatty(0) && isatty(1)) process.env.N_EIN_SESSION_UI = "tui";
  const bridged = bridge(place, agentDir), list = process.env.N_EIN_PI_EXTENSIONS_FILE || join(home, channel, "pi-extensions"), extensions = ownExtensions(place, list);
  // La extensión resume.ts solo escribe si su proceso es hijo de este dueño. `nein tui` lleva Pi dentro: su padre es el nuestro.
  const notes = takeNotes(face === "pi" ? process.pid : process.ppid);
  const systemTmp = (process.env.N_EIN_SYSTEM_TMPDIR || process.env.TMPDIR || "/tmp").replace(/\/$/, ""), tmp = sessionTmp(systemTmp);
  Object.assign(process.env, { N_EIN_SYSTEM_TMPDIR: systemTmp, TMPDIR: tmp });
  const scratch = `Scratch directory for this session: ${tmp} (also $TMPDIR). Put temporary files, throwaway scripts and test output there instead of the project or /tmp. It stays after the session for review.`;
  return {
    // Se guarda ya: `nein tui` y las extensiones comparten proceso con Pi y pueden cambiar el suyo.
    handoffEnv: { ...process.env, TMPDIR: systemTmp },
    bin, notes, list: extensions.length > 0 ? list : undefined,
    args: [
      // BLINDAJE -> Desde fuera del proyecto solo entran los recursos explícitos del paquete y de la lista.
      "--no-extensions", "--no-skills", "--no-prompt-templates", "--no-themes", "-e", join(root, "pi-package"), ...bridged, ...extensions,
      ...[own("persona.md"), own("pi-only.md"), own("flow.md"), language, memory, scratch].flatMap((text) => ["--append-system-prompt", text]),
      "--use-theme", "ein", "--model", principal.model, "--thinking", principal.thinking, ...given,
    ],
  };
}

/** Pi solo imprime su pista para volver en la sesión interactiva; tras print, JSON o RPC tampoco va la de n_ein. */
const interactive = (args: string[]): boolean => !args.some((arg, at) => arg === "-p" || arg === "--print" || ((arg === "json" || arg === "rpc") && args[at - 1] === "--mode"));

/** Lo que queda al salir: el relevo a Claude, que sigue en esta terminal, o cómo volver a la sesión. */
function leave({ root }: Place, { notes, list, handoffEnv }: ReadyPi, code: number, hint: boolean): number {
  // Pi no arranca si una extensión no carga, y su pista (`pi -ne`) no sirve dentro de n_ein.
  if (code !== 0 && list) console.error(`[WARN] :: PI_EXT_CHECK :: list: ${list} | fix: si Pi no arrancó por una extensión, coméntala con #`);
  const summary = handoffIn(notes, "claude");
  if (summary) return become(join(root, "bin/n-ein-claude-dev"), ["--handoff", summary], notes, handoffEnv);
  if (hint && isatty(1)) printResume("pi", { root, record: readFileSync(notes.resume, "utf8"), project: workingDir(), launcher: join(root, "bin/n-ein-dev") });
  return code;
}

async function open(root: string, given: string[]): Promise<number> {
  // BLINDAJE -> Se elige para este lanzador: Pi y lo que Pi lance no lo heredan.
  const app = process.env.N_EIN_SESSION_APP || "pi";
  delete process.env.N_EIN_SESSION_APP;
  if (app !== "pi" && app !== "nein") throw new Refusal("SESSION_APP_BAD", `value: ${app}`, 64);
  if (app === "pi") {
    const place = openPlace(root);
    process.env.N_EIN_CHANNEL = place.channel;
    const ready = await preparePi(place, "pi", given);
    return leave(place, ready, await runHere(ready.bin, ready.args), interactive(given));
  }
  const session = await import("../../../session/src/main.ts");
  if (given[0] === "--demo") return session.demo(root);
  // Lo que se diga mientras se prepara no se escribe sobre la interfaz: si no llega a abrir, lo enseña ella.
  const said: string[] = [], checking = given[0] === "--check";
  const place = openPlace(root, checking ? undefined : (line) => { said.push(line); });
  process.env.N_EIN_CHANNEL = place.channel;
  if (checking) {
    const ready = await preparePi(place, "check", given.slice(1));
    return leave(place, ready, await session.check(root, ready.args), false);
  }
  let ready: ReadyPi | undefined, refused = 0;
  const code = await session.session(root, given, async (signal) => {
    try {
      ready = await preparePi(place, "nein", given, signal);
      refused = 0;
      return ready.args;
    } catch (error) {
      // El código de salida de la orden es el de lo que impidió abrir, aunque la interfaz siga ahí para contarlo. Salir a
      // media preparación es a propósito.
      refused = signal.aborted ? 0 : error instanceof Refusal ? error.status : 1;
      throw new Error([...said.splice(0), error instanceof Error ? error.message : String(error)].join("\n"));
    }
  });
  return ready ? leave(place, ready, code, false) : code || refused;
}

if (import.meta.main) {
  const [root = "", ...given] = process.argv.slice(2);
  await command(() => open(root, given));
}
