// =============================================================================
// [DATA] DÓNDE VIVE TODO
// El hogar de n_ein, los runtimes que fija runtime.json y el Claude que abre.
// Los mismos sitios que usa el instalador (go/internal/layout).
// =============================================================================
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { record, str } from "../../pi-package/claude-plugin/hooks/receipt-core.ts";

export const home = (): string => (process.env.N_EIN_HOME ? resolve(process.env.N_EIN_HOME) : join(homedir(), ".n_ein"));

export function readJSON(path: string): Record<string, unknown> | undefined {
  try { return record(JSON.parse(readFileSync(path, "utf8"))); } catch { return undefined; }
}

const FIXED = /^\d+\.\d+\.\d+$/;
/** El ejecutable de un runtime gestionado, o nada si la versión no está fijada. */
export const managed = (runtime: string, version: string, name: string): string | undefined =>
  (FIXED.test(version) ? join(home(), "runtimes", runtime, version, "bin", name) : undefined);

/** Las dependencias gestionadas van delante de lo que haya en el PATH. */
export function useDependencies(packageRoot: string): void {
  const config = readJSON(join(packageRoot, "runtime.json")) ?? {};
  const own = ["node", "bun"].flatMap((name) => managed(name, str(record(config[name]).version), "")?.replace(/\/$/, "") ?? []);
  process.env.PATH = [...own, process.env.PATH ?? ""].join(delimiter);
}

/**
 * El Claude que abre n_ein: el que se diga, la copia propia o el del sistema, solo donde no hay copia
 * (desarrollo, paquetes anteriores). La configuración vive siempre en el hogar de n_ein, no en ~/.claude.
 */
export function claudeBinary(version: string): { bin: string; source: string } {
  if (process.env.N_EIN_CLAUDE_BIN) return { bin: process.env.N_EIN_CLAUDE_BIN, source: "N_EIN_CLAUDE_BIN" };
  const own = managed("claude", version, "claude");
  if (own && existsSync(own)) return { bin: own, source: "runtime Claude de n_ein" };
  const system = Bun.which("claude", { PATH: process.env.PATH });
  return system ? { bin: system, source: "claude del sistema" } : { bin: "claude", source: "claude --version" };
}
