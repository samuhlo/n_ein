// =============================================================================
// [AUTH] MODOS DE PERMISOS
// Los de Claude Code: qué se ejecuta sin preguntar en cada uno. Aquí se decide y
// no se pregunta nada: guard.ts habla con el usuario y con el modelo que revisa.
// =============================================================================

import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, normalize, relative, resolve, sep } from "node:path";
import { dangerous, program, segments, type Danger, type GuardContext } from "./guard-core.ts";

export type Mode = "auto" | "manual" | "edits" | "plan" | "bypass" | "dontAsk";

/** El orden de shift+tab, como en Claude Code. Saltarse los permisos solo entra si la sesión se abrió así. */
const CYCLE: readonly Mode[] = ["manual", "edits", "plan", "bypass", "auto"];
export const available = (bypass: boolean): Mode[] => CYCLE.filter((mode) => mode !== "bypass" || bypass);

export function nextMode(mode: Mode, bypass: boolean): Mode {
  const list = available(bypass);
  return list[(list.indexOf(mode) + 1) % list.length]!;
}

/** Los nombres de `--permission-mode` en Claude Code, y los de n_ein. */
const NAMES: Record<string, Mode> = {
  auto: "auto", automatico: "auto", manual: "manual", default: "manual", acceptedits: "edits", edits: "edits", ediciones: "edits",
  plan: "plan", bypasspermissions: "bypass", bypass: "bypass", dontask: "dontAsk",
};
export const modeNamed = (name: string): Mode | undefined => NAMES[name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()];

export type Verdict =
  | { kind: "pass" }
  /** Decide el usuario. */
  | { kind: "ask"; about: "command" | "edit" | "tool"; danger?: Danger }
  /** Decide el modelo que revisa. */
  | { kind: "review"; why: string; danger?: Danger }
  | { kind: "deny"; reason: string };

const PASS: Verdict = { kind: "pass" };

// -----------------------------------------------------------------------------
// COMANDOS QUE SOLO LEEN
// -----------------------------------------------------------------------------

const READERS = new Set([
  "ls", "cat", "echo", "printf", "pwd", "head", "tail", "grep", "egrep", "fgrep", "rg", "find", "wc", "which", "diff", "cmp", "stat", "du", "df", "cd",
  "file", "sort", "uniq", "cut", "tr", "nl", "basename", "dirname", "realpath", "readlink", "date", "true", "false", "test", "[", "jq", "column",
  "comm", "tree", "uname", "whoami", "id", "ps", "type", "shasum", "sha256sum", "md5", "sleep",
]);
// Opciones con las que un lector escribe o ejecuta.
const WRITES: Record<string, RegExp> = {
  find: /^-(delete|exec|execdir|ok|okdir|fprint|fprintf|fprint0|fls)$/,
  sort: /^(-[a-zA-Z]*o|--output|--compress-program|-T|--temporary-directory)/,
  rg: /^--(pre|hostname-bin)\b/,
  tree: /^-[a-zA-Z]*o/,
  date: /^(-[a-zA-Z]*s|--set)/,
  file: /^(-C|--compile)/,
};
const GIT_READS = new Set(["status", "log", "diff", "show", "rev-parse", "rev-list", "ls-files", "ls-tree", "blame", "describe", "merge-base", "shortlog", "cat-file", "grep", "for-each-ref", "name-rev", "cherry", "check-ignore", "diff-tree", "version"]);
const GIT_LISTS: Record<string, RegExp> = {
  branch: /^(-a|-r|-v|-vv|--all|--remotes|--list|--show-current|--(no-)?(merged|contains)(=.*)?|--format=.*|--sort=.*|--verbose)$/,
  tag: /^(-l|--list|-n\d*|--(no-)?(merged|contains)(=.*)?|--format=.*|--sort=.*|--points-at(=.*)?)$/,
  remote: /^(-v|--verbose|show|get-url)$/,
  stash: /^(list|show)$/,
  worktree: /^list$/,
  config: /^(--get|--get-all|--get-regexp|--list|-l)$/,
  reflog: /^(show)$/,
};

function gitReads(args: string[]): boolean {
  let index = 0;
  // `-c` puede fijar un programa que Git ejecute; solo se admite cambiar de carpeta y quitar el paginador.
  while (args[index]?.startsWith("-")) {
    if (args[index] === "-C") index += 2;
    else if (args[index] === "--no-pager" || args[index] === "--no-optional-locks") index++;
    else return false;
  }
  const [name = "", ...rest] = args.slice(index);
  if (rest.some((arg) => /^(--output|--ext-diff|--textconv|-O|--open-files-in-pager|--upload-pack|--exec)/.test(arg))) return false;
  if (GIT_READS.has(name)) return true;
  const lists = GIT_LISTS[name];
  if (!lists) return false;
  if (rest.length === 0) return name !== "config" && name !== "stash" && name !== "worktree";
  if (!lists.test(rest[0]!)) return false;
  if (name !== "branch" && name !== "tag") return true;
  // `git branch nueva` crea, también con `-v`: un nombre suelto solo vale como filtro de una lista.
  const filter = rest.some((arg) => /^(-l|--list|-n\d*|--(no-)?(merged|contains)|--points-at)$/.test(arg));
  return rest.every((arg) => (arg.startsWith("-") ? lists.test(arg) : filter));
}

/** Redirecciones que no escriben ningún fichero: descartar la salida o juntar las dos. */
const QUIET = /(?:\d?>&\d|&>\s*\/dev\/null|\d?>>?\s*\/dev\/null)(?=[\s;|&)]|$)/g;

/** Las partes del comando, si se pueden leer de principio a fin sin ejecutar nada. */
function plain(command: string): string[][] | undefined {
  // Fuera de comillas simples, una sustitución ejecuta otro comando.
  const bare = command.replace(/'[^']*'/g, "''");
  if (/`|\$\(|[<>]\(|<<|\$\{[^}]*@/.test(bare)) return undefined;
  const quiet = command.replace(QUIET, " ");
  if (/>/.test(quiet.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, "''"))) return undefined;
  return segments(quiet).map(({ words }) => words);
}

function reads(words: string[]): boolean {
  // Una variable del entorno puede cambiar qué programa se ejecuta (`GIT_PAGER=…`, `PATH=…`).
  const [name = "", ...args] = words;
  if (name === "git") return gitReads(args);
  if (!READERS.has(name)) return false;
  if (name === "uniq") return args.filter((arg) => !arg.startsWith("-")).length < 2;
  if (name === "date" && args.some((arg) => !/^[-+]/.test(arg))) return false;
  // Una variable puede traer la opción que escribe.
  return !WRITES[name] || !args.some((arg) => WRITES[name]!.test(arg) || arg.includes("$"));
}

export function readOnly(command: string): boolean {
  const parts = plain(command);
  // Y un comodín suelto puede abrirse en un fichero que se llame como ella.
  const loose = /(^|\s)[*?[]/.test(command.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, "''"));
  if (loose && parts?.some(([name = ""]) => WRITES[name])) return false;
  return parts !== undefined && parts.length > 0 && parts.every(reads);
}

// -----------------------------------------------------------------------------
// FICHEROS
// -----------------------------------------------------------------------------

const PROTECTED_DIRS = new Set([".git", ".vscode", ".idea", ".husky", ".cargo", ".devcontainer", ".yarn", ".mvn", ".claude", ".pi", ".ssh", ".aws", ".gnupg"]);
const PROTECTED_FILES = new Set([
  ".gitconfig", ".gitmodules", ".bashrc", ".bash_profile", ".bash_login", ".bash_aliases", ".bash_logout", ".zshrc", ".zprofile", ".zshenv", ".zlogin", ".zlogout",
  ".profile", ".envrc", ".npmrc", ".yarnrc", ".yarnrc.yml", ".pnp.cjs", ".pnp.loader.mjs", ".pnpmfile.cjs", "bunfig.toml", ".bunfig.toml", ".bazelrc", ".bazelversion",
  ".bazeliskrc", ".pre-commit-config.yaml", "lefthook.yml", "lefthook.yaml", ".lefthook.yml", ".lefthook.yaml", "gradle-wrapper.properties",
  "maven-wrapper.properties", ".devcontainer.json", ".ripgreprc", "pyrightconfig.json", ".mcp.json", ".claude.json",
]);

/** Donde acaba de verdad una escritura: resuelve los enlaces de la parte que ya existe. */
function landing(path: string, cwd: string, home: string): string {
  const full = normalize(path === "~" || path.startsWith("~/") ? join(home, path.slice(1)) : isAbsolute(path) ? path : resolve(cwd, path));
  let known = full;
  while (!existsSync(known) && dirname(known) !== known) known = dirname(known);
  try { return join(realpathSync(known), relative(known, full)); } catch { return full; }
}
const real = (path: string): string => { try { return realpathSync(path); } catch { return normalize(path); } };
const inside = (path: string, root: string): boolean => path.startsWith(real(root).replace(/\/+$/, "") + sep);

/** Lo que cambia cómo trabajan Git, la terminal o los agentes: no es un fichero más del proyecto. */
function isProtected(path: string, context: GuardContext): boolean {
  const full = landing(path, context.cwd, context.home);
  const from = [context.cwd, context.home].map(real).find((root) => inside(full, root));
  // El disco de macOS no distingue mayúsculas: `.ENVRC` es `.envrc`.
  const parts = (from ? relative(from, full) : full).toLowerCase().split(sep);
  return PROTECTED_FILES.has(basename(full).toLowerCase()) || parts.some((part, at) => PROTECTED_DIRS.has(part) || (part === ".config" && ["git", "fish"].includes(parts[at + 1] ?? "")));
}

const mine = (path: string, context: GuardContext): boolean => {
  const full = landing(path, context.cwd, context.home);
  return inside(full, context.cwd) || context.scratch.some((root) => inside(full, root));
};

const FILE_COMMANDS = new Set(["mkdir", "touch", "rm", "rmdir", "mv", "cp", "sed"]);

/** `mkdir`, `mv`, `rm`… sobre rutas a la vista y dentro del proyecto, solos o entre comandos que leen. */
function localFiles(command: string, context: GuardContext): boolean {
  const parts = plain(command);
  if (!parts || parts.length === 0) return false;
  // Tras un `cd` las rutas relativas ya no son las del proyecto.
  const moves = parts.some((words) => ["cd", "pushd", "popd"].includes(words[0] ?? ""));
  return parts.every((words) => {
    if (reads(words)) return true;
    const found = program(words);
    if (moves || !found || found.name !== words[0] || !FILE_COMMANDS.has(found.name)) return false;
    // Una opción con una ruta dentro (`--target-directory=/etc`) no se mira: se pregunta.
    if (found.args.some((arg) => arg.startsWith("-") && arg.includes("/"))) return false;
    let paths = found.args.filter((arg) => !arg.startsWith("-"));
    if (found.name === "sed") {
      // El `-i ''` de macOS deja un argumento vacío delante del guion.
      paths = paths.filter(Boolean);
      // Solo el guion como primer argumento, sin las órdenes de sed que escriben o ejecutan.
      if (found.args.some((arg) => /^(-e|-f|--expression|--file)/.test(arg)) || /(^|[;{}\d$/])\s*[wWerR]\s|[^\w\s][gpIM\d]*[ew](?=[\s;}]|$)/.test(paths[0] ?? "")) return false;
      paths = paths.slice(1);
    }
    return paths.length > 0 && paths.every((path) => !/[$*?[{~]/.test(path) && mine(path, context) && !isProtected(path, context));
  });
}

// -----------------------------------------------------------------------------
// LA DECISIÓN
// -----------------------------------------------------------------------------

/** Herramientas que no tocan el proyecto, o que ya preguntan por su cuenta. */
const HARMLESS = new Set([
  "read", "grep", "find", "ls", "codegraph_explore", "nein_ask", "nein_work", "nein_set_task", "nein_escalate", "nein_handoff", "nein_plan",
  // Lo que llame un guion de codemode vuelve a pasar por aquí.
  "codemode",
]);

export const PLANNING = "Plan mode: investigate and propose, without changing anything yet. File edits are blocked. Shell commands that only read run freely; any other is reviewed first and stopped if it would change the project, Git or an external service. When the plan is ready, write it in your reply and then call nein_plan so the user can approve it. Approval ends plan mode and authorizes building exactly that plan.";
const NOT_IN_PLAN = `Blocked by plan mode. ${PLANNING}`;
export const NOT_ALLOWED = "Blocked: this session runs with don't ask, so anything that needs approval is denied. Continue without it and report what was left out.";

export type Call = { tool: string; input: Record<string, unknown> };
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** El comando de shell que lanza la llamada, si lanza alguno. */
export function shellOf({ tool, input }: Call): string | undefined {
  if (tool !== "bash" && tool !== "nein_job") return undefined;
  return text(input.command).trim() ? text(input.command) : undefined;
}

function judge(mode: Mode, call: Call, context: GuardContext): Verdict {
  const { tool, input } = call;
  if (HARMLESS.has(tool)) return PASS;
  if (tool === "bash" || tool === "nein_job") {
    const command = shellOf(call);
    if (command === undefined) return PASS;
    const danger = dangerous(command, context);
    if (danger?.critical) return { kind: "ask", about: "command", danger };
    if (mode === "bypass") return PASS;
    if (mode === "auto") return danger ? { kind: "review", why: danger.reason, danger } : PASS;
    if (!danger && readOnly(command)) return PASS;
    if (mode === "plan") return { kind: "review", why: "the session is in plan mode, where nothing may change yet", ...(danger ? { danger } : {}) };
    if (mode === "edits" && !danger && localFiles(command, context)) return PASS;
    return { kind: "ask", about: "command", ...(danger ? { danger } : {}) };
  }
  if (tool === "edit" || tool === "write") {
    const path = text(input.path);
    if (mode === "bypass") return PASS;
    const guarded = isProtected(path, context);
    if (mode === "auto") return guarded ? { kind: "review", why: "this file controls how Git, the shell or an agent behaves" } : PASS;
    const full = landing(path, context.cwd, context.home);
    // Un borrador en la carpeta temporal no cambia el proyecto.
    if (mode === "plan") return !inside(full, context.cwd) && mine(path, context) ? PASS : { kind: "deny", reason: NOT_IN_PLAN };
    return mode === "edits" && !guarded && mine(path, context) ? PASS : { kind: "ask", about: "edit" };
  }
  if (mode === "auto" || mode === "bypass") return PASS;
  // Un equipo escribe en sus propias copias; planificando no se lanza.
  return mode === "plan" && tool === "nein_team" ? { kind: "deny", reason: NOT_IN_PLAN } : { kind: "ask", about: "tool" };
}

/** Qué se hace con una llamada en este modo. */
export function decide(mode: Mode, call: Call, context: GuardContext): Verdict {
  const verdict = judge(mode === "dontAsk" ? "manual" : mode, call, context);
  return mode === "dontAsk" && verdict.kind === "ask" ? { kind: "deny", reason: NOT_ALLOWED } : verdict;
}
