// =============================================================================
// [FLOW] ABRIR LA TUI DEL REVISOR
// El revisor se ve en la TUI de Go del launcher. Con una terminal delante se
// abre aquí mismo; sin ella (el agente, los comandos de Pi y Claude) el
// launcher la lleva a una pestaña de Herdr o dice qué escribir, y esa línea
// vuelve a quien preguntó.
// =============================================================================

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

/** El launcher del paquete: instalado en bin/, o el de desarrollo que compila check.sh en dist/. */
export function launcherBin(packageRoot: string): string | null {
  const custom = process.env.N_EIN_LAUNCHER_BIN;
  if (custom) return existsSync(custom) ? custom : null;
  return [join(packageRoot, "bin/n-ein"), join(packageRoot, "dist/n-ein")].find((path) => existsSync(path)) ?? null;
}

export type Opened = { inPlace: boolean; ok: boolean; message: string };

export function openReviewer(packageRoot: string, cwd: string, options: { chain?: string; here?: boolean } = {}): Opened {
  const launcher = launcherBin(packageRoot);
  if (!launcher) return { inPlace: false, ok: false, message: "// 003 REVISOR · ábrelo en una terminal con: nein previewer" };
  const args = ["--root", packageRoot, "--project", cwd, "previewer", "open", ...(options.chain ? ["--chain", options.chain] : [])];
  if (options.here) {
    const result = spawnSync(launcher, args, { stdio: "inherit", env: process.env });
    return { inPlace: true, ok: result.status === 0, message: "" };
  }
  const result = spawnSync(launcher, args, { encoding: "utf8", env: process.env, stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 });
  const message = result.stdout.trim() || result.stderr.trim() || `// 003 REVISOR · no se pudo abrir: ${result.error?.message ?? `código ${result.status}`}`;
  return { inPlace: false, ok: result.status === 0, message };
}
