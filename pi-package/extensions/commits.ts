// =============================================================================
// [FLOW] AL HACER COMMIT
// Un commit con marcas de conflicto se rechaza antes de hacerse. Después de cada
// uno, el agente sabe cuánto lleva la rama; al pasar del tamaño que se revisa
// bien de una vez, también lo ve el usuario. No parte ni bloquea por tamaño.
// =============================================================================

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { branchSize, commitsIn, headOf, leftovers, type Commit } from "./commits-core.ts";

/** De las 24 fusiones entre el 3 y el 30 de diciembre, 12 lo pasaban. */
const REVIEWABLE = 400;
const NAMED = 10;

const places = (found: string[]): string => [...found.slice(0, NAMED), ...(found.length > NAMED ? [`and ${found.length - NAMED} more`] : [])].join(", ");
const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

export default function (pi: ExtensionAPI): void {
  /** Los commits que hará cada orden en curso y dónde estaba cada repositorio. */
  const pending = new Map<string, (Commit & { head: string })[]>();

  pi.on("tool_call", (event, ctx) => {
    if (event.toolName !== "bash") return undefined;
    const commits = commitsIn(String((event.input as { command?: unknown }).command ?? ""), ctx.cwd);
    if (commits.length === 0) return undefined;
    // Lo que va antes en la misma orden puede quitarlas: esas se miran con el commit ya hecho.
    const found = [...new Set(commits.filter(({ edited }) => !edited).flatMap(({ dir, wide }) => leftovers(dir, wide)))];
    if (found.length > 0) return { block: true, reason: `Not committed: conflict markers left in ${places(found)}. Resolve them and commit again. If that file is not part of this commit, stage only yours in a separate command first. If the markers belong there (a fixture), declare it in .gitattributes with conflict-marker-size.` };
    pending.set(event.toolCallId, [...new Map(commits.map((commit) => [commit.dir, commit])).values()].map((commit) => ({ ...commit, head: headOf(commit.dir) })));
    return undefined;
  });

  pi.on("tool_result", (event, ctx) => {
    const commits = pending.get(event.toolCallId);
    if (!commits) return undefined;
    pending.delete(event.toolCallId);
    const notes = commits.flatMap(({ dir, head, edited }) => {
      const now = headOf(dir);
      if (!now || now === head) return [];
      const found = edited ? leftovers(dir, false, now) : [], size = branchSize(dir), said: string[] = [];
      if (found.length > 0) said.push(`This commit has conflict markers in ${places(found)}: resolve them and amend it.`);
      if (size) {
        const crossed = size.lines > REVIEWABLE && (branchSize(dir, head)?.lines ?? 0) <= REVIEWABLE;
        said.push(`The branch changes ${count(size.lines, "line")} in ${count(size.files, "file")} since ${size.base}, without docs or lockfiles.`
          + (crossed ? ` It has just passed ${REVIEWABLE}, hard to review in one go: tell the user, and propose closing here or taking what is left to another branch.` : ""));
        if (crossed && ctx.hasUI) ctx.ui.notify(`la rama pasa de ${REVIEWABLE} líneas · ${size.lines} en ${size.files} ficheros`, "warning");
      }
      return said.map((text) => `[n_ein] ${text}`);
    });
    return notes.length > 0 ? { content: [...event.content, { type: "text", text: notes.join("\n") }] } : undefined;
  });
}
