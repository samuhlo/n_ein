// =============================================================================
// [DATA] LO QUE SALE DEL PROYECTO
// El documento de trabajo, los cambios de Git y en qué worktree trabaja el
// agente. Una sesión se abre en una carpeta, pero el encargo puede vivir en
// otro worktree del repositorio: se sigue por lo que el agente edita y por
// dónde ejecuta. Todo es texto ajeno: se limpia antes de pintarse.
// =============================================================================
import { readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { branchFromHead, parseTasks, parseWork } from "../../pi-package/claude-plugin/hooks/work-core.ts";
import { lineCount, str } from "../../pi-package/claude-plugin/hooks/receipt-core.ts";
import { resolveWorkDoc } from "../../pi-package/extensions/work-doc.ts";
import { addedRows, parsePatch, type DiffRow } from "./difftext.ts";
import type { Args } from "./engine.ts";
import type { Change, Survey } from "./rail.ts";
import { clean } from "./text.ts";

// Lo que se lee de un fichero nuevo para contar sus líneas, y las que se enseñan de él.
const UNTRACKED_BYTES = 1 << 20;
const NEW_FILE_LINES = 2_000;
const FILES = 20_000;

/** Git sobre una carpeta, con los nombres tal como son; un fallo es una salida vacía: sin repositorio no hay nada que enseñar. */
export async function git(root: string, ...args: string[]): Promise<string> {
  const child = Bun.spawn(["git", "-C", root, "-c", "core.quotePath=false", ...args], { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
  const out = await new Response(child.stdout).text();
  await child.exited;
  return out.replace(/\n+$/, "");
}

const lines = (text: string): string[] => (text ? text.split("\n") : []);
const real = (path: string): Promise<string> => realpath(path).catch(() => path);
const inside = (root: string, path: string): boolean => path === root || path.startsWith(root + sep);

// -----------------------------------------------------------------------------
// DÓNDE TRABAJA EL AGENTE
// -----------------------------------------------------------------------------

const CHANGES_DIR = /(?:^|[\s;&|(])(?:cd|git\s+-C)\s+("[^"]+"|'[^']+'|[^\s;&|)]+)/g;

/** Las rutas que dicen dónde se trabaja: lo que se edita y a dónde entra un comando. Leer fuera no cuenta. */
export function placesOf(tool: string, args: Args, project: string): string[] {
  const absolute = (path: string): string => {
    const plain = path.replace(/^["']|["']$/g, "").replace(/^~(?=\/|$)/, homedir());
    return plain.includes("$") ? "" : isAbsolute(plain) ? plain : resolve(project, plain);
  };
  const paths = tool === "edit" || tool === "write"
    ? [str(args.path) || str(args.file_path)]
    : [...str(args.command).matchAll(CHANGES_DIR)].map((match) => match[1] ?? "");
  return paths.filter(Boolean).map(absolute).filter(Boolean);
}

// La ruta puede no existir todavía: vale su primera carpeta que exista.
async function existing(path: string): Promise<string> {
  let at = path;
  while (at !== dirname(at) && !(await stat(at).catch(() => undefined))) at = dirname(at);
  return real(at);
}

/** El worktree del repositorio donde se trabaja: el de la última ruta visitada que caiga en uno, o el de antes. */
async function workplace(current: string, visited: string[]): Promise<{ root: string; worktree: string }> {
  const listed = lines(await git(current, "worktree", "list", "--porcelain")).filter((line) => line.startsWith("worktree "));
  const roots = await Promise.all(listed.map((line) => real(line.slice("worktree ".length))));
  const holding = (path: string): string | undefined => roots.filter((root) => inside(root, path)).sort((a, b) => b.length - a.length)[0];
  let root: string | undefined;
  for (const path of [current, ...visited]) root = holding(await existing(path)) ?? root;
  // El principal no se nombra: es donde se está si no se dice otra cosa.
  const linked = root !== undefined && root !== roots[0];
  return { root: root ?? current, worktree: linked ? clean(root!.split(sep).at(-1) ?? "") : "" };
}

// -----------------------------------------------------------------------------
// MEDIR
// -----------------------------------------------------------------------------

async function branchOf(root: string): Promise<string> {
  const gitdir = await git(root, "rev-parse", "--absolute-git-dir");
  return gitdir ? branchFromHead(await readFile(join(gitdir, "HEAD"), "utf8").catch(() => "")) ?? "" : "";
}

/** Lo que el árbol lleva sin confirmar: lo modificado frente a HEAD y lo nuevo. */
async function changesOf(root: string): Promise<Change[]> {
  const [tracked, untracked] = await Promise.all([
    git(root, "diff", "--numstat", "HEAD"), git(root, "ls-files", "-o", "--exclude-standard"),
  ]);
  const modified = lines(tracked).flatMap((line) => {
    const [added, removed, ...path] = line.split("\t");
    // Un binario cuenta como cambiado, sin líneas.
    return path.length > 0 ? [{ path: path.join("\t"), added: Number(added) || 0, removed: Number(removed) || 0 }] : [];
  });
  const fresh = await Promise.all(lines(untracked).map(async (path) => {
    const file = join(root, path);
    const small = await stat(file).then((info) => info.size <= UNTRACKED_BYTES, () => false);
    const content = small ? await readFile(file, "utf8").catch(() => "") : "";
    return { path, added: lineCount(content), removed: 0 };
  }));
  return [...modified, ...fresh].map((change) => ({ ...change, path: clean(change.path) }));
}

async function jobOf(root: string): Promise<Pick<Survey, "doc" | "objective" | "tasks">> {
  const none = { doc: false, objective: "", tasks: [] };
  const path = resolveWorkDoc(root);
  if (!path) return none;
  const content = await readFile(path, "utf8").then(clean, () => undefined);
  if (content === undefined) return none;
  return { doc: true, objective: (parseWork(content).objective.split("\n")[0] ?? "").trim(), tasks: parseTasks(content) };
}

export async function survey(current: string, visited: string[]): Promise<Omit<Survey, "stats">> {
  const { root, worktree } = await workplace(current, visited);
  const [job, changes, branch] = await Promise.all([jobOf(root), changesOf(root), branchOf(root)]);
  return { ...job, changes, branch: clean(branch), root, worktree };
}

/** Las filas del diff de un fichero o, si es nuevo, su contenido. */
export async function diffOf(root: string, path: string): Promise<DiffRow[]> {
  let rows = parsePatch(await git(root, "diff", "HEAD", "--no-color", "--unified=3", "--", path));
  if (rows.length === 0) {
    const content = await readFile(join(root, path), "utf8").catch(() => undefined);
    rows = content === undefined ? [] : addedRows(content).slice(0, NEW_FILE_LINES);
  }
  return rows.map((row) => ({ ...row, text: clean(row.text) }));
}

/** Lo que Git conoce del proyecto: lo seguido y lo nuevo que no se ignora. */
export async function filesOf(root: string): Promise<string[]> {
  return lines(clean(await git(root, "ls-files", "-co", "--exclude-standard"))).slice(0, FILES);
}
