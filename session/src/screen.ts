// =============================================================================
// [LAYOUT] LA PANTALLA
// Del estado y el tamaño sale la pantalla entera, con tantas filas como la
// terminal: la cabecera, la conversación o la vista abierta, la línea de
// trabajo, la entrada y las teclas, siempre en el mismo sitio.
// =============================================================================
import { labelTone, MODE_STATUS, type ModeTone } from "../../pi-package/extensions/permission-words.ts";
import { askLayer } from "./ask.ts";
import { anchored, body, topOf, total } from "./conversation.ts";
import { shimmer, opening, toastLine, turning } from "./motion.ts";
import { C, flapIndicator, INTRO_SECONDS, LARGE_HEIGHT, LARGE_WIDTH, panelLarge, wordmark } from "./paint.ts";
import { branchName, RAIL_GAP, railOf, railShown, railWidth, statusLines } from "./rail.ts";
import { searchLayer } from "./search.ts";
import { highlighted } from "./select.ts";
import type { Foot, Session } from "./session.ts";
import { clean, oneLine, space, truncate, truncateLeft, width as cells, wrap } from "./text.ts";

// Por debajo de este tamaño no cabe ni la entrada con su regla: se dice y se espera.
const LEAST_WIDTH = 40, LEAST_HEIGHT = 10;
// Menos columnas que estas para las teclas las cortan a la segunda palabra.
const LEAST_KEYS = 12;
// La causa de una caída puede traer una traza entera.
const CAUSE_LINES = 6;

export const viewport = (s: Session): number => s.height || 24;
export const tooSmall = (s: Session): boolean => s.width > 0 && (s.width < LEAST_WIDTH || viewport(s) < LEAST_HEIGHT);
/** El ancho de lo que cruza la pantalla entera, también sobre el carril. */
const acrossOf = (s: Session, width: number): number => width + (railShown(s) ? RAIL_GAP + railWidth(s) : 0);
export const rule = (s: Session, width: number): string => s.p.fg(C.structure, "─".repeat(width));

/** Una fila con el foco: la banda cálida cruza el ancho que se le dé. */
export function band(s: Session, line: string, width: number): string {
  return s.p.color ? s.p.bg(C.focusBand, line + space(width - cells(line))) : line;
}

/** Deja las teclas que caben. Van de más a menos necesaria y ceden enteras: una a medias no dice nada. */
export function fitKeys(keys: string, width: number): string {
  const parts = keys.split(" · ");
  while (parts.length > 1 && cells(parts.join(" · ")) > width) parts.pop();
  return truncate(parts.join(" · "), Math.max(0, width));
}

/** La entrada de una línea de un panel: `▸`, lo escrito y el cursor, o su texto de ayuda. */
export function field(s: Session, value: string, placeholder: string, width: number): string {
  const p = s.p;
  const span = Math.max(1, width - 3);
  const prompt = `${p.fg(C.yellow, "▸")} `;
  if (!value && placeholder) return prompt + p.fg(C.faint, truncate(placeholder, span));
  // De un texto largo se ve el final, que es donde se escribe.
  const extra = cells(value) - span;
  return prompt + p.fg(C.concrete, extra > 0 ? `…${truncateLeft(value, extra + 1)}` : value) + cursor(s);
}

export const cursor = (s: Session): string => (s.p.color ? s.p.bg(C.concrete, " ") : "█");

// -----------------------------------------------------------------------------
// LÍNEA DE TRABAJO
// -----------------------------------------------------------------------------

function workLine(s: Session): string {
  const { p, w } = s;
  if (s.closing) return p.fg(C.muted, w.closing);
  // Sin esto, una conversación que aún no ha llegado parece una sesión colgada.
  if (s.recovering) {
    const waited = (s.now - s.recovering) / 1_000;
    return flapLine(s, w.recovering, waited, w.seconds(Math.floor(waited)));
  }
  if (!s.working && !s.compacting) return "";
  let elapsed = (s.now - s.since) / 1_000;
  let word = s.doing;
  let took = w.seconds(Math.floor(elapsed));
  // Lo que el modelo lleva escrito en el turno, desde la última medida.
  const written = s.rail.stats.output - s.turnOutput;
  if (written > 0) took += ` · ↓ ${w.tokens(written)}`;
  let rest = `${took} · ${w.stops}`;
  if (s.stopping) { word = w.stopping; rest = took; }
  else if (s.compacting) {
    word = w.compacting;
    if (!s.working) { elapsed = (s.now % 60_000) / 1_000; rest = ""; }
  }
  return flapLine(s, word, elapsed, rest);
}

/** La pala, lo que se hace y su detalle. */
function flapLine(s: Session, word: string, elapsed: number, rest: string): string {
  const p = s.p;
  // Sin movimiento la pala se queda en la marca: se reconoce el estado y no gira nada.
  const still = p.color ? p.bg(C.tileCard, p.fg(C.yellow, "_")) : "_";
  const flap = s.motion === "off" ? still : flapIndicator(p, elapsed);
  const edge = p.color ? p.bg(C.tileCard, " ") : " ";
  return `${edge}${flap}${edge}  ${shimmer(s, `${word}…`, elapsed)}${rest && `  ${p.fg(C.faint, rest)}`}`;
}

/** La fila sobre la entrada: qué hace ein y, a su lado o solo, el aviso pasajero que haya. */
export function workingLine(s: Session): string {
  return [workLine(s), toastLine(s)].filter(Boolean).join("   ");
}

// -----------------------------------------------------------------------------
// LO DE ABAJO
// -----------------------------------------------------------------------------

/** El pie de una vista: la línea de trabajo, la regla, una fila propia y sus teclas. */
export function plainFoot(s: Session, width: number, across: number, own: string[], keys: string): Foot {
  return { lines: [truncate(workingLine(s), width), "", rule(s, width), ...own, s.p.fg(C.faint, fitKeys(keys, across)), ""], offset: 3 };
}

// Las barras y el nombre de cada tono: lo que avanza solo se ve más que lo que se detiene.
const MODE_COLORS: Record<ModeTone, [string, string]> = { works: [C.yellow, C.concrete], waits: [C.faint, C.muted], open: [C.removed, C.removed] };

/** El modo de permisos con su tecla, siempre a la vista, y detrás las teclas del momento que quepan. */
function modeAndKeys(s: Session, keys: string, width: number): string {
  const { p, w } = s, label = s.status.get(MODE_STATUS) ?? "";
  if (!label || s.gone !== undefined) return p.fg(C.faint, fitKeys(keys, width));
  const [bar, name] = MODE_COLORS[labelTone(label)];
  const mode = truncate(label, width), hint = ` ${w.modeKey}`;
  const used = cells(mode) + cells(hint);
  const shown = p.fg(bar, mode.slice(0, 2)) + turning(s, s.modeAt, mode.slice(2), name);
  if (used > width) return shown;
  const room = width - used - 5, rest = room < LEAST_KEYS ? "" : fitKeys(keys, room);
  return shown + p.fg(C.faint, hint + (rest && `  ·  ${rest}`));
}

function footKeys(s: Session): string {
  const w = s.w;
  if (s.gone !== undefined) return s.options.reopen ? w.keysReopen : w.keysGone;
  if (s.focus) return `${w.keysFocus} · ${w.keysQuit}`;
  const parts = s.working ? [w.keysQueue, w.keysWorking] : [w.keysIdle];
  const blocks = s.tools.size > 0 || s.entries.some((entry) => entry.kind === "tool" || (entry.kind === "text" && entry.text.trim()));
  if (blocks) parts.push(w.tabHint);
  // Lo demás está en la ayuda: el pie lleva solo las teclas del momento.
  return [...parts, w.helpKey, w.keysQuit].join(" · ");
}

function footLines(s: Session, width: number, height: number): Foot {
  const across = acrossOf(s, width);
  // Una pregunta abierta ocupa el sitio de la entrada; si no, la búsqueda o la vista que haya.
  if (s.asking) return askLayer.foot(s, width, across, height);
  const layer = s.search ? searchLayer : s.view;
  if (layer) return layer.foot(s, width, across, height);
  const { p, w } = s;
  const lines = [truncate(workingLine(s), width)];
  for (const queued of [...s.early, ...s.queue]) {
    lines.push(p.fg(C.faint, `· ${w.queued}  `) + p.fg(C.muted, truncate(oneLine(queued), Math.max(1, width - w.queued.length - 4))));
  }
  lines.push("", rule(s, width));
  const offset = lines.length;
  lines.push(...s.editor.lines(s, width));
  const menu = s.editing ? s.editor.menu : undefined;
  if (menu) lines.push(...s.editor.menuLines(s, width, height - lines.length - 6));
  const keys = !menu ? footKeys(s) : menu.kind === "file" ? w.keysFile : w.keysSlash;
  lines.push("", modeAndKeys(s, keys, across), "");
  return { lines, offset };
}

/** Lo que va bajo la conversación; con el carril plegado, su resumen cierra la pantalla. */
export function foot(s: Session, width: number, height: number): Foot {
  const { lines, offset } = footLines(s, width, height);
  const status = statusLines(s, width);
  return { lines: status.length > 0 && lines.length > 0 ? [...lines.slice(0, -1), ...status, ""] : lines, offset };
}

// -----------------------------------------------------------------------------
// SESIÓN VACÍA Y SESIÓN CAÍDA
// -----------------------------------------------------------------------------

/** Si toca pintar la sesión vacía: nada dicho y, si se reanudó, ya se sabe que venía sin historia. */
export const welcoming = (s: Session): boolean =>
  s.entries.length === 0 && s.gone === undefined && !s.asking && (!s.options.resumed || s.loaded);

/** La marca y las teclas que no se adivinan. La marca cede primero y, si no caben ni las teclas, nada. */
export function welcome(s: Session, width: number, rows: number): string[] {
  const p = s.p;
  const keys = s.w.welcome.map(([key, does]) => {
    const label = key + space(Math.max(1, 9 - cells(key)));
    return p.fg(C.muted, label) + p.fg(C.faint, truncate(does, Math.max(1, width - cells(label))));
  });
  if (rows < keys.length) return [];
  if (width < LARGE_WIDTH || rows < LARGE_HEIGHT + 1 + keys.length) return keys;
  return [...panelLarge(p, opening(s) ? (s.now - s.opened) / 1_000 : INTRO_SECONDS), "", ...keys];
}

/** Lo que se añade a la conversación cuando Pi se cae: que se cayó, cómo terminó y lo último que dijo. */
export function goneLines(s: Session, width: number): string[] {
  let cause = wrap((s.gone ?? "").replace(/\n+$/, ""), width - 2);
  if (cause.length > CAUSE_LINES) cause = [cause[0] ?? "", "…", ...cause.slice(2 - CAUSE_LINES)];
  return ["", s.p.fg(C.removed, `× ${s.w.gone}`), ...cause.map((line) => `  ${s.p.fg(C.muted, line)}`)];
}

/** Lo que ocupa el sitio de la conversación, cuál lleva el foco y cuál es la primera a la vista. */
export function shown(s: Session, width: number, rows: number): { lines: string[]; marked: number; top: number; paged: boolean } {
  if (s.view && !s.asking && s.gone === undefined) return { ...s.view.body(s, width, rows), top: 0, paged: false };
  if (welcoming(s)) return { lines: welcome(s, width, rows), marked: -1, top: 0, paged: false };
  const page = body(s, width);
  // El bloque elegido, o la coincidencia de la búsqueda, se marca en el margen.
  const chosen = s.focus ? page.starts.get(anchored(s)) ?? -1 : -1;
  if (s.gone !== undefined) {
    const lines = [...page.lines, ...goneLines(s, width)];
    return { lines, marked: chosen, top: Math.max(0, lines.length - rows), paged: false };
  }
  const marked = (s.asking ? undefined : s.search?.hits[s.search.at]) ?? chosen;
  return { lines: page.lines, marked, top: topOf(s, page.lines.length, rows), paged: true };
}

// -----------------------------------------------------------------------------
// COMPONER
// -----------------------------------------------------------------------------

/** Qué filas ocupa lo que se ve de una conversación más larga que la pantalla. */
function thumb(top: number, rows: number, lines: number): { first: number; last: number } {
  if (rows <= 0 || lines <= rows) return { first: 0, last: -1 };
  const size = Math.max(1, Math.floor((rows * rows) / lines));
  const first = Math.floor((top * (rows - size)) / (lines - rows));
  return { first, last: first + size - 1 };
}

const place = (s: Session): string => {
  const project = clean(s.options.project.replace(/\/+$/, "").split("/").at(-1) ?? "");
  const branch = s.status.get("nein-branch") || s.rail.worktree ? branchName(s) : "";
  return [project, branch || s.options.channel].filter(Boolean).join(" · ");
};

function header(s: Session, across: number): string {
  const left = `${wordmark(s.p)}   ${s.p.fg(C.muted, s.view?.title(s) ?? s.w.session)}`;
  const right = truncate(place(s), Math.max(0, across - cells(left) - 2));
  return `  ${left}${space(Math.max(1, across - cells(left) - cells(right)))}${s.p.fg(C.faint, right)}`;
}

// El fondo que una línea trae puesto: la que lleva el foco cede el suyo, para que haya una sola banda.
const OWN_BAND = /\x1b\[4(?:8;2;\d+;\d+;\d+|9)m/g;

export type Screen = { lines: string[]; cursor?: { row: number; column: number } };

/** La pantalla entera, con tantas líneas como alto tiene la terminal, y dónde va el cursor. */
export function screen(s: Session): Screen {
  const p = s.p, height = viewport(s);
  if (tooSmall(s)) {
    const notice = [s.w.tooSmall, `${LEAST_WIDTH}×${LEAST_HEIGHT}`].map((line) => `  ${truncate(line, Math.max(1, s.width - 2))}`);
    return { lines: Array.from({ length: height }, (_, row) => ["", ...notice][row] ?? "") };
  }
  const width = total(s), across = acrossOf(s, width);
  const below = foot(s, width, height);
  const footed = [...below.lines];
  const rows = Math.max(0, height - 2 - footed.length);
  const { lines: page, marked, top, paged } = shown(s, width, rows);

  // La regla dice cuánto queda por debajo o, estando al final, que hay más arriba y cómo llegar.
  if (paged) {
    const hidden = page.length - rows - top;
    const hint = s.scroll > 0 && hidden > 0 ? ` ${s.w.below(hidden)}` : page.length > rows ? ` ${s.options.mouse ? s.w.above : s.w.aboveKeys}` : "";
    if (hint && cells(hint) < width && !(s.asking && s.asks[0]?.folded)) footed[below.offset - 1] = rule(s, width - cells(hint)) + p.fg(C.faint, hint);
  }

  const lines = [header(s, across), ""];
  for (const [offset, raw] of page.slice(top, top + rows).entries()) {
    const line = highlighted(s, raw, top + offset);
    if (top + offset === marked) lines.push(band(s, `${p.fg(C.yellow, "▸")} ${line.replace(OWN_BAND, "")}`, width + 2));
    else lines.push(line && `  ${line}`);
  }
  while (lines.length < 2 + rows) lines.push("");
  const footAt = lines.length;
  for (const line of footed) lines.push(line && `  ${line}`);
  const spare = Math.max(0, lines.length - height);
  lines.splice(0, spare);

  // La barra de posición solo acompaña a la conversación: los paneles llevan su propio cursor.
  const bar = paged ? thumb(top, rows, page.length) : { first: 0, last: -1 };
  if (railShown(s)) besideRail(s, lines, width, bar);
  else {
    // Sin carril no hay regla que engordar: el tramo va solo, en la última columna.
    const edge = 2 + width + 1;
    if (edge < Math.max(s.width, 80)) for (let row = bar.first; row <= bar.last && 2 + row < lines.length; row++) {
      const line = lines[2 + row] ?? "";
      lines[2 + row] = line + space(edge - cells(line)) + p.fg(C.muted, "┃");
    }
  }
  if (!s.editing) return { lines };
  const at = s.editor.cursor(width);
  return { lines, cursor: { row: footAt - spare + below.offset + at.row, column: 2 + at.column } };
}

// El carril va desde la primera línea de la conversación; las teclas quedan libres debajo.
function besideRail(s: Session, lines: string[], width: number, bar: { first: number; last: number }): void {
  const p = s.p;
  const rail = railOf(s, Math.max(0, lines.length - 4));
  const edge = 2 + width + RAIL_GAP / 2;
  for (let index = 2; index < lines.length - 2; index++) {
    const row = index - 2;
    const line = lines[index] ?? "", own = rail.lines[row]?.text ?? "";
    const thick = row >= bar.first && row <= bar.last;
    const left = line + space(edge - cells(line)) + (thick ? p.fg(C.muted, "┃") : p.fg(C.structure, "│"));
    if (row === rail.marked && rail.lines[row]) lines[index] = left + band(s, `${p.fg(C.yellow, "▸")} ${own}`, railWidth(s) + 2);
    else lines[index] = own ? `${left}  ${own}` : left;
  }
}

