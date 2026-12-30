// =============================================================================
// [AUTH] REGLAS DE LA GUARDIA
// Qué llamadas salen de la copia de revisión. Sin dependencias de Pi: las usan
// la extensión del agente y el motor al repetir sondas.
// =============================================================================

import { inside, privatePaths } from "./private.ts";
import { existsSync, lstatSync, readlinkSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Git que publica, trae o cambia la configuración o el árbol de worktrees. */
const OUTWARD_GIT = /\bgit\b[^|;&\n]*\b(push|pull|fetch|remote|clone|worktree|config|submodule)\b/;
/** `gh` publicaría en GitHub en nombre del usuario. */
const GITHUB_CLI = /(^|[\s;&|(])gh\s/;

const MAX_LINKS = 40;

function present(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Ruta real de un destino que quizá no existe todavía. Sigue los enlaces como el sistema, uno a uno y también los
 * rotos: `write` sobre uno crea el archivo donde apunta, y un `..` tras otro enlace sale del sitio al que este llevó.
 */
function canonical(path: string): string {
  let at = "/", links = 0;
  const pending = path.split("/").filter(Boolean);
  for (let name = pending.shift(); name !== undefined; name = pending.shift()) {
    if (name === ".") continue;
    if (name === "..") { at = dirname(at); continue; }
    const next = join(at, name);
    let target: string;
    try { target = readlinkSync(next); } catch { at = next; continue; }
    if (++links > MAX_LINKS) throw new Error(`demasiados enlaces simbólicos: ${path}`);
    if (isAbsolute(target)) at = "/";
    pending.unshift(...target.split("/").filter(Boolean));
  }
  let ancestor = at;
  while (!present(ancestor) && dirname(ancestor) !== ancestor) ancestor = dirname(ancestor);
  // La nativa devuelve el nombre guardado: en macOS `.ENV` abre `.env`.
  return join(realpathSync.native(ancestor), relative(ancestor, at));
}

/**
 * Los sitios que Pi puede acabar abriendo con esa ruta: entiende `~` y `file://` y, si no existe tal cual, prueba
 * otras grafías del mismo nombre. Falla si la ruta no se puede interpretar.
 */
function places(given: string, cwd: string): string[] {
  const path = /^file:\/\//.test(given) ? fileURLToPath(given) : given.replace(/^~(?=\/|$)/, homedir());
  const forms = [path, path.replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, " ")].flatMap((text) => [text, text.replace(/ (AM|PM)\./gi, "\u202F$1.")])
    .flatMap((text) => [text, text.replace(/'/g, "\u2019")]).flatMap((text) => [text, text.normalize("NFD")]);
  return [...new Set(forms.map((form) => canonical(resolve(cwd, form))))];
}

export type Verdict = { block: true; reason: string } | undefined;

/** Decide si una llamada a herramienta sale de la copia. Separada de Pi para poder probarla. */
export function reviewGuard(copy: string, origin: string): (tool: string, input: unknown, cwd: string) => Verdict {
  const root = realpathSync.native(copy);
  // La copia vive en `<repo>-worktrees/`: nombrar la copia no es nombrar el original.
  const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const originPath = new RegExp(`(${[...new Set([origin, realpathSync(origin)])].map(escape).join("|")})(?![\\w.-])`);
  // GUARD -> Las herramientas de leer corren fuera del aislamiento: en Linux verían ahí el entorno de los demás programas.
  const rules = [...privatePaths(copy, origin), ...(existsSync("/proc/self") ? [{ path: "/proc", open: false }] : [])];
  const hidden = (target: string): boolean => rules.findLast(({ path }) => inside(path, target))?.open === false;
  return (tool, input, cwd) => {
    const fields: Record<string, unknown> = typeof input === "object" && input !== null ? { ...input } : {};
    const files = ["read", "grep", "find", "ls"].includes(tool), writes = tool === "write" || tool === "edit";
    let targets: string[] = [];
    // FAIL CLOSED -> Lo que aquí no se entiende, Pi podría entenderlo.
    if (files || writes) try { targets = places(String(fields.path ?? ""), cwd); } catch { return { block: true, reason: "That path cannot be resolved; use a plain path inside the review copy." }; }
    if (writes) {
      if (targets.some((target) => !inside(root, target))) return { block: true, reason: "Review probes are written only inside the review copy." };
      return undefined;
    }
    if (files) {
      if (targets.some(hidden))
        return { block: true, reason: "That path holds the author's credentials; a review never needs it." };
      // GUARD -> Buscar en una carpeta lee lo que hay dentro: Pi lo hace fuera del aislamiento, archivos ocultos incluidos.
      if ((tool === "grep" || tool === "find") && targets.some((target) => rules.some(({ path, open }) => !open && inside(target, path))))
        return { block: true, reason: "That folder holds the author's credentials; search inside the review copy." };
      return undefined;
    }
    if (tool !== "bash") return undefined;
    const command = String(fields.command ?? "");
    if (originPath.test(command))
      return { block: true, reason: "The author's repository is off limits; work only in the review copy." };
    if (OUTWARD_GIT.test(command) || GITHUB_CLI.test(command))
      return { block: true, reason: "The review copy has no remotes and nothing is published from a review." };
    return undefined;
  };
}
