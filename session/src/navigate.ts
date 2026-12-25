// =============================================================================
// [UI] AYUDA Y LISTAS
// Dos vistas sobre la conversación. La ayuda enseña todas las teclas, para que
// el pie no tenga que llevarlas. La lista filtrable es la paleta de acciones y,
// con otros datos, el selector de sesiones: se escribe para estrecharla.
// =============================================================================
import { room, total, WHEEL_LINES } from "./conversation.ts";
import { ownCommands, piCommands, runOwn, type OwnCommand } from "./editor.ts";
import { C, heading } from "./paint.ts";
import { field, plainFoot } from "./screen.ts";
import type { Session, View } from "./session.ts";
import { dropLast, oneLine, pad, space, truncate, width as cells } from "./text.ts";

const HELP_KEYS = 30;

/** Recorta las líneas a `rows` conservando la marcada a la vista. */
export function windowed(lines: string[], marked: number, rows: number): { lines: string[]; marked: number } {
  if (lines.length <= rows || rows <= 0) return { lines, marked };
  const top = Math.max(0, Math.min(marked - rows + 1, lines.length - rows));
  return { lines: lines.slice(top, top + rows), marked: marked - top };
}

// -----------------------------------------------------------------------------
// AYUDA
// -----------------------------------------------------------------------------

function helpLines(s: Session, width: number): string[] {
  const p = s.p;
  const keys = Math.min(HELP_KEYS, Math.max(8, Math.floor(width / 2)));
  return [heading(p, 1, s.w.helpHeading), ...s.w.help.flatMap((group) => ["", p.fg(C.faint, group.title), ...group.rows.map(([key, does]) => {
    const shown = truncate(key, keys - 2);
    return p.fg(C.concrete, shown) + space(keys - cells(shown)) + p.fg(C.muted, truncate(does, Math.max(1, width - keys)));
  })])];
}

function scrollHelp(s: Session, by: number): void {
  const most = Math.max(0, helpLines(s, total(s)).length - room(s));
  s.helpTop = Math.max(0, Math.min(s.helpTop + by, most));
}

export const helpLayer: View = {
  title: (s) => s.w.helpTitle,
  paste() {},
  wheel: (s, step) => scrollHelp(s, step * WHEEL_LINES),
  key(s, { name }) {
    const half = Math.max(1, Math.floor(room(s) / 2));
    switch (name) {
      case "esc": case "?": case "q": case "f1": s.help = false; s.helpTop = 0; break;
      case "down": case "j": scrollHelp(s, 1); break;
      case "up": case "k": scrollHelp(s, -1); break;
      case "pgdown": case "space": scrollHelp(s, half); break;
      case "pgup": scrollHelp(s, -half); break;
    }
  },
  body(s, width, rows) {
    const lines = helpLines(s, width);
    const top = Math.max(0, Math.min(s.helpTop, lines.length - rows));
    return { lines: lines.slice(top, top + Math.max(0, rows)), marked: -1 };
  },
  foot: (s, width, across) =>
    plainFoot(s, width, across, [`  ${s.p.fg(C.faint, truncate(s.w.helpHint, Math.max(1, width - 2)))}`, ""], s.w.keysHelp),
};

// -----------------------------------------------------------------------------
// LISTA FILTRABLE
// -----------------------------------------------------------------------------

type Pick = { label: string; note: string; choose(s: Session): void };
export type Picker = { title: string; heading: string; empty: string; items: Pick[]; query: string; cursor: number };

/** Las filas que contienen todas las palabras escritas. */
function matching(picker: Picker): Pick[] {
  const words = picker.query.toLowerCase().split(/\s+/).filter(Boolean);
  return picker.items.filter((item) => words.every((word) => `${item.label} ${item.note}`.toLowerCase().includes(word)));
}

function move(picker: Picker, step: number): void {
  picker.cursor = Math.max(0, Math.min(picker.cursor + step, matching(picker).length - 1));
}

function search(picker: Picker, query: string): void {
  picker.query = query;
  move(picker, 0);
}

/** Los comandos propios, lo que hacen las teclas de la sesión y los comandos de Pi. */
export function openPalette(s: Session): void {
  const own = ownCommands(s).map(({ label, note, own: name }) => ({ label, note, choose: (to: Session) => runOwn(to, name satisfies OwnCommand) }));
  const keys = s.w.paletteKeys.map(([label, note]) => ({
    label, note, choose: (to: Session) => { if (label === "?") to.openHelp(); else to.sessionKey(label); },
  }));
  // Un comando de Pi puede pedir argumentos: queda preparado en la entrada y lo envía quien lo completa.
  const pi = piCommands(s).map(({ label, note }) => ({ label, note, choose: (to: Session) => to.editor.replace(`${label} `) }));
  s.picker = { title: s.w.paletteTitle, heading: s.w.paletteHeading, empty: s.w.noMatches, items: [...own, ...keys, ...pi], query: "", cursor: 0 };
}

const two = (value: number): string => String(value).padStart(2, "0");
const dateLabel = (date: Date): string => `${two(date.getDate())}/${two(date.getMonth() + 1)} ${two(date.getHours())}:${two(date.getMinutes())}`;

export function openSessions(s: Session): void {
  s.run(async () => {
    // El carril puede ir por detrás tras cambiar de conversación; solo vale si Pi ya no contesta.
    const [list, stats] = await Promise.all([s.options.sessions(), s.engine.stats().catch(() => s.rail.stats)]);
    const items = list.map((saved): Pick => {
      const label = dateLabel(saved.when);
      // La abierta lo dice, y elegirla no hace nada.
      if (saved.id && saved.id === stats.session) return { label, note: `${saved.last} · ${s.w.sessionOpen}`.trim(), choose() {} };
      return { label, note: saved.last, choose: (to) => switchTo(to, saved.path) };
    });
    s.picker = { title: s.w.sessionsTitle, heading: s.w.sessionsHeading, empty: s.w.noSessions, items, query: "", cursor: 0 };
  });
}

function switchTo(s: Session, path: string): void {
  s.run(async () => {
    let switched = false;
    s.recovering = s.now;
    try { switched = await s.engine.switchSession(path); } finally { if (!switched) s.recovering = 0; }
    // La conversación pasa a ser la de la otra sesión: se pinta desde su historia.
    if (switched) s.reload();
    else s.say("warning", s.w.switchRefused);
  });
}

export const pickerLayer: View = {
  title: (s) => s.picker!.title,
  paste: (s, text) => search(s.picker!, s.picker!.query + oneLine(text)),
  wheel: (s, step) => move(s.picker!, step),
  key(s, { name, text }) {
    const picker = s.picker!;
    switch (name) {
      case "esc": s.picker = undefined; return;
      case "up": case "ctrl+p": return move(picker, -1);
      case "down": case "ctrl+n": return move(picker, 1);
      case "pgup": return move(picker, -8);
      case "pgdown": return move(picker, 8);
      case "backspace": return search(picker, dropLast(picker.query));
      case "enter": {
        const chosen = matching(picker)[picker.cursor];
        if (!chosen) return;
        s.picker = undefined;
        return chosen.choose(s);
      }
    }
    if (text) search(picker, picker.query + text);
  },
  body(s, width, rows) {
    const picker = s.picker!, p = s.p, items = matching(picker);
    const position = items.length > 0 ? p.fg(C.faint, `  ${s.w.position(picker.cursor + 1, items.length)}`) : "";
    const head = [truncate(heading(p, 1, picker.heading) + position, width), ""];
    // Una lista vacía dice por qué; una que el filtro dejó sin filas, que nada coincide.
    if (items.length === 0) return { lines: [...head, p.fg(C.faint, picker.items.length > 0 ? s.w.noMatches : picker.empty)], marked: -1 };
    const labels = Math.min(Math.max(...items.map((item) => cells(item.label))), Math.max(8, Math.floor(width / 2)));
    const list = items.map((item, index) =>
      p.fg(index === picker.cursor ? C.concrete : C.muted, pad(item.label, labels)) + p.fg(C.faint, `  ${truncate(oneLine(item.note), Math.max(0, width - labels - 2))}`));
    const { lines, marked } = windowed(list, picker.cursor, Math.max(1, rows - head.length));
    return { lines: [...head, ...lines], marked: marked + head.length };
  },
  foot: (s, width, across) => plainFoot(s, width, across, [field(s, s.picker!.query, s.w.filterHint, width), ""], s.w.keysPick),
};
