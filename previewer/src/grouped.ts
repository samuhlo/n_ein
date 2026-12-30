// =============================================================================
// [FLOW] EJECUTAR EN UN GRUPO PROPIO
// Las sondas y la suite del proyecto pueden dejar procesos en segundo plano. Se
// ejecutan en su propio grupo, que muere entero al acabar, al agotar el tiempo o
// al parar la revisión.
// =============================================================================

import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { StringDecoder } from "node:string_decoder";
import { cleanEnv } from "./private.ts";
import { PROBE_PREFIX } from "./probe-result.ts";

const OUTPUT_LIMIT = 4_000;
/** Lo que se espera a que un grupo cierre lo suyo antes de cortarlo. */
const STOP_GRACE_MS = 1_000;

export const tail = (text: string, limit: number): string => (text.length > limit ? `…${text.slice(-limit)}` : text);

/** `exitCode` es null si no terminó por sí mismo; `timedOut` dice si fue por tiempo o por parar la revisión. */
export type Execution = { exitCode: number | null; output: string; records: string[]; timedOut: boolean };

/** Ejecuta en su propio grupo de procesos y lo mata entero al acabar: nada de la sonda sobrevive a la revisión. */
export function runGrouped(file: string, args: string[], cwd: string, timeoutMs: number, signal?: AbortSignal): Promise<Execution> {
  return new Promise((done) => {
    const child = spawn(file, args, { cwd, env: cleanEnv(), detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    let timedOut = false;
    const records: string[] = [];
    const stdout = new StringDecoder("utf8"), stderr = new StringDecoder("utf8");
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    // El resultado va por stdout, separado de las trazas; conservar dos basta para rechazar duplicados.
    lines.on("line", (line) => { if (line.startsWith(PROBE_PREFIX) && records.length < 2) records.push(line.length <= 4096 ? line : `${PROBE_PREFIX}<too long>`); });
    const collect = (text: string): void => { output = tail(output + text, OUTPUT_LIMIT * 2); };
    const signalGroup = (name: NodeJS.Signals): void => {
      try {
        if (child.pid !== undefined) process.kill(-child.pid, name);
      } catch {
        // El grupo ya no existe.
      }
    };
    // Se pide y después se corta: quien repartió trabajo en grupos propios solo puede pararlo él.
    const abort = (): void => {
      if (timedOut) return;
      timedOut = true;
      signalGroup("SIGTERM");
      setTimeout(() => signalGroup("SIGKILL"), STOP_GRACE_MS);
    };
    const timer = setTimeout(abort, timeoutMs);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    child.stdout.on("data", (chunk: Buffer) => collect(stdout.write(chunk)));
    child.stderr.on("data", (chunk: Buffer) => collect(stderr.write(chunk)));
    child.once("error", (error) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      done({ exitCode: null, output: error.message, records: [], timedOut });
    });
    let exit: { code: number | null; signal: NodeJS.Signals | null } = { code: null, signal: null };
    child.once("exit", (code, signal) => {
      exit = { code, signal };
      clearTimeout(timer);
      // BLINDAJE -> Lo que la sonda dejó en segundo plano muere con ella; si no, retendría la salida abierta.
      if (!timedOut) signalGroup("SIGKILL");
    });
    child.once("close", () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      collect(stdout.end() + stderr.end());
      done({ exitCode: timedOut || exit.signal ? null : exit.code, output: tail(output.trim(), OUTPUT_LIMIT), records, timedOut });
    });
  });
}
