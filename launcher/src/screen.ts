// =============================================================================
// [UI] PORTADA Y VISTAS
// La portada abre con la marca y lo que se viene a hacer (Pi, Claude, sesiones);
// las demás vistas llevan cabecera y `// NNN  TÍTULO`. Sin recuadros: el aire
// separa y el foco es una banda cálida con `▸`.
// =============================================================================
import { C, heading, INTRO_SECONDS, LARGE_WIDTH, panelLarge, wordmark, type Painter } from "../../session/src/paint.ts";
import { pad, space, truncate, width as cells } from "../../session/src/text.ts";
import { sharedSession, type Launcher } from "./launcher.ts";
import type { MenuItem, Row } from "./state.ts";

// Sin terminal se pinta a este ancho; en una muy ancha la línea no se estira sin fin.
export const PLAIN_WIDTH = 64;
const LEAST_WIDTH = 40, MAX_WIDTH = 96;
// La marca cede por alto: una portada que no deja ver el menú no es portada.
const BRAND_HEIGHT = 22;
const LABEL = 20, NOTE = 18, ROW_LABEL = 15;

const totalOf = (l: Launcher): number => (l.width <= 0 ? PLAIN_WIDTH : Math.max(LEAST_WIDTH, Math.min(l.width - 2, MAX_WIDTH)));
const center = (text: string, total: number): string => space(Math.floor((total - cells(text)) / 2)) + text;

/** Junta las partes en líneas que caben sin partir ninguna; la que no cabe sola se recorta. */
export function wrapParts(parts: string[], limit: number): string[] {
  const lines: string[] = [];
  for (const part of parts) {
    const joined = lines.length > 0 ? `${lines.at(-1)} · ${part}` : "";
    if (joined && cells(joined) <= limit) lines[lines.length - 1] = joined;
    else lines.push(truncate(part, limit));
  }
  return lines;
}

/** El aviso de versión nueva. Tiene su fila: al apagarse en el parpadeo deja el hueco y el menú no se mueve. */
function notice(l: Launcher, p: Painter, total: number): string[] {
  if (!l.update) return [];
  const { version, maintenance } = l.update, room = total - 4, keys = "u actualizar · n novedades", kind = "solo programas base";
  const plain = `▲ nueva versión ${version}`, full = `${plain} · ${kind}`;
  // En una pantalla estrecha, «solo programas base» baja a la línea de lo que trae.
  const fits = maintenance && cells(full) <= room, title = fits ? full : plain;
  const inline = cells(`${title} · ${keys}`) <= room;
  const head = p.bold(p.fg(C.yellow, title)) + (inline ? p.fg(C.faint, ` · ${keys}`) : "");
  const brings = l.brings.map((part, index) => (index === 0 && !maintenance ? `trae ${part}` : part));
  return [
    l.noticeOn ? center(head, total) : "",
    ...wrapParts([...(maintenance && !fits ? [kind] : []), ...brings], room).map((line) => center(p.fg(C.muted, line), total)),
    ...(inline ? [] : [center(p.fg(C.faint, keys), total)]), "",
  ];
}

function menuLine(item: MenuItem, focus: boolean, p: Painter): string {
  const label = pad(truncate(item.label, LABEL - 1), LABEL), note = pad(truncate(item.note, NOTE - 1), NOTE);
  const shown = focus ? p.bold(p.fg(C.concrete, label)) : p.fg(item.action ? C.muted : C.faint, label);
  const line = `${focus ? p.fg(C.yellow, "▸") : " "} ${shown}${p.fg(C.faint, note)}${p.fg(C.faint, item.key || " ")}`;
  return focus ? p.bg(C.focusBand, line) : line;
}

function homeLines(l: Launcher, p: Painter): string[] {
  const total = totalOf(l), { menu, home } = l.state, side = Math.trunc((total - LARGE_WIDTH) / 2);
  // Lema, contexto y menú entran cuando el Panel ya se asentó.
  const settled = l.elapsed >= INTRO_SECONDS;
  return [
    "",
    ...(l.height === 0 || l.height >= BRAND_HEIGHT ? panelLarge(p, l.elapsed).map((line) => line && space(side) + line) : [center(wordmark(p), total)]), "",
    ...(settled ? [
      center(p.fg(C.faint, "no hace falta tanto"), total),
      center(p.fg(C.muted, truncate([home.name, home.branch, home.changes].join(" · "), total - 4)), total), "",
      ...notice(l, p, total),
    ] : ["", "", ""]),
    ...menu.map((item, index) => (settled ? space(Math.max(2, side)) + menuLine(item, index === l.row, p) : "")), "",
    center(p.fg(C.faint, "tab vistas · j/k mover · enter abrir · q salir"), total),
    ...(settled && home.version ? [center(p.fg(C.faint, truncate(`n_ein ${home.version} · ${home.channel}`, total - 4)), total)] : []),
  ];
}

function headerLine(l: Launcher, title: string, p: Painter, total: number): string {
  const { name, branch, channel } = l.state.home;
  const left = `  ${wordmark(p)}   ${p.fg(C.muted, title.toLowerCase())}`;
  const right = truncate([name, branch, channel].join(" · "), Math.max(0, total - cells(left) - 4));
  return left + space(Math.max(1, total - cells(left) - cells(right) - 2)) + p.fg(C.faint, right);
}

function rowLine(row: Row, focus: boolean, p: Painter, total: number): string {
  const source = `[${row.source}]`, label = pad(truncate(row.label, ROW_LABEL), ROW_LABEL);
  const value = truncate(row.value, Math.max(8, total - 4 - ROW_LABEL - 1 - cells(source) - 2));
  const line = `${focus ? p.fg(C.yellow, "▸") : " "} ${focus ? p.bold(p.fg(C.concrete, label)) : p.fg(C.muted, label)} ${p.fg(C.concrete, value)}  ${p.fg(C.faint, source)}`;
  return `  ${focus && p.color ? p.bg(C.focusBand, line + space(total - 2 - cells(line))) : line}`;
}

function viewLines(l: Launcher, p: Painter): string[] {
  const total = totalOf(l), { title } = l.state.views[l.view]!, { rows } = l;
  const keys = rows.some((row) => sharedSession(row.action))
    ? "tab vistas · j/k mover · f buscar · enter abrir · t en nein tui · p en Pi · q salir"
    : "tab vistas · j/k mover · g/G extremos · f buscar · enter abrir · q salir";
  return [
    headerLine(l, title, p, total), "", `  ${heading(p, l.view, title)}`, "",
    ...(rows.length === 0 ? [`  ${p.fg(C.faint, "sin resultados")}`] : rows.map((row, index) => rowLine(row, index === l.row, p, total))),
    ...(l.searching || l.filter ? ["", `  ${p.fg(C.muted, `${l.searching ? "buscar" : "filtro"}: ${l.filter}`)}`] : []),
    "", `  ${p.fg(C.faint, keys)}`,
  ];
}

export const screen = (l: Launcher, p: Painter): string[] => (l.view === 0 ? homeLines(l, p) : viewLines(l, p));
