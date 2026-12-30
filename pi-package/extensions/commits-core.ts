// =============================================================================
// [CORE] LO QUE HAY QUE SABER DE UN COMMIT
// Qué órdenes lo hacen y dónde, si lleva marcas de conflicto y cuánto cambia la
// rama desde donde salió. Solo lee: ninguna función toca el repositorio.
// =============================================================================

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { has, program, segments } from "./shell-words.ts";

/** `wide`: mete también lo que no está en el índice. `edited`: la misma orden ejecuta antes algo que puede cambiar ficheros. */
export type Commit = { dir: string; wide: boolean; edited: boolean };

const TIMEOUT_MS = 5_000, OUTPUT_BYTES = 64 << 20;
const TAKES_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace"]);
/** Terminan lo que un conflicto dejó a medias. */
const RESUMES = new Set(["merge", "rebase", "cherry-pick", "revert"]);
/** De Git, lo que no cambia los ficheros que se van a guardar. */
const HARMLESS = new Set(["add", "stage", "status", "diff", "log", "show", "rev-parse", "branch", "commit"]);

/** Los commits que hace una orden de shell, sin interpretarla: ni variables ni scripts. */
export function commitsIn(command: string, cwd: string): Commit[] {
  const found: Commit[] = [];
  let at = cwd, added = false, edited = false;
  for (const { words } of segments(command)) {
    const run = program(words);
    if (!run) continue;
    const { name, args } = run;
    if (name === "cd") { at = resolve(at, (args[0] ?? "~").replace(/^~(?=\/|$)/, homedir())); continue; }
    if (name !== "git") { edited ||= !["echo", "true", "set", "pwd"].includes(name) || words.some((word) => word.includes(">")); continue; }
    let index = 0, dir = at;
    while (args[index]?.startsWith("-")) {
      if (args[index] === "-C") dir = resolve(dir, args[index + 1] ?? "");
      index += TAKES_VALUE.has(args[index]!) ? 2 : 1;
    }
    const sub = args[index] ?? "", rest = args.slice(index + 1);
    if (sub === "add" || sub === "stage") added = true;
    const commits = sub === "commit" ? !has(rest, "--dry-run") : RESUMES.has(sub) && has(rest, "--continue");
    // En `-qam` la `a` es una opción; en `-ma`, el mensaje.
    if (commits) found.push({ dir, edited, wide: added || (sub === "commit" && (has(rest, "--all", "--include", "--only", "--") || rest.some((arg) => /^-[^-mFCct]*[aio]/.test(arg)))) });
    else edited ||= !HARMLESS.has(sub);
  }
  return found;
}

function git(cwd: string, ...args: string[]): string | null {
  try {
    return execFileSync("git", ["-c", "core.quotepath=false", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: TIMEOUT_MS, maxBuffer: OUTPUT_BYTES });
  } catch (error) {
    // `diff --check` sale con 2 cuando encuentra algo.
    return error instanceof Error && "status" in error && error.status === 2 && "stdout" in error ? String(error.stdout) : null;
  }
}

const list = (text: string | null): string[] => (text ?? "").split("\0").filter(Boolean);
/** La primera línea de un conflicto entero: una marca suelta puede ser un título subrayado o una cita. */
function conflictAt(text: string): number {
  const rows = text.split("\n"), start = rows.findIndex((row) => /^<{7}( |\r?$)/.test(row));
  const middle = rows.findIndex((row, index) => index > start && /^={7}\r?$/.test(row));
  return start >= 0 && middle > start && rows.some((row, index) => index > middle && /^>{7}( |\r?$)/.test(row)) ? start + 1 : 0;
}

/**
 * Dónde quedan marcas de conflicto, como `ruta:línea`: en el índice, en todo el árbol (`wide`) o en un commit ya hecho.
 * Solo las que añade ese cambio, y nunca las de un fichero que las declara suyas con `conflict-marker-size`.
 */
export function leftovers(dir: string, wide: boolean, commit?: string): string[] {
  const root = git(dir, "rev-parse", "--show-toplevel")?.trim();
  if (!root) return [];
  const range = commit ? [`${commit}^`, commit] : wide ? ["HEAD"] : ["--cached"];
  const flagged = new Map<string, number[]>();
  for (const line of (git(root, "diff", "--check", "--no-ext-diff", ...range) ?? "").split("\n")) {
    const [, path, row] = /^(.+):(\d+): leftover conflict marker/.exec(line) ?? [];
    if (path) flagged.set(path, [...(flagged.get(path) ?? []), Number(row)]);
  }
  const read = (path: string): string => (wide && !commit ? file(join(root, path)) : git(root, "show", `${commit ?? ""}:${path}`)) ?? "";
  const seen = [...flagged].flatMap(([path, rows]) => { const at = conflictAt(read(path)); return rows.includes(at) ? [`${path}:${at}`] : []; });
  if (!wide || commit) return seen;
  // Lo que Git todavía no sigue no sale en el diff.
  const fresh = list(git(root, "ls-files", "-z", "-o", "--exclude-standard")).flatMap((path) => { const at = conflictAt(file(join(root, path)) ?? ""); return at ? [{ path, at }] : []; });
  const sized = fresh.filter(({ path }) => !/: \d+\n?$/.test(git(root, "check-attr", "conflict-marker-size", "--", path) ?? ""));
  return [...seen, ...sized.map(({ path, at }) => `${path}:${at}`)];
}

const file = (path: string): string | null => { try { return readFileSync(path, "utf8"); } catch { return null; } };

const LOCKFILE = /(^|\/)(bun\.lockb?|package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|[^/]+\.lock|go\.sum)$/;
const DOCUMENT = /(^|\/)docs\/|\.(md|mdx|txt|rst)$/i;

export type Size = { base: string; lines: number; files: number };

/** Lo que cambia la rama hasta `head` desde que salió de la principal, sin documentación ni lockfiles; null si no hay nada propio. */
export function branchSize(dir: string, head = "HEAD"): Size | null {
  const tip = git(dir, "rev-parse", "--verify", "--quiet", head)?.trim(), current = git(dir, "symbolic-ref", "--quiet", "--short", "HEAD")?.trim();
  if (!tip || current === "main" || current === "master") return null;
  const refs = (git(dir, "for-each-ref", "--format=%(refname)", ...["heads", "remotes/origin"].flatMap((at) => [`refs/${at}/main`, `refs/${at}/master`])) ?? "").split("\n").filter(Boolean);
  const shared = [...new Set(refs.map((ref) => git(dir, "merge-base", tip, ref)?.trim() ?? ""))].filter(Boolean);
  // BLINDAJE -> La copia local de main puede ir por detrás: vale la más cercana.
  const base = shared.length > 1 ? git(dir, "rev-list", "--topo-order", "--max-count=1", ...shared)?.trim() : shared[0];
  if (!base || base === tip) return null;
  let lines = 0, files = 0;
  for (const row of list(git(dir, "diff", "--numstat", "-z", "--no-renames", base, tip))) {
    const [added, removed, ...path] = row.split("\t"), name = path.join("\t");
    if (LOCKFILE.test(name) || DOCUMENT.test(name)) continue;
    files++;
    lines += (Number(added) || 0) + (Number(removed) || 0);
  }
  return { base: refs.some((ref) => ref.endsWith("/main")) ? "main" : "master", lines, files };
}

/** El commit en el que está `dir`, o vacío. */
export const headOf = (dir: string): string => git(dir, "rev-parse", "--verify", "--quiet", "HEAD")?.trim() ?? "";
