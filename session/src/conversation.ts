// =============================================================================
// [UI] LA CONVERSACIÓN
// Compone las entradas en líneas y sabe dónde cae cada una: de ahí salen el
// desplazamiento, el foco y los saltos. Lo que no ha cambiado reutiliza sus
// líneas, y de una respuesta que llega solo se vuelve a componer el final.
// =============================================================================
import { diffLine, highlight, languageOf, type Comment } from "./syntax.ts";
import { markdown } from "./markdown.ts";
import { pacing, settleStep, settling } from "./motion.ts";
import { C } from "./paint.ts";
import { RAIL_GAP, railShown, railWidth } from "./rail.ts";
import { isBad, outcomeOf, rawPath, receiptOf, str } from "./receipt.ts";
import { foot, viewport } from "./screen.ts";
import type { Entry, Session } from "./session.ts";
import { oneLine, space, truncate, width as cells, wrap } from "./text.ts";

/** Lo que desplaza un paso de rueda o una flecha con mayúsculas. */
export const WHEEL_LINES = 3;
const LABEL_CELLS = 9;
const OUTPUT_LINES = 40;
/** Lo menos que mide una racha de recibos para plegarse. */
const RUN_LEAST = 3;

type Stream = { width: number; style: number; dim: boolean; source: string; lines: string[] };
export type Painted = {
  entries: Map<number, { rev: number; width: number; style: number; fold: number; lines: string[] }>;
  /** El principio ya compuesto de las respuestas que siguen llegando. */
  streams: Map<number, Stream>;
};
export type Page = { lines: string[]; starts: Map<number, number>; sizes: Map<number, number> };

/** El ancho de la conversación: el de la terminal menos el margen y, si está, el carril. */
export function total(s: Session): number {
  const width = (s.width || 80) - (railShown(s) ? railWidth(s) + RAIL_GAP : 0);
  return Math.max(20, width - 4);
}

/** El alto que le queda a la conversación con lo de debajo. */
export function room(s: Session): number {
  const height = viewport(s);
  return Math.max(0, height - 2 - foot(s, total(s), height).lines.length);
}

// -----------------------------------------------------------------------------
// BLOQUES
// -----------------------------------------------------------------------------

// El recibo del comando por el que pregunta la guarda: el único en marcha.
function awaiting(s: Session, entry: Entry): boolean {
  return !entry.done && s.asks[0]?.question.method === "confirm" && s.tools.size === 1;
}

function receiptLine(s: Session, entry: Entry, width: number): string {
  const p = s.p;
  let glyph = p.fg(C.yellow, awaiting(s, entry) ? "?" : "▸"), live = true, meta = "";
  if (entry.done) {
    const bad = isBad(entry);
    const mark = bad ? "×" : "✓";
    live = settleStep(s, entry.ended) >= 0;
    // Recién terminado, su marca gira hasta el visto y sigue con el tono de lo vivo.
    glyph = settling(s, entry.ended, mark, p.fg(bad ? C.removed : C.added, mark));
    meta = `  · ${oneLine(outcomeOf(s.w, entry))}`;
  }
  const [verb, object] = receiptOf(s.w, entry.tool, entry.args, s.options.project);
  const label = truncate(verb, LABEL_CELLS - 1);
  const fixed = 2 + LABEL_CELLS + 1;
  // El objeto es lo que se recorta: el verbo y el resultado se leen de un vistazo.
  meta = truncate(meta, Math.max(0, Math.min(cells(meta), width - fixed - 12)));
  const target = truncate(object, Math.max(0, width - fixed - cells(meta)));
  return `${glyph} ${p.fg(C.muted, label + space(LABEL_CELLS - cells(label)))} ${p.fg(live ? C.concrete : C.muted, target)}${p.fg(C.faint, meta)}`;
}

const GREP_HIT = /^([^:\s][^:]*:\d+:)(.*)$/;

/** Las líneas, ya pintadas, de lo que hizo una herramienta. */
function toolOutput(s: Session, entry: Entry): string[] {
  const p = s.p;
  const split = (text: string): string[] => text.replace(/\n+$/, "").replaceAll("\t", "    ").split("\n");
  const plain = (line: string): string => p.fg(C.muted, line);
  const code = (content: string): string[] => {
    const lang = languageOf(rawPath(entry.args));
    const comment: Comment = { inside: false };
    // Un fichero que no es código conocido va en el tono de cualquier salida.
    return split(content).map((line) => (lang ? highlight(p, lang, line, comment) : plain(line)));
  };
  const diff = str(entry.details.diff), written = str(entry.args.content);
  if (entry.tool === "edit" && diff.trim()) return split(diff).map((line) => diffLine(p, line));
  if (entry.tool === "read" && !entry.failed) return code(entry.output);
  if (entry.tool === "write" && !entry.failed && written) return code(written);
  if (entry.tool !== "grep") return split(entry.output).map(plain);
  return split(entry.output).map((line) => {
    const hit = GREP_HIT.exec(line);
    return hit ? p.fg(C.faint, hit[1] ?? "") + p.fg(C.concrete, hit[2] ?? "") : plain(line);
  });
}

function noteLines(s: Session, entry: Entry, width: number): string[] {
  const [glyph, color] = { info: ["·", C.faint], warning: ["?", C.yellow], error: ["×", C.removed] }[entry.level] as [string, string];
  return wrap(entry.text.replace(/\n+$/, ""), width - 2).map((line, index) => s.p.fg(color, `${index === 0 ? glyph : " "} ${line}`));
}

/** Pinta una entrada en líneas de `width`. */
export function block(s: Session, entry: Entry, width: number): string[] {
  const p = s.p;
  switch (entry.kind) {
    case "user":
      // El encargo es el ancla del turno: una banda que cruza la conversación.
      return wrap(entry.text.replace(/\n+$/, ""), width - 2).map((line) => {
        const row = `${p.fg(C.faint, "▏")} ${p.fg(C.concrete, line)}`;
        return p.color ? p.bg(C.tileCard, row + space(width - cells(row))) : row;
      });
    case "close": {
      const parts = [s.w.seconds(entry.took), entry.used > 0 && s.w.tools(entry.used), entry.context >= 0 && `ctx ${entry.context}%`];
      return [`${p.fg(C.structure, "✓")} ${p.fg(C.faint, truncate(parts.filter(Boolean).join(" · "), Math.max(1, width - 2)))}`];
    }
    case "text":
      return entry.text.trim() ? markdown(p, entry.text, width) : [];
    case "thinking":
      if (!entry.text.trim()) return [];
      return s.hideThinking ? [p.fg(C.faint, truncate(`· ${s.w.thinkingHidden}`, width))] : markdown(p, entry.text.trim(), width, true);
    case "tool": {
      const lines = [receiptLine(s, entry, width)];
      if (!entry.open && !s.unfolded) return lines;
      const output = toolOutput(s, entry);
      for (const line of output.slice(0, OUTPUT_LINES)) lines.push(`  ${p.fg(C.structure, "│")} ${truncate(line, Math.max(1, width - 4))}`);
      if (output.length > OUTPUT_LINES) lines.push(`  ${p.fg(C.faint, s.w.more(output.length - OUTPUT_LINES))}`);
      return lines;
    }
    case "note":
      return noteLines(s, entry, width);
  }
}

// -----------------------------------------------------------------------------
// RESPUESTA QUE LLEGA
// -----------------------------------------------------------------------------

// El último sitio donde el markdown no arrastra nada: tras una línea en blanco, fuera de un bloque.
function settledCut(text: string): number {
  let cut = 0, at = 0, fenced = false;
  for (;;) {
    const end = text.indexOf("\n", at);
    // Una línea sin terminar todavía puede cambiar.
    if (end < 0) return cut;
    const line = text.slice(at, end).trim();
    at = end + 1;
    if (line.startsWith("```")) fenced = !fenced;
    else if (line === "" && !fenced) cut = at;
  }
}

const joined = (above: string[], below: string[]): string[] =>
  above.length === 0 ? below : below.length === 0 ? above : [...above, "", ...below];

// Da las mismas líneas que componer el texto entero, reutilizando su principio.
function streamed(s: Session, index: number, text: string, width: number, dim: boolean): string[] {
  let kept = s.painted.streams.get(index);
  if (!kept || kept.width !== width || kept.style !== s.style || kept.dim !== dim || !text.startsWith(kept.source)) {
    kept = { width, style: s.style, dim, source: "", lines: [] };
    s.painted.streams.set(index, kept);
  }
  const done = kept.source.length;
  const cut = settledCut(text.slice(done));
  if (cut > 0) {
    kept.lines = joined(kept.lines, markdown(s.p, text.slice(done, done + cut), width, dim));
    kept.source = text.slice(0, done + cut);
  }
  return joined(kept.lines, markdown(s.p, text.slice(done + cut), width, dim));
}

function blockAt(s: Session, index: number, entry: Entry, width: number): string[] {
  const live = (entry.kind === "text" || entry.kind === "thinking") && entry.message === s.message;
  if (!live) {
    s.painted.streams.delete(index);
    return block(s, entry, width);
  }
  const thinking = entry.kind === "thinking";
  if (thinking && s.hideThinking) return block(s, entry, width);
  // Con todo el movimiento, de lo que llegó a ráfagas se ve solo lo ya enseñado.
  const paced = pacing(s, entry);
  const source = paced ? entry.text.slice(0, entry.seen) : entry.text;
  if (!source.trim()) return [];
  const lines = streamed(s, index, thinking ? source.trim() : source, width, thinking);
  const last = lines.at(-1);
  // Una marca dice dónde se escribe. Un bloque recién abierto, sin lenguaje, no ocupa ninguna línea todavía.
  return thinking || !paced || last === undefined || cells(last) >= width ? lines : [...lines.slice(0, -1), last + s.p.fg(C.muted, "▍")];
}

// -----------------------------------------------------------------------------
// RACHAS DE RECIBOS
// -----------------------------------------------------------------------------

// Lo anterior al turno en marcha ya no cambia.
const settledUntil = (s: Session): number => (s.working ? Math.min(s.turnAt, s.entries.length) : s.entries.length);

// Dónde acaba la racha que empieza en `start` y cuántos recibos tiene. El razonamiento oculto y los
// bloques vacíos van dentro; un recibo fallido o con su salida abierta la cortan.
function runAt(s: Session, start: number, limit: number): { end: number; count: number } {
  let end = start, count = 0;
  for (let index = start; index < limit; index++) {
    const entry = s.entries[index]!;
    if (entry.kind === "tool" && entry.done && !entry.open && !isBad(entry)) { end = index + 1; count++; continue; }
    const silent = (entry.kind === "thinking" && s.hideThinking) || ((entry.kind === "thinking" || entry.kind === "text") && !entry.text.trim());
    if (!silent) break;
  }
  return { end, count };
}

type Visit = { index: number; end: number; count: number };

/** Las entradas como se ven: de una racha plegada, solo su primer recibo, con dónde acaba y cuántos tiene. */
function* walk(s: Session): Generator<Visit> {
  const limit = settledUntil(s);
  let spread = 0;
  for (let index = 0; index < s.entries.length; index++) {
    const entry = s.entries[index]!;
    const single = { index, end: index + 1, count: 0 };
    if (entry.kind !== "tool" || s.unfolded || index < spread || index >= limit) { yield single; continue; }
    const { end, count } = runAt(s, index, limit);
    if (count < RUN_LEAST) yield single;
    // Abierta, sus recibos se ven uno a uno hasta el final de la racha.
    else if (entry.spread) { spread = end; yield single; }
    else { yield { index, end, count }; index = end - 1; }
  }
}

function foldLine(s: Session, visit: Visit, width: number): string {
  const p = s.p;
  const counts = new Map<string, number>();
  let lasted = 0;
  for (const entry of s.entries.slice(visit.index, visit.end)) {
    if (entry.kind !== "tool") continue;
    const [verb] = receiptOf(s.w, entry.tool, entry.args, s.options.project);
    counts.set(verb, (counts.get(verb) ?? 0) + 1);
    lasted += entry.lasted / 1_000;
  }
  const head = s.w.tools(visit.count);
  // De una sesión reanudada no se sabe cuánto tardó cada herramienta.
  const meta = lasted >= 1 ? `  · ${s.w.seconds(Math.floor(lasted + 0.5))}` : "";
  const verbs = truncate([...counts].map(([verb, count]) => `${count} ${verb}`).join(" · "), Math.max(0, width - 2 - cells(head) - 3 - cells(meta)));
  return `${p.fg(C.added, "✓")} ${p.fg(C.muted, head)}   ${p.fg(C.faint, verbs)}${p.fg(C.faint, meta)}`;
}

export function foldedAt(s: Session, index: number): boolean {
  for (const visit of walk(s)) if (visit.index === index) return visit.count > 0;
  return false;
}

/** Abre la racha plegada que empieza en `index`; dice si lo era. */
export function spreadRun(s: Session, index: number): boolean {
  if (!foldedAt(s, index)) return false;
  const head = s.entries[index]!;
  head.spread = true;
  head.rev++;
  return true;
}

/** Pliega la racha abierta a la que pertenece `index` y devuelve su primer recibo. */
export function foldRun(s: Session, index: number): number | undefined {
  const head = s.entries.findLastIndex((entry, at) => at <= index && entry.kind === "tool" && entry.spread);
  if (head < 0 || index >= runAt(s, head, settledUntil(s)).end) return undefined;
  const entry = s.entries[head]!;
  entry.spread = false;
  entry.rev++;
  return head;
}

// -----------------------------------------------------------------------------
// LA PÁGINA
// -----------------------------------------------------------------------------

/** La conversación entera en líneas de `width`, y dónde cae cada entrada. */
export function body(s: Session, width: number): Page {
  const page: Page = { lines: [], starts: new Map(), sizes: new Map() };
  let previous = "";
  for (const visit of walk(s)) {
    const { index, count } = visit;
    const entry = s.entries[index]!;
    // Lo que está en marcha, se asienta o se enseña a ritmo cambia solo: no se guarda.
    const settled = (entry.kind !== "tool" || entry.done) && settleStep(s, entry.ended) < 0 && !pacing(s, entry);
    const kept = s.painted.entries.get(index);
    const same = settled && kept && kept.rev === entry.rev && kept.width === width && kept.style === s.style && kept.fold === count;
    const lines = same ? kept.lines : count > 0 ? [foldLine(s, visit, width)] : blockAt(s, index, entry, width);
    if (settled && !same) s.painted.entries.set(index, { rev: entry.rev, width, style: s.style, fold: count, lines });
    if (lines.length === 0) continue;
    // Los recibos y los avisos seguidos van juntos, con el razonamiento oculto entre ellos; lo demás respira.
    const kind = entry.kind === "thinking" && s.hideThinking ? "note" : entry.kind;
    const compact = (value: string): boolean => value === "tool" || value === "note";
    if (page.lines.length > 0 && !(compact(kind) && compact(previous))) page.lines.push("");
    page.starts.set(index, page.lines.length);
    page.sizes.set(index, lines.length);
    for (const line of lines) page.lines.push(line);
    previous = kind;
  }
  return page;
}

/** La primera línea a la vista de una página, con `rows` filas para ella. */
export const topOf = (s: Session, lines: number, rows: number): number => {
  const most = Math.max(0, lines - rows);
  return Math.max(0, most - Math.min(s.scroll, most));
};

export function maxScroll(s: Session): number {
  const lines = body(s, total(s)).lines.length;
  const was = s.scroll;
  // Una pregunta cede sitio a quien sube a leer: el tope se mide con ese sitio.
  s.scroll = 1;
  const most = Math.max(0, lines - room(s));
  s.scroll = 0;
  const hides = most === 0 && lines > room(s);
  s.scroll = was;
  // Si con eso ya cabe todo, un paso basta para enseñar lo que la pregunta tapaba.
  return hides ? 1 : most;
}

/** Sube la conversación esas líneas, o la baja en negativo, sin pasar de sus extremos. */
export function scrollBy(s: Session, lines: number): void {
  s.scroll = Math.max(0, Math.min(s.scroll + lines, maxScroll(s)));
}

/** Los bloques por los que pasa el foco: las respuestas y los recibos que se ven. */
export function stops(s: Session): number[] {
  const list: number[] = [];
  for (const { index } of walk(s)) {
    const entry = s.entries[index]!;
    if (entry.kind === "tool" || (entry.kind === "text" && entry.text.trim())) list.push(index);
  }
  return list;
}

/** El bloque que lleva el foco: el elegido o, si quedó dentro de una racha plegada, el que la encabeza. */
export function anchored(s: Session): number {
  const list = stops(s);
  return list.findLast((index) => index <= s.selected) ?? list[0] ?? s.selected;
}

/** Mueve la vista lo justo para que el bloque elegido se vea entero, si cabe. */
export function reveal(s: Session): void {
  const page = body(s, total(s));
  const start = page.starts.get(s.selected) ?? 0, size = page.sizes.get(s.selected) ?? 0, rows = room(s);
  let top = page.lines.length - rows - s.scroll;
  if (start < top) top = start;
  else if (start + size > top + rows) top = Math.min(start, start + size - rows);
  else return;
  s.scroll = Math.min(Math.max(0, page.lines.length - rows - top), maxScroll(s));
}

/** Lleva la lectura al encargo anterior (-1) o al siguiente (1); pasado el último, al final. */
export function jumpTurn(s: Session, step: number): void {
  const page = body(s, total(s)), rows = room(s);
  const top = topOf(s, page.lines.length, rows);
  const starts = s.entries.flatMap((entry, index) => (entry.kind === "user" ? page.starts.get(index) ?? [] : []));
  const target = step < 0 ? starts.findLast((start) => start < top) : starts.find((start) => start > top);
  if (target !== undefined) s.scroll = Math.max(0, Math.min(page.lines.length - rows - target, maxScroll(s)));
  else if (step > 0) s.scroll = 0;
}
