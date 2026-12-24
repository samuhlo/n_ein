// =============================================================================
// [CORE] LO COMÚN DE ABRIR UN AGENTE
// Pi y Claude se abren desde el mismo paquete, canal y hogar, terminan igual y
// pueden pasarse el trabajo. Aquí está lo que comparten sus lanzadores.
// =============================================================================
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { constants, homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { langDirective, loadLang } from "../../../pi-package/lang.ts";
import { loadModels, type EffectiveModels } from "../../../pi-package/models.ts";
import { home, readJSON } from "../home.ts";
import { record, str } from "../../../pi-package/claude-plugin/hooks/receipt-core.ts";

/** Lo que impide abrir: una línea con su motivo y el código con el que sale la orden. */
export class Refusal extends Error {
  constructor(code: string, detail: string, readonly status: number) { super(`[ERR] :: ${code} :: ${detail}`); }
}

export type Place = {
  /** El paquete: un checkout o una instalación. */
  root: string;
  channel: string;
  home: string;
  /** El repositorio desde el que se abre, o la carpeta: el relevo vuelve aquí aunque una herramienta cambie de cwd. */
  project: string;
  /** Un aviso que no impide abrir. */
  say(line: string): void;
};

export const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function openPlace(root: string, say: Place["say"] = (line) => console.error(line)): Place {
  const marker = join(root, ".n-ein-channel"), channel = existsSync(marker) ? readFileSync(marker, "utf8").split("\n")[0]! : "dev";
  if (!["dev", "preview", "stable"].includes(channel)) throw new Refusal("CHANNEL_BAD", `value: ${channel}`, 64);
  const project = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).stdout?.trim() || realpathSync(process.cwd());
  process.env.N_EIN_COORDINATOR_ROOT = project;
  return { root, channel, home: home(), project, say };
}

/** La versión fijada de un runtime, o nada si el paquete no la trae. */
export const pinned = (root: string, runtime: string): string => str(record(readJSON(join(root, "runtime.json"))?.[runtime]).version);

export function modelsOf({ root, channel }: Place): EffectiveModels {
  try { return loadModels(root, channel); } catch (error) { throw new Refusal("MODELS_BAD", `reason: ${reasonOf(error)}`, 64); }
}

export function languageOf({ root, channel }: Place): string {
  try { return langDirective(loadLang(root, channel)); } catch (error) { throw new Refusal("LANG_BAD", `reason: ${reasonOf(error)}`, 64); }
}

/** El hogar de un agente. Nunca el del usuario ni el de Ein: ahí hay sesiones y credenciales que no son de n_ein. */
export function ownHome(path: string, ...foreign: string[]): string {
  if (foreign.some((name) => path === join(homedir(), name))) throw new Refusal("HOME_INVALID", `path: ${path}`, 64);
  return path;
}

// -----------------------------------------------------------------------------
// LO QUE EL AGENTE DEJA AL SALIR
// -----------------------------------------------------------------------------

/** Los ficheros por los que el agente dice a quién pasa el trabajo y qué sesión tenía abierta. */
export type Notes = { signal: string; resume: string; clean(): void };

export function takeNotes(owner: number): Notes {
  const dir = mkdtempSync(join(tmpdir(), "n-ein-notes."));
  const notes = { signal: join(dir, "handoff"), resume: join(dir, "resume"), clean: (): void => rmSync(dir, { recursive: true, force: true }) };
  for (const path of [notes.signal, notes.resume]) writeFileSync(path, "", { mode: 0o600 });
  process.once("exit", notes.clean);
  // Solo escribe quien es hijo de `owner`: un Pi abierto desde las herramientas del agente hereda la variable.
  Object.assign(process.env, { N_EIN_HANDOFF_SIGNAL: notes.signal, N_EIN_RESUME_FILE: notes.resume, N_EIN_RESUME_OWNER: String(owner) });
  return notes;
}

/** El resumen que dejó el agente para el otro runtime, si pidió el cambio. */
export function handoffIn(notes: Notes, to: "pi" | "claude"): string | undefined {
  const text = readFileSync(notes.signal, "utf8");
  if (!text) return undefined;
  const [destination = "", summary = ""] = text.split("\n");
  if (destination !== to || !existsSync(summary)) throw new Refusal("HANDOFF_BAD", `target: ${destination}`, 69);
  return summary;
}

/** Sigue siendo este proceso, ya como ese programa: la terminal, las señales y el código de salida son los suyos. */
export function become(bin: string, args: string[], notes: Notes, env: NodeJS.ProcessEnv = process.env): never {
  notes.clean();
  return process.execve!(bin, [bin, ...args], env as Record<string, string>);
}

/** Ejecuta el agente en esta terminal y devuelve su código de salida. */
export async function runHere(bin: string, args: string[]): Promise<number> {
  const child = spawn(bin, args, { stdio: "inherit", env: process.env });
  // ctrl+c llega a los dos: decide el agente. Las otras van solo al lanzador y se le pasan, para que guarde antes de salir.
  const heard = (["SIGINT", "SIGTERM", "SIGHUP"] as const).map((signal) => {
    const pass = (): void => { if (signal !== "SIGINT") child.kill(signal); };
    process.on(signal, pass);
    return (): void => { process.off(signal, pass); };
  });
  const code = await new Promise<number>((done) => {
    child.once("error", (error) => { console.error(`[ERR] :: AGENT_START :: binary: ${bin} | reason: ${error.message}`); done(126); });
    child.once("exit", (status, signal) => done(status ?? 128 + constants.signals[signal!]));
  });
  for (const forget of heard) forget();
  return code;
}

/** La carpeta como la escribió el usuario, sin resolver enlaces, si sigue siendo esta. */
export function workingDir(): string {
  const { PWD } = process.env, real = process.cwd();
  try { return PWD && realpathSync(PWD) === realpathSync(real) ? PWD : real; } catch { return real; }
}

/** Lanza la orden y, si algo impide abrir, lo dice y sale con su código. */
export async function command(run: () => Promise<number>): Promise<never> {
  try { process.exit(await run()); } catch (error) {
    console.error(error instanceof Refusal ? error.message : `[ERR] :: OPEN_FAIL :: reason: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
    process.exit(error instanceof Refusal ? error.status : 1);
  }
}
