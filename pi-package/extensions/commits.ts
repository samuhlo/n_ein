// =============================================================================
// [FLOW] AL HACER COMMIT
// Un commit con marcas de conflicto se rechaza antes de hacerse. Y cuando la rama
// pasa del tamaño que se revisa bien de una vez, se dice, una vez, al usuario y al
// agente. No parte ni bloquea nada; `/limite` lo cambia o lo apaga.
// =============================================================================

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { channelDir } from "../models.ts";
import { branchSize, commitsIn, headOf, leftovers, type Commit } from "./commits-core.ts";

/** Elegido por el usuario. */
const LIMIT = 777;
const NAMED = 10;

const places = (found: string[]): string => [...found.slice(0, NAMED), ...(found.length > NAMED ? [`and ${found.length - NAMED} more`] : [])].join(", ");

const settings = (): string => join(channelDir(resolve(dirname(fileURLToPath(import.meta.url)), "../..")), "commits.json");

/** Las líneas a partir de las que se avisa; 0 si está apagado. */
function limit(): number {
  try {
    const { limit: saved } = JSON.parse(readFileSync(settings(), "utf8")) as { limit?: unknown };
    return typeof saved === "number" && Number.isSafeInteger(saved) && saved >= 0 ? saved : LIMIT;
  } catch { return LIMIT; }
}

export default function (pi: ExtensionAPI): void {
  pi.registerCommand("limite", {
    description: "Desde cuántas líneas avisa de que la rama es grande: /limite 500, o /limite no",
    handler: async (args, ctx) => {
      const asked = args.trim().toLowerCase(), wanted = /^(no|off|0)$/.test(asked) ? 0 : /^\d{1,6}$/.test(asked) ? Number(asked) : null;
      if (asked && wanted === null) return ctx.ui.notify("escribe un número de líneas, o «no» para apagarlo: /limite 500", "warning");
      if (wanted !== null) {
        mkdirSync(dirname(settings()), { recursive: true, mode: 0o700 });
        writeFileSync(settings(), `${JSON.stringify({ limit: wanted })}\n`, { mode: 0o600 });
      }
      const now = limit();
      ctx.ui.notify(now ? `aviso cuando la rama pasa de ${now} líneas · /limite no lo apaga` : "aviso de rama grande apagado · /limite 777 lo enciende", "info");
    },
  });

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
      const found = edited ? leftovers(dir, false, now) : [], size = branchSize(dir), top = limit(), said: string[] = [];
      if (found.length > 0) said.push(`This commit has conflict markers in ${places(found)}: resolve them and amend it.`);
      if (top && size && size.lines > top && (branchSize(dir, head)?.lines ?? 0) <= top) {
        said.push(`The branch has just passed ${top} changed lines (${size.lines} in ${size.files} files since ${size.base}, without docs or lockfiles), hard to review in one go. Tell the user in plain words, and propose closing here or taking what is left to another branch. They decide; it is only a notice.`);
        if (ctx.hasUI) ctx.ui.notify(`esta rama ya es grande: ${size.lines} líneas · /limite cambia cuándo avisa`, "info");
      }
      return said.map((text) => `[n_ein] ${text}`);
    });
    return notes.length > 0 ? { content: [...event.content, { type: "text", text: notes.join("\n") }] } : undefined;
  });
}
