// =============================================================================
// [DATA] DE QUIÉN ES UNA REVISIÓN
// Un pid solo no identifica a un proceso: el sistema lo reutiliza. Con la hora
// en que arrancó se sabe si quien empezó una revisión sigue siendo él, y no se
// da por viva ni se para la de otro.
// =============================================================================

import { execFileSync } from "node:child_process";

export type Owner = { pid: number; identity: string | null };

export function identityOf(pid: number): string | null {
  try {
    return execFileSync("ps", ["-p", String(pid), "-o", "lstart="], { encoding: "utf8", timeout: 1000,
      stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, LC_ALL: "C", TZ: "UTC" } }).trim() || null;
  } catch {
    return null;
  }
}

export const self = (): Owner => ({ pid: process.pid, identity: identityOf(process.pid) });

function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
}

/** Si se ha podido confirmar que es él: lo que hace falta para enviarle una señal. */
export const confirmed = ({ pid, identity }: Owner): boolean => identity !== null && identityOf(pid) === identity;

/** Si el proceso sigue siendo el que era. Lo que no se puede comprobar cuenta como vivo: no se le quita nada a nadie. */
export function alive({ pid, identity }: Owner): boolean {
  if (!running(pid)) return false;
  const actual = identity ? identityOf(pid) : null;
  return !actual || actual === identity;
}

/**
 * Para un grupo entero: se pide y, si alguien no hace caso, se corta. Se pide antes porque quien repartió trabajo
 * en grupos propios solo puede pararlo él. Al volver no queda nadie: quien espera puede salir o borrar la copia.
 */
export async function endGroup(pid: number, graceMs: number): Promise<void> {
  const send = (signal: NodeJS.Signals | 0): boolean => { try { return process.kill(-pid, signal); } catch { return false; } };
  const gone = async (ms: number): Promise<void> => { for (const limit = Date.now() + ms; send(0) && Date.now() < limit;) await new Promise((next) => setTimeout(next, 25)); };
  send("SIGTERM");
  await gone(graceMs);
  send("SIGKILL");
  await gone(1_000);
}
