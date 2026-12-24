// =============================================================================
// [AUTH] COMANDOS DESTRUCTIVOS
// Reconoce las formas directas de lo que no se deshace: historia publicada,
// ramas, cambios sin guardar, borrados recursivos y datos. No interpreta shell:
// sigue las variables y los `cd` que la propia orden deja a la vista, y lo que no
// puede leer se trata como dudoso.
// =============================================================================

import { spawnSync } from "node:child_process";
import { existsSync, lstatSync } from "node:fs";
import { basename, dirname, isAbsolute, join, normalize, relative, resolve, sep } from "node:path";

export type Danger = {
  kind: "git" | "archivos" | "datos";
  /** Para el diálogo del usuario, en el idioma de la interfaz. */
  label: string;
  /** Para el agente: qué hace el comando y por qué se detuvo. */
  reason: string;
  /** Borra la raíz, el hogar o el proyecto entero: se pregunta en todos los modos. */
  critical?: true;
};

/** El primer directorio de `scratch` es el TMPDIR de los comandos. */
export type GuardContext = { cwd: string; scratch: readonly string[]; home: string };
/** Un comando simple y el operador que lo une con el anterior. */
type Segment = { words: string[]; after: string };

const OPERATORS = [";", "&&", "||", "|&", "|", "&", "\n", "(", ")", "`"];
const WRAPPERS = new Set(["sudo", "env", "command", "exec", "nohup", "time", "nice", "xargs", "timeout"]);
// Van delante de un comando sin serlo: `do rm …`, `then git …`.
const KEYWORDS = new Set(["do", "then", "else", "elif", "if", "while", "until", "!", "{"]);
// Carpetas que el proyecto regenera: borrarlas no pierde trabajo.
const GENERATED = new Set(["node_modules", "dist", "build", "coverage", ".nuxt", ".next", ".output", ".turbo", ".cache", "__pycache__", ".pytest_cache", "target"]);
const DB_CLIENTS = new Set(["psql", "mysql", "mariadb", "sqlite3", "duckdb", "sqlcmd"]);
const SQL_DESTRUCTION = /\b(drop\s+(table|database|schema|view|index)|truncate\b|delete\s+from\s+[\w."]+\s*(;|$|["']))/im;

// Una carpeta que acaba de crear mktemp está en el temporal.
const MKTEMP = /\$\(\s*mktemp(?:\s+-d)?(?:\s+-t\s+[\w.-]+)?\s*\)/g;

/** El cuerpo de un heredoc es texto para el comando, no otro comando. */
function withoutHeredocs(command: string): string {
  return command.replace(/<<-?\s*(['"]?)([A-Za-z_]\w*)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\n|$)/g, (raw) => raw.slice(0, raw.indexOf("\n")));
}

/** Palabras de cada comando simple, con las comillas resueltas y los operadores como frontera. */
export function segments(command: string): Segment[] {
  const result: Segment[] = [];
  let after = "";
  let words: string[] = [];
  let word = "";
  let started = false;
  let quote: "'" | '"' | null = null;
  const endWord = () => {
    if (started) words.push(word);
    word = "";
    started = false;
  };
  const endSegment = () => {
    endWord();
    if (words.length) { result.push({ words, after }); after = ""; }
    words = [];
  };
  for (let i = 0; i < command.length; i++) {
    const char = command[i]!;
    if (quote) {
      if (char === quote) quote = null;
      else if (char === "\\" && quote === '"' && i + 1 < command.length) word += command[++i];
      else word += char;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      started = true;
      continue;
    }
    if (char === "\\" && i + 1 < command.length) {
      word += command[++i];
      started = true;
      continue;
    }
    const operator = OPERATORS.find((op) => command.startsWith(op, i));
    if (operator) {
      endSegment();
      after += operator;
      i += operator.length - 1;
      continue;
    }
    if (char === " " || char === "\t") {
      endWord();
      continue;
    }
    word += char;
    started = true;
  }
  endSegment();
  return result;
}

/** El comando real tras asignaciones y envoltorios como `sudo` o `env`. */
export function program(words: string[]): { name: string; args: string[] } | undefined {
  let index = 0, wrapped = false;
  while (index < words.length) {
    const word = words[index]!;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(word) || KEYWORDS.has(word)) index++;
    else if (WRAPPERS.has(basename(word))) wrapped = ++index > 0;
    // Las opciones del envoltorio, con su valor: `nice -n 5`, `timeout -k 2 10s`, `sudo -u root`.
    else if (wrapped && (word.startsWith("-") || /^-[ug]$/.test(words[index - 1]!) || /^\d+(\.\d+)?[smhd]?$/.test(word))) index++;
    else break;
  }
  const name = words[index];
  return name === undefined ? undefined : { name: basename(name), args: words.slice(index + 1) };
}

const shortFlags = (args: string[]) => args.filter((arg) => /^-[A-Za-z]+$/.test(arg)).join("");
const has = (args: string[], ...names: string[]) => args.some((arg) => names.some((name) => arg === name || arg.startsWith(`${name}=`)));

function git(args: string[]): Danger | undefined {
  let index = 0;
  // Opciones globales antes del subcomando: `-C dir`, `-c clave=valor`, `--git-dir=...`.
  while (index < args.length && args[index]!.startsWith("-")) {
    index += ["-C", "-c", "--git-dir", "--work-tree", "--namespace"].includes(args[index]!) ? 2 : 1;
  }
  const sub = args[index];
  const rest = args.slice(index + 1);
  const flags = shortFlags(rest);
  const stop = (label: string, reason: string): Danger => ({ kind: "git", label, reason });
  switch (sub) {
    case "push":
      if (has(rest, "--force", "--force-with-lease", "--mirror") || flags.includes("f"))
        return stop("git push forzado reescribe la historia publicada", "a forced push rewrites published history");
      if (has(rest, "--delete", "--prune") || flags.includes("d") || rest.some((arg) => arg.startsWith(":") && arg.length > 1))
        return stop("git push borra ramas o tags remotos", "this push deletes remote branches or tags");
      if (rest.some((arg) => arg.startsWith("+")))
        return stop("git push con + fuerza la referencia remota", "a + refspec force-updates the remote ref");
      return undefined;
    case "reset":
      return has(rest, "--hard") ? stop("git reset --hard descarta cambios sin guardar", "reset --hard discards uncommitted work") : undefined;
    case "clean":
      return (has(rest, "--force") || flags.includes("f")) && !has(rest, "--dry-run") && !flags.includes("n")
        ? stop("git clean borra archivos sin seguimiento", "git clean deletes untracked files")
        : undefined;
    case "branch":
      return has(rest, "--delete", "--force") || /[dDf]/.test(flags)
        ? stop("git branch borra o fuerza una rama", "this deletes or force-moves a branch")
        : undefined;
    case "checkout":
      return has(rest, "--force") || flags.includes("f") || rest.includes(".") || (rest.includes("--") && rest.indexOf("--") < rest.length - 1)
        ? stop("git checkout descarta cambios del árbol de trabajo", "this checkout discards working-tree changes")
        : undefined;
    case "switch":
      return has(rest, "--force", "--discard-changes") || /[fC]/.test(flags)
        ? stop("git switch descarta cambios o reinicia una rama", "this switch discards working-tree changes or resets a branch")
        : undefined;
    case "restore":
      return (has(rest, "--staged") || flags.includes("S")) && !has(rest, "--worktree") && !flags.includes("W")
        ? undefined
        : stop("git restore descarta cambios del árbol de trabajo", "restore discards working-tree changes");
    case "stash":
      return rest[0] === "drop" || rest[0] === "clear" ? stop("git stash borra cambios guardados", "this deletes stashed changes") : undefined;
    case "filter-branch":
    case "filter-repo":
      return stop("reescribe toda la historia del repositorio", "this rewrites the repository history");
    default:
      return undefined;
  }
}

function within(path: string, root: string): boolean {
  const base = normalize(root).replace(/[\\/]+$/, "");
  return path.startsWith(base + sep) && path.length > base.length + 1;
}

// -----------------------------------------------------------------------------
// [FLOW] VARIABLES Y CARPETAS DE LA PROPIA ORDEN
// Se reúnen todos los valores que una variable puede tener y todas las carpetas
// en que un comando puede acabar: un borrado es seguro si lo es en todas.
// -----------------------------------------------------------------------------

const ASSIGNMENT = /^([A-Za-z_]\w*)(\+?)=([\s\S]*)$/;
const DECLARES = new Set(["export", "local", "declare", "typeset", "readonly"]);
// Cambian variables sin nombrarlas donde se pueda leer.
const OPAQUE = new Set(["eval", "source", ".", "let"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "fish"]);
// Más combinaciones que estas no son una orden que se pueda juzgar leyéndola.
const MOST = 32;

type Values = Map<string, string[] | undefined>;

function assigned(all: Segment[]): Values {
  const values: Values = new Map();
  const forget = (name: string): void => { values.set(name, undefined); };
  const loose: string[] = [];
  let opaque = false;
  for (const { words: full } of all) {
    // El cuerpo de una función o de un `if` también asigna.
    const words = full.slice(full.findIndex((word) => !KEYWORDS.has(word)) >>> 0);
    const from = DECLARES.has(words[0]!) ? 1 : 0;
    let index = from;
    for (; index < words.length; index++) {
      const [, name, append, value] = ASSIGNMENT.exec(words[index]!) ?? [];
      if (name === undefined || value === undefined) break;
      // `P=x comando $P` no usa el valor nuevo; un valor con espacios se parte en varias rutas.
      if (append || /\s/.test(value) || (from === 0 && !words.slice(index).every((word) => ASSIGNMENT.test(word)))) forget(name);
      else if (!values.has(name)) values.set(name, [value]);
      else values.get(name)?.push(value);
    }
    loose.push(...words.slice(index));
    opaque ||= OPAQUE.has(program(words)?.name ?? "");
  }
  // IFS decide por dónde se parte un valor en varias rutas.
  opaque ||= values.has("IFS");
  for (const name of values.keys()) if (opaque || loose.includes(name)) forget(name);
  return values;
}

/** Lo que `text` puede valer tras sustituir variables; nada, si alguna no se conoce. */
function expand(text: string, values: Values, context: GuardContext, depth = 0): string[] | undefined {
  const found = /\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/.exec(text);
  if (!found) return text.includes("$") || text.includes("`") ? undefined : [text];
  const name = (found[1] ?? found[2])!;
  const known = values.has(name) ? values.get(name)
    : name === "TMPDIR" ? context.scratch.slice(0, 1)
      : name === "HOME" ? [context.home]
        : name === "TMP" || name === "TEMP" ? (process.env[name] ? [process.env[name]!] : undefined) : undefined;
  if (!known || depth > MOST) return undefined;
  const result: string[] = [];
  for (const value of known) {
    const more = expand(text.slice(0, found.index) + value + text.slice(found.index + found[0].length), values, context, depth + 1);
    if (!more || result.length + more.length > MOST) return undefined;
    result.push(...more);
  }
  return result;
}

const trimmed = (path: string): string => normalize(path).replace(/(?<=.)[\\/]+$/, "");

/** Las rutas a las que puede apuntar `raw` desde cualquiera de esas carpetas; nada, si no se sabe. */
function places(raw: string, from: string[] | undefined, values: Values, context: GuardContext): string[] | undefined {
  const paths: string[] = [];
  for (const text of expand(raw, values, context) ?? [undefined]) {
    if (text === undefined) return undefined;
    const path = text === "~" || text.startsWith("~/") ? join(context.home, text.slice(1)) : text;
    if (isAbsolute(path)) paths.push(trimmed(path));
    else if (from) paths.push(...from.map((dir) => trimmed(resolve(dir, path))));
    else return undefined;
    if (paths.length > MOST) return undefined;
  }
  return paths;
}

/** Cada comando con las carpetas en que puede ejecutarse. */
function* located(all: Segment[], values: Values, context: GuardContext): Generator<{ words: string[]; dirs: string[] | undefined }> {
  let dirs: string[] | undefined = [trimmed(context.cwd)];
  // Con `cd x && …` se está en x; tras otro operador el `cd` pudo fallar y seguir donde estaba.
  let before: string[] | undefined;
  let moved = false;
  for (const { words, after } of all) {
    if (moved && after !== "&&") {
      dirs = dirs && before ? [...new Set([...before, ...dirs])] : undefined;
      moved = false;
    }
    yield { words, dirs };
    const found = program(words);
    if (found?.name !== "cd" && found?.name !== "pushd" && found?.name !== "popd") continue;
    const target = found.args.filter((arg) => !/^-[LPe]+$/.test(arg));
    if (!moved) before = dirs;
    else before = dirs && before ? [...new Set([...before, ...dirs])] : undefined;
    dirs = found.name === "popd" || target.length > 1 || target[0] === "-" ? undefined : places(target[0] ?? context.home, dirs, values, context);
    moved = true;
  }
}

/** Seguro: algo regenerable del proyecto que Git no registra, o algo del temporal fuera del proyecto. */
function safePath(path: string, context: GuardContext): boolean {
  if (/[`*?{[]/.test(path)) return false;
  const project = trimmed(context.cwd);
  // GUARD -> Un proyecto que vive en el temporal sigue siendo el proyecto: solo pasa lo regenerable.
  if (path === project || within(path, project)) {
    const parts = relative(project, path).split(sep), at = parts.findIndex((part) => GENERATED.has(part));
    // Fuera de Git, dentro de una carpeta regenerable no se sabe qué hay: solo pasa la carpeta entera.
    return at >= 0 && !parts.includes(".git") && untrackedOutput(project, relative(project, path), at < parts.length - 1);
  }
  return context.scratch.some((root) => within(path, root));
}

/** La raíz, el hogar, el proyecto, algo que los contiene, o todo lo que hay dentro. */
function criticalPath(path: string, context: GuardContext): boolean {
  const whole = trimmed(path.replace(/\/\*+$/, "/"));
  return whole === sep || [context.home, context.cwd].map(trimmed).some((root) => whole === root || within(root, whole));
}

function untrackedOutput(cwd: string, target: string, requireGit: boolean): boolean {
  let path = cwd;
  try {
    for (const part of target.split(sep)) {
      path = join(path, part);
      if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() || existsSync(join(path, ".git"))) return false;
    }
    // Fuera de Git se mantiene la excepción original, sin ampliarla a cualquier descendiente.
    let root = cwd;
    while (!existsSync(join(root, ".git"))) {
      if (dirname(root) === root) return !requireGit;
      root = dirname(root);
    }
    const tracked = spawnSync("git", ["--no-optional-locks", "--literal-pathspecs", "-c", "core.fsmonitor=false", "ls-files", "--", target], {
      cwd, timeout: 2000, stdio: ["ignore", "pipe", "ignore"],
    });
    return tracked.status === 0 && tracked.stdout.length === 0;
  } catch {
    return false;
  }
}

function rm(args: string[], dirs: string[] | undefined, values: Values, context: GuardContext): Danger | undefined {
  const flags = shortFlags(args.filter((arg, i) => !args.slice(0, i).includes("--")));
  if (!has(args, "--recursive") && !/[rR]/.test(flags)) return undefined;
  const end = args.indexOf("--");
  const targets = args.filter((arg, i) => (end >= 0 && i > end) || (!arg.startsWith("-") && (end < 0 || i < end)));
  const paths = targets.map((target) => places(target, dirs, values, context));
  if (targets.length > 0 && paths.every((found) => found?.every((path) => safePath(path, context)))) return undefined;
  // Una variable desconocida seguida de `/*` vacía el disco si no tiene valor.
  const critical = targets.some((target, i) => paths[i]?.some((path) => criticalPath(path, context)) ?? /^\$[^/]*\/+\**$/.test(target));
  return {
    kind: "archivos", label: "rm recursivo fuera del temporal",
    reason: "a recursive rm targets paths outside the temporary directory or generated folders",
    ...(critical ? { critical } : {}),
  };
}

/** `find … -delete` y `find … -exec rm`: borra lo que encuentre bajo sus rutas. */
function find(args: string[], dirs: string[] | undefined, values: Values, context: GuardContext): Danger | undefined {
  const exec = args.findIndex((arg) => /^-(exec|execdir|ok|okdir)$/.test(arg));
  if (!args.includes("-delete") && !(exec >= 0 && program(args.slice(exec + 1))?.name === "rm")) return undefined;
  const from = args.slice(0, args.findIndex((arg) => arg.startsWith("-")));
  return from.length > 0 && from.every((path) => places(path, dirs, values, context)?.every((one) => safePath(one, context) || context.scratch.map(trimmed).includes(one))) ? undefined
    : { kind: "archivos", label: "find borra lo que encuentra fuera del temporal", reason: "this find deletes files outside the temporary directory or generated folders" };
}

/** Lo destructivo que contiene el comando, o nada. */
export function dangerous(command: string, context: GuardContext): Danger | undefined {
  const all = segments(withoutHeredocs(command).replace(MKTEMP, "$TMPDIR/mktemp"));
  const values = assigned(all);
  let first: Danger | undefined;
  for (const { words, dirs } of located(all, values, context)) {
    const danger = dangerOf(words, command, dirs, values, context);
    // Lo crítico manda aunque antes haya otra cosa destructiva.
    if (danger?.critical) return danger;
    first ??= danger;
  }
  return first;
}

function dangerOf(words: string[], command: string, dirs: string[] | undefined, values: Values, context: GuardContext): Danger | undefined {
  const found = program(words);
  if (!found) return undefined;
  const { name, args } = found;
  if (name === "git") return git(args);
  if (name === "rm") return rm(args, dirs, values, context);
  if (name === "find") return find(args, dirs, values, context);
  if (SHELLS.has(name) || name === "eval") {
    // El comando va entero en un argumento.
    const inner = name === "eval" ? args.join(" ") : args[args.findIndex((arg) => /^-[a-z]*c$/.test(arg)) + 1 || args.length];
    return inner ? dangerous(inner, context) : undefined;
  }
  if (name === "dropdb" || (name === "redis-cli" && args.some((arg) => /^flush(all|db)$/i.test(arg)))) {
    return { kind: "datos", label: `${name} borra una base de datos`, reason: "this command deletes a database" };
  }
  // El SQL puede ir en argumentos o en un heredoc: aquí sí se lee el texto completo.
  if (DB_CLIENTS.has(name) && SQL_DESTRUCTION.test(command)) {
    return { kind: "datos", label: "SQL que borra tablas o filas", reason: "this SQL drops or truncates data, or deletes rows without WHERE" };
  }
  return undefined;
}
