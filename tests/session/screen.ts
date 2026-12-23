// [CHECK] Terminal de mentira para la interfaz de sesión: recibe teclas y deja leer la pantalla.
// Pi es el real que fija runtime.json; su hogar, el proyecto y el modelo son de usar y tirar.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Terminal } from "@earendil-works/pi-tui";
import { piRuntime } from "../pi-runtime.ts";

export const root = resolve(import.meta.dir, "../..");
process.env.N_EIN_PI_MODULES = join(piRuntime, "global/node_modules");
process.env.COLORTERM = "truecolor";

export type Bench = { area: string; project: string; home: string };

export function bench(name: string): Bench {
  const area = realpathSync(mkdtempSync(join(tmpdir(), `nein-session-${name}-`)));
  const project = join(area, "project");
  const home = join(area, "home");
  mkdirSync(project);
  mkdirSync(home);
  writeFileSync(join(home, "settings.json"), JSON.stringify({ quietStartup: true, retry: { baseDelayMs: 20 } }));
  execFileSync("git", ["init", "-q", "-b", "trabajo"], { cwd: project });
  // GUARD -> Ni los modelos, ni la cuota, ni las sesiones de quien ejecuta la suite.
  for (const inherited of Object.keys(process.env)) if (/^(N_EIN|HERDR|MOSHI|PI|CLAUDE)_/.test(inherited) && inherited !== "N_EIN_PI_MODULES") delete process.env[inherited];
  process.env.N_EIN_HOME = join(area, "nein");
  process.env.PI_SKIP_VERSION_CHECK = "1";
  process.env.PI_OFFLINE = "1";
  process.env.PI_CODING_AGENT_DIR = home;
  process.env.PI_CODING_AGENT_SESSION_DIR = join(home, "sessions");
  return { area, project, home };
}

/** Los argumentos con los que bin/n-ein-dev abre una sesión, con el modelo de prueba. */
export function argv(...extra: string[]): string[] {
  return [
    "--no-extensions", "--no-skills", "--no-prompt-templates", "--no-themes",
    "-e", join(root, "pi-package"), "-e", join(root, "tests/fixtures/tui-provider.ts"),
    "--use-theme", "ein", "--model", "tui-test/model", "--thinking", "off", ...extra,
  ];
}

export class FakeTerminal implements Terminal {
  kittyProtocolActive = false;
  running = false;
  title = "";
  written = "";
  private input: (data: string) => void = () => {};
  private resized: () => void = () => {};
  constructor(public columns = 120, public rows = 34) {}
  start(onInput: (data: string) => void, onResize: () => void): void { this.input = onInput; this.resized = onResize; this.running = true; }
  stop(): void { this.running = false; }
  async drainInput(): Promise<void> {}
  write(data: string): void { this.written += data; }
  moveBy(): void {}
  hideCursor(): void {}
  showCursor(): void {}
  clearLine(): void {}
  clearFromCursor(): void {}
  clearScreen(): void {}
  restoreOnExit(): void {}
  setTitle(title: string): void { this.title = title; }
  setProgress(): void {}
  setProgramStatus(): void {}
  press(...keys: string[]): void { for (const key of keys) this.input(key); }
  resize(columns: number, rows: number): void { this.columns = columns; this.rows = rows; this.resized(); }
}

export const KEY = { enter: "\r", tab: "\t", esc: "\x1b", up: "\x1b[A", down: "\x1b[B", ctrlC: "\x03", ctrlD: "\x04", ctrlO: "\x0f", ctrlT: "\x14" } as const;

/** Espera a que la condición se cumpla; si no llega, falla enseñando la pantalla. */
export async function until(what: string, condition: () => boolean, screen: () => string, limit = 15_000): Promise<void> {
  const end = Date.now() + limit;
  while (!condition()) {
    if (Date.now() > end) throw new Error(`no llegó: ${what}\n${screen()}`);
    await Bun.sleep(15);
  }
}
