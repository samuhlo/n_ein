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
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "TERM", "TMPDIR", "TZ", "LANG", "N_EIN_HOME", "NO_COLOR",
  "BUN_INSTALL", "PNPM_HOME", "NVM_DIR", "VOLTA_HOME", "GOROOT", "CARGO_HOME", "RUSTUP_HOME",
  "JAVA_HOME", "ANDROID_HOME", "PYENV_ROOT", "RBENV_ROOT", "DEVELOPER_DIR", "SDKROOT",
]);

const neinHome = (): string => process.env.N_EIN_HOME || join(homedir(), ".n_ein");

/**
 * Las cachés de las revisiones. En las del usuario no se escribe: de ahí salen los paquetes de su próxima instalación,
 * y Bun puede compartir el mismo archivo entre su caché y un programa ya instalado.
 */
export const reviewCache = (): string => join(neinHome(), "cache/previewer");

function cacheEnv(): Record<string, string> {
  const own = (name: string): string => join(reviewCache(), name);
  // Los navegadores ya descargados se usan donde están: pesan demasiado para bajarlos otra vez.
  const browsers = ["Library/Caches/ms-playwright", ".cache/ms-playwright"].map((path) => join(homedir(), path)).find((path) => existsSync(path));
  return {
    BUN_INSTALL_CACHE_DIR: own("bun"), npm_config_cache: own("npm"), YARN_CACHE_FOLDER: own("yarn"), PIP_CACHE_DIR: own("pip"), XDG_CACHE_HOME: own("xdg"),
    GOPATH: own("go"), GOMODCACHE: own("go/pkg/mod"), GOCACHE: own("go-build"), PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH || browsers || own("ms-playwright"),
  };
}

/** FAIL CLOSED -> Una lista de lo permitido: quitar las claves conocidas dejaría pasar la que nadie previó. */
export const cleanEnv = (env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(Object.entries(env).filter(([name]) => TOOL_ENV.has(name) || name.startsWith("LC_"))), ...cacheEnv(), CI: "1",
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

export type Rule = { path: string; open: boolean };

const names = (dir: string): string[] => { try { return readdirSync(dir); } catch { return []; } };

/**
 * Qué se lee en esta máquina: solo rutas que existen, ya resueltas, de la más general a la más concreta. Manda la
 * última que contiene a un archivo: dentro de lo cerrado puede haber algo abierto, y dentro de eso, algo cerrado.
 */
export function privatePaths(copy: string, origin: string, home = homedir()): Rule[] {
  const nein = neinHome();
  // Git necesita su configuración, con lo que incluya; al lado, `git-credential-store` guarda contraseñas sin cifrar.
  const git = join(home, ".config/git"), settings = names(git).filter((name) => !/credential/i.test(name)).map((name) => join(git, name));
  const closed = [
    ...names(home).filter((name) => PRIVATE_HOME.test(name)).map((name) => join(home, name)),
    ...PRIVATE_INSIDE.map((path) => join(home, path)),
    nein,
    ...AGENT_HOMES.flatMap((name) => process.env[name] || []),
    ...names(origin).filter((name) => PROJECT_ENV.test(name)).map((name) => join(origin, name)),
  ];
  const real = (paths: string[], open: boolean): Rule[] => [...new Set(paths.filter((path) => existsSync(path)).flatMap((path) => [path, realpathSync(path)]))].map((path) => ({ path, open }));
  // Con la misma ruta en los dos lados gana cerrar: va después.
  return [...real([copy, ...settings, ...OPEN_NEIN.map((path) => join(nein, path)), reviewCache()], true), ...real(closed, false)].sort((a, b) => a.path.length - b.path.length);
}
