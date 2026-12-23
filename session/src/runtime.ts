// =============================================================================
// [DATA] DÓNDE ESTÁ PI
// Los paquetes salen del Pi que instala n_ein, por ruta, y no del node_modules
// que haya más cerca: dos copias de Pi en un proceso no comparten nada. Es el
// mismo Pi que comprueba bin/n-ein-dev.
// =============================================================================
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

const packageRoot = resolve(import.meta.dir, "../..");

function modulesDir(): string {
  if (process.env.N_EIN_PI_MODULES) return process.env.N_EIN_PI_MODULES;
  const version: string = JSON.parse(readFileSync(join(packageRoot, "runtime.json"), "utf8")).pi.version;
  const managed = join(process.env.N_EIN_HOME || join(homedir(), ".n_ein"), "runtimes/pi", version);
  const { N_EIN_PI_BIN } = process.env, bin = N_EIN_PI_BIN ? dirname(N_EIN_PI_BIN) : join(managed, "bin");
  // bin/pi es un enlace a global/node_modules/.bin: se sube desde donde está el enlace, no desde su destino.
  return join(existsSync(bin) ? dirname(realpathSync(bin)) : managed, "global/node_modules");
}

export const modules = modulesDir();
/** El paquete del agente, o nada si no está instalado. */
export const agent: string | undefined = [join(modules, "@earendil-works/pi-coding-agent")].find((path) => existsSync(join(path, "package.json")));
