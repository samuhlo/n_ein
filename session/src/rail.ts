// =============================================================================
// [UI] CARRIL
// A la derecha de la conversación en una terminal ancha: el encargo y por dónde
// van sus tareas, lo que ha cambiado en la rama o lo que está sin commit y la
// sesión (modelo, rama, contexto y cuotas). En una estrecha se pliega en un resumen de dos líneas.
// =============================================================================
import { focusOf, taskParts, type WorkTask } from "../../pi-package/claude-plugin/hooks/work-core.ts";
import { total, WHEEL_LINES } from "./conversation.ts";
import type { Stats } from "./engine.ts";
import { contextShown, settleStep, settling, taskKey } from "./motion.ts";
import { C, heading } from "./paint.ts";
import { tooSmall, viewport } from "./screen.ts";
import type { Session } from "./session.ts";
import { space, truncate, truncateLeft, width as cells, wrap } from "./text.ts";

/** `from`: el nombre que tenía, si se movió. */
export type Change = { path: string; from?: string; added: number; removed: number };
/** El encargo que se enseña: el de un documento, abierto o terminado. */
export type Job = { doc: boolean; path: string; closed: boolean; objective: string; tasks: WorkTask[] };
/** Lo que el carril enseña y no llega por eventos. `worktree` solo se nombra si no es el principal. */
export type Survey = Job & {
  /** Lo que el árbol lleva sin commit. */
  changes: Change[];
  /** Todo lo que cambia en la rama desde su base, con commit o sin él; no está si no tiene commits propios. */
  own?: { base: string; changes: Change[] };
  branch: string;
  root: string;
  worktree: string;
  stats: Stats;
};

// Un cuarto de la pantalla entre estos dos anchos; lo demás es conversación.
const NARROWEST = 32, WIDEST = 56;
/** Lo que separa la conversación del carril: aire, la línea vertical y más aire. */
export const RAIL_GAP = 6;
/** El ancho de terminal desde el que cabe sin ahogar la conversación. */
export const RAIL_FROM = 110;
const METER_CELLS = 10;
const CHANGES = 8;
/** Las líneas de una petición larga que caben en el sitio del encargo. */
const REQUEST_LINES = 4;
const LABEL = 10;

export const railWidth = (s: Session): number => Math.max(NARROWEST, Math.min(Math.floor(s.width / 4), WIDEST));
export const railShown = (s: Session): boolean => !s.railHidden && s.width >= RAIL_FROM;

/** Los cambios que se enseñan y desde qué commit: los de la rama, salvo que se haya pedido solo lo que está sin commit. */
export function changesShown({ rail, looseOnly }: Session): { list: Change[]; since: string } {
  return rail.own && !looseOnly ? { list: rail.own.changes, since: rail.own.base } : { list: rail.changes, since: "HEAD" };
}

/** Lo último que se pidió, si ocupa el sitio del encargo: no hay documento, o es de uno terminado y ya se trabaja en otra cosa. */
export function requestShown({ rail, asked, yielded }: Session): string {
  return !rail.doc || (rail.closed && yielded === rail.path) ? asked : "";
}

/** Las tareas que se enseñan: ninguna si lo que se ve es una petición. */
const tasksShown = (s: Session): WorkTask[] => (s.rail.doc && !requestShown(s) ? s.rail.tasks : []);

/** El modelo que responde, sin su proveedor, y su esfuerzo: el del enrutador o, si no hay, el de la sesión. */
function answering(s: Session): { model: string; thinking: string } {
  const { model, thinking } = s.route ?? s.rail.stats;
  return { model: model.slice(model.lastIndexOf("/") + 1), thinking };
}

/** La rama de donde se trabaja: la que cuenta la extensión o, fuera de la carpeta de la sesión, la medida. */
export function branchName(s: Session): string {
  const told = (s.status.get("nein-branch") ?? "").replace(/^rama /, "").trim();
  return s.rail.worktree || !told ? s.rail.branch : told;
}

// -----------------------------------------------------------------------------
// CUOTAS Y MEDIDORES
// -----------------------------------------------------------------------------

type Quota = { label: string; percent: number; note: string };

/** Lee el estado de la extensión de cuotas: «Codex 5h 23% · sem 40% │ Claude 5h 82% (2h 0m)». */
function quotas(status = ""): Quota[] {
  return status.split("│").flatMap((reading) => {
    const [, provider = "", windows = ""] = /^(\S+) (.*)$/.exec(reading.trim()) ?? [];
    return windows.split(" · ").flatMap((window) => {
      const found = /^(\S+) (\d+)%(?: \((.+)\))?$/.exec(window.trim());
      return found ? [{ label: `${provider.toLowerCase()} ${found[1]}`, percent: Number(found[2]), note: found[3] ?? "" }] : [];
    });
  });
}

// Los umbrales de la barra de estado de Claude.
const quotaTone = (percent: number): string => (percent >= 90 ? C.removed : percent >= 75 ? C.yellow : C.muted);

function meter(s: Session, label: string, percent: number, note = ""): string {
  const p = s.p;
  const name = p.fg(C.faint, label + space(LABEL - cells(label)));
  if (percent < 0) return name + p.fg(C.muted, "   –");
  const color = quotaTone(percent);
  const filled = Math.min(METER_CELLS, Math.floor((percent * METER_CELLS + 50) / 100));
  // Sin color, lo vacío de la barra se distingue por ser más fino.
  const empty = (p.color ? "━" : "─").repeat(METER_CELLS - filled);
  const line = name + p.fg(color, `${String(percent).padStart(3)}% `) + p.fg(color, "━".repeat(filled)) + p.fg(C.structure, empty);
  if (!note) return line;
  // «23h 59m» no cabe en el carril más estrecho: antes de desbordarlo pierde el espacio.
  const fits = cells(line) + 1 + cells(note) <= railWidth(s);
  return `${line} ${p.fg(C.faint, fits ? note : note.replaceAll(" ", ""))}`;
}

// -----------------------------------------------------------------------------
// PLEGADO EN LÍNEAS
// -----------------------------------------------------------------------------

type Segment = { plain: string; painted: string };

// Une los tramos que caben; lo demás se deja fuera por el final.
function fitSegments(s: Session, segments: Segment[], width: number): string {
  let line = "", used = 0;
  for (const [index, { plain, painted }] of segments.entries()) {
    const size = cells(plain) + (index > 0 ? 5 : 0);
    if (used + size > width) break;
    line += (index > 0 ? s.p.fg(C.faint, "  ·  ") : "") + painted;
    used += size;
  }
  return line;
}

function statusLine(s: Session, width: number): string {
  const { p, w, rail } = s;
  const segments: Segment[] = [];
  const add = (text: string, color: string): void => { if (text) segments.push({ plain: text, painted: p.fg(color, text) }); };
  // La continuación programada tras el límite de uso y el perfil elegido solo para esta sesión.
  add(truncate(s.status.get("nein-resume") ?? "", width), C.yellow);
  add(truncate(s.status.get("nein-profile") ?? "", width), C.muted);
  add(truncate(s.status.get("nein-reviewer") ?? "", width), C.concrete);
  add(truncate(s.status.get("nein-jobs") ?? "", width), C.muted);
  add(truncate(rail.worktree, width), C.muted);
  const { current, done, total: count } = focusOf(tasksShown(s));
  if (count > 0) {
    const tally = `${rail.closed ? "✓ " : ""}${done}/${count}`;
    const segment = { plain: tally, painted: p.fg(C.muted, tally) };
    if (current && !rail.closed) {
      const { key, title } = taskParts(current.text);
      const label = truncate(`${key} ${title}`.trim(), Math.max(8, width - tally.length - 3));
      segment.plain += ` ▸ ${label}`;
      segment.painted += ` ${p.fg(C.yellow, "▸")} ${p.fg(C.muted, label)}`;
    }
    segments.push(segment);
  }
  const { length: changed } = changesShown(s).list;
  if (changed > 0) add(rail.own && s.looseOnly ? w.loose(changed) : w.changed(changed), C.faint);
  const { model, thinking } = answering(s);
  if (model) add(`${model} ${thinking}`.trim(), C.faint);
  if (rail.stats.contextPercent >= 0) add(`ctx ${Math.floor(rail.stats.contextPercent + 0.5)}%`, C.faint);
  return fitSegments(s, segments, width);
}

function quotaLine(s: Session, width: number): string {
  const p = s.p;
  let provider = "";
  return fitSegments(s, quotas(s.status.get("nein-usage")).map((quota) => {
    // El proveedor se nombra en su primera ventana.
    const [name = "", window = ""] = quota.label.split(" ");
    const label = name === provider ? window : quota.label;
    provider = name;
    const note = quota.note ? ` ${quota.note}` : "";
    return {
      plain: `${label} ${quota.percent}%${note}`,
      painted: `${p.fg(C.faint, label)} ${p.fg(quotaTone(quota.percent), `${quota.percent}%`)}${note && ` ${p.fg(C.faint, quota.note)}`}`,
    };
  }), width);
}

/** Lo que cierra la pantalla con el carril plegado: su resumen y, si hay lecturas, la cuota. */
export function statusLines(s: Session, width: number): string[] {
  return railShown(s) ? [] : [statusLine(s, width), quotaLine(s, width)].filter(Boolean);
}

// -----------------------------------------------------------------------------
// EL CARRIL
// -----------------------------------------------------------------------------

type RailLine = { text: string; /** Qué cambio hay en la línea, para abrirlo con un clic. */ file?: number; /** Es de las tareas. */ task?: boolean; /** La cabecera que alterna entre la rama y lo que está sin commit. */ scope?: boolean };
export type Rail = { lines: RailLine[]; /** La del fichero elegido, o -1. */ marked: number; /** Líneas que no caben. */ over: number; /** La de la tarea en curso, o -1. */ current: number };

function sessionLines(s: Session, width: number): string[] {
  const { p, w } = s;
  const row = (key: string, value: string): string =>
    p.fg(C.faint, key + space(Math.max(1, LABEL - cells(key)))) + p.fg(C.muted, truncate(value, width - LABEL));
  const { model, thinking } = answering(s);
  const shown = contextShown(s);
  const lines = [heading(p, 3, w.railSession), "", row(w.railModel, model && thinking ? `${model} · ${thinking}` : model), row(w.railBranch, branchName(s))];
  if (s.rail.worktree) lines.push(row("worktree", s.rail.worktree));
  lines.push("", meter(s, w.railContext, shown < 0 ? -1 : Math.floor(shown + 0.5)));
  for (const quota of quotas(s.status.get("nein-usage"))) lines.push(meter(s, quota.label, quota.percent, quota.note));
  const resume = s.status.get("nein-resume"), profile = s.status.get("nein-profile");
  if (resume) lines.push(p.fg(C.yellow, truncate(resume, width)));
  if (profile) lines.push(p.fg(C.muted, truncate(profile, width)));
  // Lo que sigue por su cuenta: la revisión de la rama y los procesos de la sesión.
  const alone = [["nein-reviewer", C.concrete], ["nein-jobs", C.muted]].flatMap(([key = "", tone = ""]) => {
    const text = s.status.get(key);
    return text ? [p.fg(tone, truncate(text, width))] : [];
  });
  if (alone.length > 0) lines.push("", ...alone);
  return lines;
}

function taskLines(s: Session, width: number): { lines: string[]; current: number } {
  const p = s.p;
  const lines: string[] = [];
  const focus = s.rail.closed ? undefined : focusOf(s.rail.tasks).current;
  let current = -1;
  for (const task of s.rail.tasks) {
    if (task.state === "dropped") continue;
    const { key, title } = taskParts(task.text);
    const text = `${key} ${title}`.trim();
    // Plegada, una tarea es una fila con el título cortado; desplegada, el título entero.
    const [label = "", ...more] = s.tasksOpen ? wrap(text, width - 2) : [truncate(text, width - 2)];
    const flipping = task.state === "done" && taskKey(task) === s.flipped.task && settleStep(s, s.flipped.at) >= 0;
    let tone: string = C.muted;
    if (flipping) {
      // Recién cerrada, su marca gira al visto como la de un recibo.
      tone = C.concrete;
      lines.push(`${settling(s, s.flipped.at, "✓", "")} ${p.fg(tone, label)}`);
    } else if (task.state === "done") {
      tone = C.structure;
      lines.push(p.fg(tone, `✓ ${label}`));
    } else if (task === focus) {
      tone = C.concrete;
      current = lines.length;
      lines.push(`${p.fg(C.yellow, "▸")} ${p.fg(tone, label)}`);
    } else {
      if (task.state === "waiting") tone = C.faint;
      lines.push(p.fg(tone, `  ${label}`));
    }
    for (const line of more) lines.push(p.fg(tone, `  ${line}`));
  }
  if (s.tasksOpen && lines.length > 0) lines.push(p.fg(C.faint, s.w.foldTasks));
  return { lines, current };
}

function changeLine(s: Session, change: Change, width: number): string {
  const p = s.p;
  // Columnas: la ruta, cuatro celdas para lo añadido y cinco para lo quitado. De una ruta larga importa el final.
  const span = width - 9;
  const long = cells(change.path) > span;
  const path = long ? `…${truncateLeft(change.path, cells(change.path) - span + 1)}` : change.path;
  const added = change.added > 0 ? `+${change.added}` : "", removed = change.removed > 0 ? `−${change.removed}` : "";
  return (p.fg(C.muted, path + space(span - cells(path))) + p.fg(C.added, added.padStart(4)) + p.fg(C.removed, removed.padStart(5))).replace(/ +$/, "");
}

export function railOf(s: Session, rows: number): Rail {
  const { p, w, rail } = s;
  const width = railWidth(s);
  const session = sessionLines(s, width);
  const request = requestShown(s), shownTasks = tasksShown(s);
  const faint = (text: string): string[] => wrap(text, width).map((line) => p.fg(C.faint, line));
  let objective: string[];
  if (request) {
    const said = wrap(`«${request}»`, width);
    objective = [...said.slice(0, REQUEST_LINES).map((line, index) => p.fg(C.muted, index === REQUEST_LINES - 1 && said.length > REQUEST_LINES ? truncate(`${line}…`, width) : line)), ...faint(w.railAsked)];
  } else objective = rail.doc ? wrap(rail.objective, width).map((line) => p.fg(C.muted, line)) : faint(w.railNoJob);
  const { done, total: count } = focusOf(shownTasks);
  const tally = [rail.doc && rail.closed && !request ? w.railFinished : "", count > 0 ? w.railTally(done, count) : ""].filter(Boolean).join(" · ");
  const job = [heading(p, 1, w.railJob) + (tally ? p.fg(C.faint, `  ${tally}`) : ""), "", ...objective];
  let { lines: tasks, current } = shownTasks.length > 0 ? taskLines(s, width) : { lines: [], current: -1 };
  const { list } = changesShown(s);
  let files: RailLine[] = list.map((change, file) => ({ text: changeLine(s, change, width), file }));
  if (files.length === 0) files = [{ text: p.fg(C.faint, rail.own && s.looseOnly ? w.allCommitted : w.railNoChanges) }];

  // Reparto del alto: la sesión entera, las cabeceras, y lo que quede entre tareas y cambios.
  const fixed = job.length + 2 + session.length + 2 + (tasks.length > 0 ? 1 : 0);
  const spare = Math.max(2, rows - fixed);
  // Si no cabe todo, los cambios ceden hasta tres filas y las tareas se quedan con el resto.
  let fileRoom = Math.min(files.length, CHANGES);
  if (fileRoom + tasks.length > spare) {
    fileRoom = Math.min(fileRoom, Math.max(Math.min(fileRoom, 3), spare - tasks.length), Math.max(1, spare - 1));
  }
  // Plegadas quedan al menos la tarea en curso y cuántas faltan; desplegadas se ven todas.
  const taskRoom = Math.max(2, spare - fileRoom);
  if (tasks.length > taskRoom && !s.tasksOpen) {
    const size = taskRoom - 1;
    const start = Math.min(Math.max(0, current - Math.trunc(size / 2)), tasks.length - size);
    tasks = [...tasks.slice(start, start + size), p.fg(C.faint, `${w.others(tasks.length - size)} · ${w.tasksKey}`)];
    current = -1;
  }
  const chosen = s.changes && s.picked < list.length ? s.picked : -1;
  if (files.length > fileRoom) {
    // La ventana de ficheros sigue al elegido.
    const size = fileRoom - 1;
    const start = Math.min(Math.max(0, chosen - Math.trunc(size / 2)), files.length - size);
    files = [...files.slice(start, start + size), { text: p.fg(C.faint, w.others(files.length - size)) }];
  }

  const plain = (text: string): RailLine => ({ text });
  const scope = rail.own ? p.fg(C.faint, `  ${s.looseOnly ? w.scopeLoose : w.scopeBranch}`) : "";
  let lines: RailLine[] = job.map(plain);
  if (tasks.length > 0) {
    lines.push(plain(""));
    if (current >= 0) current += lines.length;
    lines.push(...tasks.map((text) => ({ text, task: true })));
  }
  lines.push(plain(""), { text: heading(p, 2, w.railChanges) + scope, scope: !!rail.own }, plain(""), ...files, plain(""), ...session.map(plain));
  let marked = chosen < 0 ? -1 : lines.findIndex((line) => line.file === chosen);
  const shown = Math.max(0, rows);
  const over = Math.max(0, lines.length - shown);
  if (over === 0) return { lines, marked, over, current };

  // Lo que no cabe se desplaza. La primera y la última fila dicen cuánto queda fuera, y la ventana
  // sigue al fichero elegido en la vista de cambios.
  let top = Math.min(s.railTop, over);
  if (marked >= 0) top = Math.max(0, Math.min(Math.max(top, marked - shown + 2), Math.max(0, marked - 1), over));
  lines = lines.slice(top, top + shown);
  marked -= top;
  if (marked < 0 || marked >= shown) marked = -1;
  if (shown >= 3) {
    if (top > 0) lines[0] = plain(p.fg(C.faint, w.railAbove(top + 1)));
    if (top < over) lines[shown - 1] = plain(p.fg(C.faint, w.railBelow(over - top + 1)));
  }
  return { lines, marked, over, current };
}

/** El alto del carril: de la primera línea de la conversación a la última con contenido. */
export const railRoom = (s: Session): number => Math.max(0, viewport(s) - 4);

export const overRail = (s: Session, x: number): boolean => railShown(s) && x > 2 + total(s) + RAIL_GAP / 2;

/** Desplaza el carril si el puntero está sobre él y no cabe entero. Dice si la rueda era suya. */
export function railWheel(s: Session, x: number, step: number): boolean {
  if (!overRail(s, x) || tooSmall(s)) return false;
  const { over } = railOf(s, railRoom(s));
  if (over === 0) return false;
  s.railTop = Math.max(0, Math.min(Math.min(s.railTop, over) + step * WHEEL_LINES, over));
  return true;
}

/** Despliega o pliega las tareas; con la tecla (`follow`), deja a la vista la que está en curso. */
export function toggleTasks(s: Session, follow: boolean): void {
  if (tasksShown(s).length === 0) return s.say("warning", s.w.noTasks);
  if (s.width < RAIL_FROM) return s.say("warning", s.w.tasksNeedRail(RAIL_FROM));
  if (s.railHidden) {
    // Con el carril oculto, la tecla lo trae con las tareas ya desplegadas.
    s.railHidden = s.tasksOpen = false;
    s.measure();
  }
  s.tasksOpen = !s.tasksOpen;
  s.railTop = 0;
  const { current, over } = railOf(s, railRoom(s));
  if (follow && s.tasksOpen && current >= 0) s.railTop = Math.max(0, Math.min(current - Math.floor(railRoom(s) / 2), over));
}
