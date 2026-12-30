// =============================================================================
// [AUTH] AISLAMIENTO DEL SISTEMA
// La guardia de texto no ve un `cd ../..`: el sistema operativo sí. Cada comando
// del revisor y cada sonda solo pueden escribir en la copia, los temporales y
// las cachés de herramientas (instalar dependencias, compilar): el resto del
// disco, incluido el repositorio del usuario, queda en solo lectura, y lo que
// guarda credenciales (private.ts) ni siquiera se lee. `sandbox-exec`
// en macOS, `bwrap` en Linux si está instalado. Sin ninguno, o dentro de otro
// aislamiento que no deja anidar, queda la guardia de texto y la revisión lo dice.
// =============================================================================

import { cleanEnv, privatePaths } from "./private.ts";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { BashOperations } from "@earendil-works/pi-coding-agent";
import { endGroup } from "./process.ts";

export type Sandbox = { kind: "sandbox-exec" | "bwrap" | "injected" | "none"; wrap: (command: string) => { file: string; args: string[] } };

const SANDBOX_EXEC = "/usr/bin/sandbox-exec";
/** El llavero responde por aquí, sin pasar por sus archivos. */
const KEYCHAIN = '(global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc")';
const KILL_GRACE_MS = 5_000;

function findBwrap(): string | null {
  const found = spawnSync("/bin/sh", ["-c", "command -v bwrap"], { encoding: "utf8" });
  return found.status === 0 && found.stdout.trim() ? found.stdout.trim() : null;
}

/**
 * Dónde puede escribir el revisor además de su copia. Solo las rutas que existen, ya resueltas.
 * De Bun y Go, las cachés: al lado instalan programas que el usuario ejecuta después, sin aislamiento.
 */
export function writablePaths(copy: string): string[] {
  const home = homedir();
  const candidates = [
    copy, tmpdir(), "/tmp", "/private/tmp", "/private/var/folders", "/dev",
    join(home, ".bun/install/cache"), join(home, ".cache"), join(home, ".npm"), join(home, "Library/Caches"),
    join(home, "go/pkg"), join(process.env.N_EIN_HOME || join(home, ".n_ein"), "cache"),
    // Cachés de Go que fija scripts/check.sh de n_ein.
    join(process.env.N_EIN_HOME || join(home, ".n_ein"), "dev/go-cache"),
  ];
  return [...new Set(candidates.filter((path) => existsSync(path)).map((path) => realpathSync(path)))];
}

/**
 * Los argumentos y el entorno de otro proceso, claves incluidas: macOS los da por sysctl a cualquiera del mismo usuario.
 * Van juntas: con una sola de las dos primeras reglas se siguen leyendo.
 */
const OTHER_PROCESSES = '(deny process-info*)(deny sysctl-read (sysctl-name-prefix "kern.procargs"))(allow process-info* (target self))';

const usable = (file: string, args: string[]): boolean => spawnSync(file, [...args, "/usr/bin/true"], { stdio: "ignore" }).status === 0;

export function sandboxFor(copy: string, origin: string): Sandbox {
  const plain = (command: string) => ({ file: "/bin/bash", args: ["-c", command] });
  if (process.env.N_EIN_PREVIEWER_SANDBOX === "none") return { kind: "none", wrap: plain };
  const writable = writablePaths(copy);
  // BLINDAJE -> El original se cierra al final aunque viva bajo una ruta permitida (un temporal, una caché).
  const closed = [...new Set([origin, realpathSync(origin)])];
  const hidden = privatePaths(copy, origin);
  if (process.platform === "darwin" && existsSync(SANDBOX_EXEC)) {
    const quote = (path: string): string => `"${path.replace(/["\\]/g, "\\$&")}"`;
    // En SBPL gana la última regla que coincide: primero se niega toda escritura, después se abre lo permitido.
    const subpaths = (paths: string[]): string => paths.map((path) => `(subpath ${quote(path)})`).join(" ");
    const profile = `(version 1)(allow default)(deny file-write*)(allow file-write* ${subpaths(writable)})(deny file-write* ${subpaths(closed)})${hidden.closed.length > 0 ? `(deny file-read-data ${subpaths(hidden.closed)})` : ""}${hidden.open.length > 0 ? `(allow file-read-data ${subpaths(hidden.open)})` : ""}(deny mach-lookup ${KEYCHAIN})${OTHER_PROCESSES}`;
    const args = ["-p", profile];
    if (usable(SANDBOX_EXEC, args)) return { kind: "sandbox-exec", wrap: (command) => ({ file: SANDBOX_EXEC, args: [...args, "/bin/bash", "-c", command] }) };
  }
  const bwrap = process.platform === "linux" ? findBwrap() : null;
  if (bwrap) {
    // Sin espacio de procesos propio, /proc enseña el entorno de los demás programas del usuario.
    const args = ["--unshare-pid", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", ...writable.filter((path) => path !== "/dev").flatMap((path) => ["--bind", path, path]), ...closed.flatMap((path) => ["--ro-bind", path, path]),
      // Una carpeta se tapa con una vacía y un archivo con nada; encima se vuelve a poner lo que hace falta.
      ...hidden.closed.flatMap((path) => (statSync(path).isDirectory() ? ["--tmpfs", path] : ["--ro-bind", "/dev/null", path])),
      ...hidden.open.flatMap((path) => [writable.includes(path) ? "--bind" : "--ro-bind", path, path])];
    if (usable(bwrap, args)) return { kind: "bwrap", wrap: (command) => ({ file: bwrap, args: [...args, "/bin/bash", "-c", command] }) };
  }
  return { kind: "none", wrap: plain };
}

/** Bash de Pi a través del aislamiento; para el grupo entero al cancelar o agotar el tiempo. */
export function sandboxedOperations(sandbox: Sandbox): BashOperations {
  return {
    exec(command, cwd, options) {
      return new Promise((resolve, reject) => {
        if (options.signal?.aborted) {
          reject(new Error("aborted"));
          return;
        }
        const { file, args } = sandbox.wrap(command);
        const child = spawn(file, args, { cwd, detached: true, env: cleanEnv({ ...process.env, ...options.env }), stdio: ["ignore", "pipe", "pipe"] });
        let ending: Promise<void> | undefined;
        const stop = (): void => { if (child.pid !== undefined) ending ??= endGroup(child.pid, KILL_GRACE_MS); };
        // BLINDAJE -> Pi puede salir sin esperar a sus órdenes: están en otro grupo y le sobrevivirían.
        const leave = (): void => { try { if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL"); } catch { /* ya terminó */ } };
        process.once("exit", leave);
        const timer = options.timeout ? setTimeout(stop, options.timeout * 1000) : undefined;
        options.signal?.addEventListener("abort", stop, { once: true });
        child.stdout.on("data", options.onData);
        child.stderr.on("data", options.onData);
        child.once("error", reject);
        child.once("close", async (code) => {
          if (timer) clearTimeout(timer);
          options.signal?.removeEventListener("abort", stop);
          await ending;
          process.off("exit", leave);
          resolve({ exitCode: ending ? 130 : code });
        });
      });
    },
  };
}
