// =============================================================================
// [AUTH] LO QUE LA REVISIÓN NO VE
// En una revisión corre código que nadie ha leído: el de la rama y el de sus
// dependencias. No recibe las claves del entorno ni puede leer los sitios
// habituales donde se guardan las demás. Una clave en otro sitio sigue siendo
// legible, y la red está abierta: hace falta para instalar.
// =============================================================================

import { existsSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Lo que hace falta para encontrar herramientas y cachés; nada de esto es una credencial. */
const TOOL_ENV = new Set([
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "TERM", "TMPDIR", "TZ", "LANG", "N_EIN_HOME", "XDG_CACHE_HOME", "NO_COLOR",
  "BUN_INSTALL", "PNPM_HOME", "NVM_DIR", "VOLTA_HOME", "GOPATH", "GOROOT", "GOCACHE", "GOMODCACHE", "CARGO_HOME", "RUSTUP_HOME",
  "JAVA_HOME", "ANDROID_HOME", "PYENV_ROOT", "RBENV_ROOT", "DEVELOPER_DIR", "SDKROOT", "PLAYWRIGHT_BROWSERS_PATH",
]);

/** FAIL CLOSED -> Una lista de lo permitido: quitar las claves conocidas dejaría pasar la que nadie previó. */
export const cleanEnv = (env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(Object.entries(env).filter(([name]) => TOOL_ENV.has(name) || name.startsWith("LC_"))), CI: "1",
});

/** Entradas de la carpeta personal que guardan sesiones, claves o lo que se tecleó, también sus copias (`.codex-prueba`, `.git-credentials-x`). */
const PRIVATE_HOME = /^\.(ssh|aws|azure|gnupg|kube|docker|netrc|npmrc|pypirc|git-credentials|config|claude|codex|gemini|copilot|pi|ein|n_ein|opencode|mcp-auth|linear|expo|warp|hermes|codeium|engram|atuin|password-store|env|(bash|zsh|python|node_repl|psql|mysql)_history|histfile|viminfo)($|[-._])/;
const PRIVATE_INSIDE = [
  "Library/Keychains", "Library/Application Support", "Library/Cookies", "Library/Containers", "Library/Group Containers", "Library/Mobile Documents", "Library/Mail", "Library/Messages",
  ".local/share/opencode", ".local/share/keyrings", ".local/share/atuin", ".local/share/fish", ".cache/huggingface/token", ".cargo/credentials.toml", ".gradle/gradle.properties", ".m2/settings.xml",
];
/** Pi y Claude pueden guardar sesiones y credenciales donde digan estas variables. */
const AGENT_HOMES = ["N_EIN_AGENT_DIR", "N_EIN_CLAUDE_DIR", "PI_CODING_AGENT_DIR", "PI_CODING_AGENT_SESSION_DIR", "CLAUDE_CONFIG_DIR"];
/** Dentro de lo cerrado, lo que las herramientas necesitan: lo que n_ein instala. */
const OPEN_NEIN = ["runtimes", "installations", "cache", "dev/go-cache", "dev/toolchain"];
/** Las claves en la raíz del propio proyecto: la copia no las lleva, el original sí. */
const PROJECT_ENV = /^\.(env|dev\.vars)($|\.)/;

export type Private = { closed: string[]; open: string[] };

const names = (dir: string): string[] => { try { return readdirSync(dir); } catch { return []; } };

/** Lo que se cierra a la lectura en esta máquina: solo rutas que existen, ya resueltas. La copia se lee siempre, viva donde viva. */
export function privatePaths(copy: string, origin: string, home = homedir()): Private {
  const nein = process.env.N_EIN_HOME || join(home, ".n_ein");
  const real = (paths: string[]): string[] => [...new Set(paths.filter((path) => existsSync(path)).flatMap((path) => [path, realpathSync(path)]))];
  // Git necesita su configuración, con lo que incluya; al lado, `git-credential-store` guarda contraseñas sin cifrar.
  const git = join(home, ".config/git"), settings = names(git).filter((name) => !/credential/i.test(name)).map((name) => join(git, name));
  return {
    closed: real([
      ...names(home).filter((name) => PRIVATE_HOME.test(name)).map((name) => join(home, name)),
      ...PRIVATE_INSIDE.map((path) => join(home, path)),
      nein,
      ...AGENT_HOMES.flatMap((name) => process.env[name] || []),
      ...names(origin).filter((name) => PROJECT_ENV.test(name)).map((name) => join(origin, name)),
    ]),
    open: real([copy, ...settings, ...OPEN_NEIN.map((path) => join(nein, path))]),
  };
}
