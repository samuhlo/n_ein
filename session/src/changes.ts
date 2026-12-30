// =============================================================================
// [UI] VISTA DE CAMBIOS
// El diff de un fichero en el sitio de la conversación, que sigue debajo. Desde
// una línea se abre $EDITOR o se lleva al borrador para comentársela a ein. Se
// vuelve a cargar cuando una herramienta toca el árbol.
// =============================================================================
import { WHEEL_LINES } from "./conversation.ts";
import { diffRow } from "./difftext.ts";
import { C } from "./paint.ts";
import { plainFoot, viewport } from "./screen.ts";
import type { Session, View } from "./session.ts";
import { changesShown } from "./steps.ts";
import { truncate } from "./text.ts";

// La cabecera de la pantalla, el pie de la vista y la del fichero.
const AROUND = 2 + 7 + 3;

// La primera fila que no es cabecera de bloque, desde `from` y en ese sentido.
function lineFrom(s: Session, from: number, step: number): number | undefined {
  for (let index = from; index >= 0 && index < s.diffRows.length; index += step) if (s.diffRows[index]!.kind !== "hunk") return index;
  return undefined;
}

const moveLine = (s: Session, step: number): void => { s.line = lineFrom(s, s.line + step, step) ?? s.line; };

export function loadDiff(s: Session): void {
  const file = changesShown(s)[s.picked], root = s.rail.root || s.options.project;
  if (!file) return;
  const { path, commit } = file;
  s.run(async () => {
    const rows = await s.options.diff(root, file);
    // CORTE -> Mientras se cargaba pudo elegirse otro fichero, o guardarse este en un commit.
    const now = changesShown(s)[s.picked];
    if (!s.changes || now?.path !== path || now.commit !== commit) return;
    const fresh = s.diffPath !== path || s.diffCommit !== commit;
    s.diffCommit = commit;
    s.diffPath = path;
    s.diffRows = rows;
    if (fresh || s.line >= rows.length) s.line = lineFrom(s, 0, 1) ?? 0;
  });
}

function pick(s: Session, index: number): void {
  s.picked = index;
  s.diffRows = [];
  s.line = 0;
  loadDiff(s);
}

export function openChanges(s: Session, index = s.picked): void {
  s.changes = true;
  s.focus = false;
  pick(s, Math.min(index, changesShown(s).length - 1));
}

function comment(s: Session): void {
  const row = s.diffRows[s.line];
  if (!row || row.kind === "hunk") return;
  const text = row.text.trim();
  s.editor.quote(`${s.diffPath}:${row.line}${text && ` \`${text}\``}`);
  s.changes = false;
}

export const changesLayer: View = {
  title: (s) => s.w.changesTitle,
  paste() {},
  wheel(s, step) { for (let count = 0; count < WHEEL_LINES; count++) moveLine(s, step); },
  key(s, { name }) {
    // Las teclas de la sesión valen también aquí; las de desplazar son del diff.
    if (s.sessionKey(name)) return;
    const half = Math.max(1, Math.floor(Math.max(1, viewport(s) - AROUND) / 2));
    const move = (step: number, times = 1): void => { while (times-- > 0) moveLine(s, step); };
    switch (name) {
      case "esc": s.changes = false; break;
      case "j": if (s.picked + 1 < changesShown(s).length) pick(s, s.picked + 1); break;
      case "k": if (s.picked > 0) pick(s, s.picked - 1); break;
      case "down": move(1); break;
      case "up": move(-1); break;
      case "pgdown": move(1, half); break;
      case "pgup": move(-1, half); break;
      case "c": comment(s); break;
      case "enter":
        if (s.diffPath) s.run(async () => {
          await s.options.edit(`${s.rail.root || s.options.project}/${s.diffPath}`, Math.max(1, s.diffRows[s.line]?.line ?? 1));
          s.measure();
        });
        break;
    }
  },
  body(s, width, rows) {
    const p = s.p, list = changesShown(s), file = list[s.picked];
    if (!file) return { lines: [p.fg(C.faint, s.w.railNoChanges)], marked: -1 };
    const added = file.added > 0 ? p.fg(C.added, `   +${file.added}`) : "";
    const removed = file.removed > 0 ? p.fg(C.removed, `${added ? " " : "   "}−${file.removed}`) : "";
    const position = p.fg(C.faint, `   ${s.w.position(s.picked + 1, list.length)}`);
    // De qué paso es: el diff de un commit es lo que cambió en él, no lo que hay ahora.
    const step = s.rail.commits.find(({ id }) => id === file.commit), from = step ? `${s.w.ago(s.now - step.when)} · ${step.title}` : s.w.unsavedYet;
    const lines = [p.bold(p.fg(C.concrete, truncate(file.path, Math.max(8, width - 24)))) + added + removed + position, p.fg(C.faint, truncate(from, width)), ""];
    const room = Math.max(1, rows - lines.length);
    // La cabecera de bloque que precede a la línea se ve con ella.
    const top = Math.max(0, Math.min(s.line < 1 ? s.line - 1 : s.line >= room ? s.line - room + 1 : 0, s.diffRows.length - room));
    let marked = -1;
    for (const [offset, row] of s.diffRows.slice(top, top + room).entries()) {
      if (top + offset === s.line && row.kind !== "hunk") marked = lines.length;
      lines.push(diffRow(p, row, width));
    }
    return { lines, marked };
  },
  foot: (s, width, across) =>
    plainFoot(s, width, across, [`  ${s.p.fg(C.faint, truncate(s.w.changesHint, Math.max(1, width - 2)))}`, ""], s.w.keysChanges),
};
