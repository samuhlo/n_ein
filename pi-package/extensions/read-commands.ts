// =============================================================================
// [AUTH] COMANDOS QUE SOLO LEEN
// Lo que se puede leer de principio a fin y no escribe ni ejecuta nada. Ante
// la duda, no solo lee.
// =============================================================================
import { segments } from "./shell-words.ts";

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
export function plain(command: string): string[][] | undefined {
  // Fuera de comillas simples, una sustitución ejecuta otro comando.
  const bare = command.replace(/'[^']*'/g, "''");
  if (/`|\$\(|[<>]\(|<<|\$\{[^}]*@/.test(bare)) return undefined;
  const quiet = command.replace(QUIET, " ");
  if (/>/.test(quiet.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, "''"))) return undefined;
  return segments(quiet).map(({ words }) => words);
}

export function reads(words: string[]): boolean {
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
