// =============================================================================
// [FLOW] TRABAJADOR CON PROPIETARIO
// El equipo de agentes ejecuta cada trabajador detrás del launcher. La entrada
// pertenece al padre: al cerrarse se detiene el grupo y el bloqueo del árbol se
// conserva hasta su salida. Los comandos del hijo heredan el mismo descriptor:
// matar un supervisor no libera un árbol donde aún quedan escritores.
// =============================================================================
import { dlopen, FFIType } from "bun:ffi";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { fstatSync, mkdirSync, openSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LOCK_EX = 2, LOCK_NB = 4;
/** El descriptor por el que un trabajador recibe el bloqueo de quien lo lanzó. */
const LEASE_FD = 3;
const TERM_MS = 500, KILL_MS = 2_000;

/** Bloquea el árbol mientras alguien tenga abierto el descriptor, también un proceso hijo. */
function leaseAt(dir: string, project: string): number {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // BUNKER -> No borrar el archivo: recrearlo permitiría bloquear inodos distintos.
  const fd = openSync(join(dir, "n_ein-runtime.lock"), "a+", 0o600);
  // Ni Bun ni Node tienen flock, y un archivo de marca no se suelta solo cuando muere su dueño.
  const { symbols } = dlopen(process.platform === "darwin" ? "libSystem.B.dylib" : "libc.so.6", { flock: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 } });
  if (symbols.flock(fd, LOCK_EX | LOCK_NB) === 0) return fd;
  throw new Error(`RUNTIME_BUSY: el árbol sigue ocupado por otro proceso; no se puede asignar al trabajador: ${project}`);
}

/** Un lector conserva identidad propia aunque su carpeta viva dentro de un repositorio. */
function directoryLease(directory: string): number {
  const key = createHash("sha256").update(realpathSync(directory)).digest("hex");
  // Pi recibe su carpeta temporal como TMPDIR; el bloqueo vive donde lo ven todas las sesiones.
  return leaseAt(join(process.env.N_EIN_SYSTEM_TMPDIR || tmpdir(), "n-ein-runtime-locks", key), directory);
}

function projectLease(project: string): number {
  let gitDir: string;
  try { gitDir = execFileSync("git", ["-C", project, "rev-parse", "--absolute-git-dir"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return directoryLease(project); }
  return leaseAt(gitDir, project);
}

/** El bloqueo del árbol donde se trabaja o, para un lector de otra carpeta, el suyo. */
export const acquire = (project: string, cwd: string): number => (project === cwd ? projectLease(project) : directoryLease(project));

function inherited(): number | undefined {
  const given = process.env.N_EIN_LEASE_FD;
  if (!given) return undefined;
  if (given !== String(LEASE_FD)) throw new Error("WORKER_LEASE: descriptor inválido");
  try { fstatSync(LEASE_FD); } catch (error) { throw new Error(`WORKER_LEASE: ${error instanceof Error ? error.message : String(error)}`); }
  return LEASE_FD;
}

/** Ejecuta el trabajador hasta que termine, se cierre la entrada o llegue una señal, y detiene lo que deje. */
export async function runWorker(project: string, cwd: string, [command, ...args]: string[]): Promise<void> {
  if (!command) throw new Error("WORKER_COMMAND: falta ejecutable");
  const lease = inherited() ?? acquire(project, cwd);
  const child = spawn(command, args, { cwd, detached: true, stdio: ["pipe", "inherit", "inherit", lease], env: { ...process.env, N_EIN_LEASE_FD: String(LEASE_FD) } });
  const input = child.stdin!;
  const group = (signal: NodeJS.Signals): void => { if (child.pid) try { process.kill(-child.pid, signal); } catch { /* el grupo ya no existe */ } };
  const ended = new Promise<string>((resolve) => {
    child.once("error", (error) => resolve(error.message));
    child.once("exit", (code, signal) => resolve(code === 0 ? "" : signal ? `signal: ${signal}` : `exit status ${code}`));
  });
  const orphaned = new Promise<string>((resolve) => {
    process.stdin.once("end", () => resolve("WORKER_STOP: parent disconnected"));
    input.once("error", () => resolve("WORKER_STOP: parent disconnected"));
  });
  const told = new Promise<string>((resolve) => { for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.once(signal, () => resolve("WORKER_STOP: signal")); });
  process.stdin.pipe(input);
  const result = await Promise.race([ended, orphaned, told]);
  const gone = (limit: number): Promise<boolean> => Promise.race([ended.then(() => true), Bun.sleep(limit).then(() => false)]);
  // BLINDAJE -> La salida del líder no basta: también se detiene su grupo.
  group("SIGTERM");
  await gone(TERM_MS);
  group("SIGKILL");
  if (!(await gone(KILL_MS))) throw new Error("WORKER_STOP: exit unconfirmed");
  if (result) throw new Error(result);
}
