// =============================================================================
// [FLOW] ESPERAR AL LANZADOR
// bin/n-ein-dev abre la interfaz y sigue preparando Pi: su hogar, el puente de
// Claude, el índice, la carpeta temporal. Cuando acaba deja aquí los argumentos
// y el entorno con los que arrancaría Pi; si no puede, por qué.
// =============================================================================
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { clean } from "./text.ts";

const LOOK_MS = 15;
const fields = (path: string): string[] => readFileSync(path, "utf8").split("\0").slice(0, -1);

/** Adopta el entorno preparado para Pi: lo que lancen las herramientas y las extensiones lo hereda. */
function adopt(path: string): void {
  const wanted = new Map(fields(path).map((entry): [string, string] => { const at = entry.indexOf("="); return [entry.slice(0, at), entry.slice(at + 1)]; }));
  for (const name of Object.keys(process.env)) if (!wanted.has(name)) delete process.env[name];
  for (const [name, value] of wanted) process.env[name] = value;
}

/** Los argumentos para abrir Pi. Sin lanzador, los de la orden. */
export async function prepared(argv: string[]): Promise<string[]> {
  const dir = process.env.N_EIN_BOOT, launcher = process.ppid;
  if (!dir) return argv;
  while (!existsSync(join(dir, "ready"))) {
    if (existsSync(join(dir, "failed"))) throw new Error(clean(readFileSync(join(dir, "log"), "utf8")).trim() || "el lanzador no pudo preparar Pi");
    if (process.ppid !== launcher) throw new Error("el lanzador terminó antes de preparar Pi");
    await Bun.sleep(LOOK_MS);
  }
  adopt(join(dir, "env"));
  return fields(join(dir, "args"));
}

/** Quien sale a media preparación no espera a que termine: crear el índice de un proyecto puede tardar minutos. */
export function abandonPreparation(): void {
  const dir = process.env.N_EIN_BOOT;
  if (!dir || existsSync(join(dir, "ready")) || existsSync(join(dir, "failed"))) return;
  writeFileSync(join(dir, "left"), "");
  const children = (pid: number): number[] => spawnSync("pgrep", ["-P", String(pid)], { encoding: "utf8" }).stdout.split("\n").map(Number).filter(Boolean);
  const tree = (pid: number): number[] => children(pid).flatMap((child) => (child === process.pid ? [] : [child, ...tree(child)]));
  for (const pid of tree(process.ppid)) try { process.kill(pid, "SIGTERM"); } catch { /* ya había terminado */ }
}
