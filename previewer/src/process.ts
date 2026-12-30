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
