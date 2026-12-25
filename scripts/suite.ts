// =============================================================================
// [CHECK] VARIAS PRUEBAS A LA VEZ
// Lee órdenes por la entrada, una por línea, y ejecuta unas cuantas a la vez.
// Una prueba que pasa ocupa una línea; de la que falla se enseña lo que dijo,
// entero y sin mezclarse con las demás, y la suite falla al acabar.
//   uso: scripts/suite.ts < lista      N_EIN_CHECK_JOBS=1 las pone en fila
// =============================================================================
import { spawn } from "node:child_process";
import { availableParallelism } from "node:os";

// Muchas pruebas abren Pi o una terminal y miden plazos: con todos los núcleos ocupados fallarían por lentas.
const SHARE = 0.6, MOST = 6;
const wanted = process.env.N_EIN_CHECK_JOBS;
const jobs = wanted === undefined ? Math.max(1, Math.min(MOST, Math.floor(availableParallelism() * SHARE))) : Number(wanted);
if (!Number.isInteger(jobs) || jobs < 1) {
  console.error(`[ERR] :: CHECK_JOBS :: value: ${wanted}`);
  process.exit(64);
}

type Result = { command: string; seconds: number; code: number | null; output: string };

const running = new Set<number>();
function run(command: string): Promise<Result> {
  const started = performance.now(), said: Buffer[] = [];
  return new Promise((done) => {
    const child = spawn("bash", ["-euo", "pipefail", "-c", command], { stdio: ["ignore", "pipe", "pipe"], detached: true });
    if (child.pid) running.add(child.pid);
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk: Buffer) => said.push(chunk));
    const end = (code: number | null): void => {
      if (child.pid) running.delete(child.pid);
      done({ command, code, seconds: (performance.now() - started) / 1000, output: Buffer.concat(said).toString("utf8").trimEnd() });
    };
    child.once("error", (error) => { said.push(Buffer.from(error.message)); end(null); });
    child.once("close", end);
  });
}

// Cortar la suite no deja sus pruebas en marcha.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.once(signal, () => {
    for (const pid of running) try { process.kill(-pid, "SIGTERM"); } catch { /* ya había terminado */ }
    process.exit(130);
  });
}

const commands = (await Bun.stdin.text()).split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
if (commands.length === 0) {
  console.error("[ERR] :: CHECK_EMPTY :: reason: no llegó ninguna prueba");
  process.exit(64);
}
const started = performance.now(), pending = [...commands], failed: Result[] = [];
await Promise.all(Array.from({ length: Math.min(jobs, commands.length) }, async () => {
  for (let command = pending.shift(); command !== undefined; command = pending.shift()) {
    const result = await run(command);
    console.log(`${result.code === 0 ? "[OK] ++" : "[ERR] ::"} ${result.seconds.toFixed(1).padStart(5)} s · ${command}`);
    if (result.code !== 0) failed.push(result);
  }
}));
for (const { command, code, output } of failed) console.error(`\n[ERR] :: CHECK_FAIL :: command: ${command} | exit: ${code ?? "sin arrancar"}\n${output}`);
console.log(`\n${commands.length - failed.length}/${commands.length} pruebas en ${((performance.now() - started) / 1000).toFixed(0)} s, ${jobs} a la vez`);
process.exit(failed.length > 0 ? 1 : 0);
