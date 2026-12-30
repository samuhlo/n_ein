// =============================================================================
// [UI] RATÓN, SELECCIÓN Y COPIA
// La interfaz pide el ratón para la rueda y los clics, así que la selección es
// suya: arrastrar marca lo elegido y al soltar queda copiado tal como se ve. El
// carril, que comparte las mismas filas, nunca entra en lo copiado.
// =============================================================================
import { openChanges } from "./changes.ts";
import { body, foldedAt, maxScroll, room, scrollBy, topOf, total } from "./conversation.ts";
import { C } from "./paint.ts";
import { overRail, railOf, railRoom, toggleTasks } from "./rail.ts";
import { toggleStep, toggleSteps } from "./steps.ts";
import { shown, tooSmall } from "./screen.ts";
import type { Session } from "./session.ts";
import { cut, strip, width as cells } from "./text.ts";

/** Una celda del texto: la línea, contada desde la primera de todas, y su columna. */
type Spot = { line: number; column: number };
/** Dura lo que el arrastre. `x`, `y` es donde se pulsó: soltar ahí sin moverse es un clic. */
export type Marking = { from: Spot; to: Spot; x: number; y: number; moved: boolean };

// La barra delante del código y de la salida de un recibo no se copia: se quiere lo que hay detrás.
const GUTTER = /^ *│ ?/;

function spotAt(s: Session, x: number, y: number): Spot | undefined {
  const rows = room(s), row = y - 2;
  // La cabecera, el pie y el carril no se seleccionan.
  if (tooSmall(s) || row < 0 || row >= rows || overRail(s, x)) return undefined;
  return { line: shown(s, total(s), rows).top + row, column: Math.max(0, x - 2) };
}

function ends({ from, to }: Marking): [Spot, Spot] {
  return to.line < from.line || (to.line === from.line && to.column < from.column) ? [to, from] : [from, to];
}

/** Qué columnas de una línea quedan dentro de la selección. */
function stretch(marking: Marking, line: number, width: number): [number, number] {
  const [first, last] = ends(marking);
  if (line < first.line || line > last.line) return [0, 0];
  return [line === first.line ? Math.min(first.column, width) : 0, line === last.line ? Math.min(last.column + 1, width) : width];
}

/** Pinta lo elegido de una línea como una selección de terminal. */
export function highlighted(s: Session, line: string, index: number): string {
  if (!s.marking?.moved) return line;
  const width = cells(line);
  const [start, end] = stretch(s.marking, index, width);
  if (end <= start) return line;
  const text = strip(cut(line, start, end));
  const painted = s.p.color ? s.p.bg(C.structure, s.p.fg(C.concrete, text)) : `\x1b[7m${text}\x1b[27m`;
  return cut(line, 0, start) + painted + cut(line, end, width);
}

// Una línea por fila, sin espacios de relleno.
function chosen(s: Session, marking: Marking): string {
  const { lines } = shown(s, total(s), room(s));
  const [first, last] = ends(marking);
  return lines.slice(first.line, last.line + 1).map((line, offset) => {
    const plain = strip(line);
    const [start, end] = stretch(marking, first.line + offset, cells(plain));
    return cut(plain, Math.max(start, cells(GUTTER.exec(plain)?.[0] ?? "")), end).replace(/ +$/, "");
  }).join("\n").replace(/^\n+|\n+$/g, "");
}

export function press(s: Session, x: number, y: number): void {
  s.marking = undefined;
  if (s.closing) return;
  const at = spotAt(s, x, y);
  // En la conversación puede empezar una selección: el clic espera a ver si se suelta ahí mismo.
  if (at) s.marking = { from: at, to: at, x, y, moved: false };
  else click(s, x, y);
}

export function dragTo(s: Session, x: number, y: number): void {
  const held = s.marking;
  if (!held) return;
  const rows = room(s);
  // Arrastrar por encima o por debajo desplaza la conversación, para elegir más de lo que cabe.
  if (!s.view && s.gone === undefined) {
    if (y < 2) scrollBy(s, 1);
    else if (y >= 2 + rows) scrollBy(s, -1);
  }
  const { lines, top } = shown(s, total(s), rows);
  const row = Math.min(Math.max(0, y - 2), Math.max(0, rows - 1));
  const to = { line: Math.min(top + row, Math.max(0, lines.length - 1)), column: Math.max(0, x - 2) };
  s.marking = { ...held, to, moved: held.moved || x !== held.x || y !== held.y };
}

export function release(s: Session, x: number, y: number): void {
  const held = s.marking;
  if (!held) return;
  const text = held.moved ? chosen(s, held) : "";
  s.marking = undefined;
  if (held.moved) s.yank(text, s.w.nothingToCopy);
  else click(s, x, y);
}

/** En un recibo, lo que enter con el foco en él; en el carril, abre un diff o despliega las tareas. */
function click(s: Session, x: number, y: number): void {
  // Con una pregunta abierta los clics no cuentan: lo que hay que hacer es contestarla.
  if (s.gone !== undefined || s.closing || s.asks.length > 0 || tooSmall(s)) return;
  const row = y - 2;
  if (overRail(s, x)) {
    const line = railOf(s, railRoom(s)).lines[row];
    if (line?.task) {
      // El carril no salta bajo el puntero: sigue donde estaba mientras quepa.
      const top = s.railTop;
      toggleTasks(s, false);
      s.railTop = Math.min(top, railOf(s, railRoom(s)).over);
    } else if (line?.scope) toggleSteps(s);
    else if (line?.step !== undefined) toggleStep(s, line.step);
    else if (line?.file !== undefined) openChanges(s, line.file);
    return;
  }
  const rows = room(s);
  if (s.view || row < 0 || row >= rows) return;
  const page = body(s, total(s));
  const line = topOf(s, page.lines.length, rows) + row;
  for (const [index, start] of page.starts) {
    if (line < start || line >= start + (page.sizes.get(index) ?? 0) || s.entries[index]?.kind !== "tool") continue;
    s.unfold(index);
    s.scroll = Math.min(s.scroll, maxScroll(s));
    return;
  }
}

/** Lo que se copia del bloque elegido: de una respuesta, su texto; de un recibo, su salida o lo que se ve de él. */
export function copyable(s: Session, index: number): string {
  const entry = s.entries[index]!;
  if (entry.kind === "text") return entry.text.trim();
  // De una racha plegada lo que hay es su fila: la salida de su primer recibo no es la suya.
  const output = entry.output.replace(/\n+$/, "");
  if (output && !foldedAt(s, index)) return output;
  const page = body(s, total(s));
  const start = page.starts.get(index) ?? 0;
  return strip(page.lines.slice(start, start + (page.sizes.get(index) ?? 0)).join("\n"));
}

/** Lo que hay dentro de los bloques de código de un markdown; uno sin cerrar cuenta hasta el final. */
export function codeOf(markdown: string): string {
  const blocks: string[] = [];
  let current: string[] | undefined;
  for (const line of markdown.split("\n")) {
    if (!line.trim().startsWith("```")) { current?.push(line); continue; }
    if (current) blocks.push(current.join("\n"));
    current = current ? undefined : [];
  }
  if (current && current.length > 0) blocks.push(current.join("\n"));
  return blocks.join("\n\n");
}
