// =============================================================================
// [CHECK] PANTALLAS DE REFERENCIA
// Una pantalla como sus celdas con estilo, para compararla con otra o guardarla
// en un fichero que se lee y se revisa en un diff. De cada paso solo se escriben
// las filas que cambian: `3│«yellow»//«» título`, con el nombre del color de la
// marca, `/fondo`, `+` para la negrita, `~` para el vídeo inverso y `→` para un
// enlace.
// =============================================================================
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { C } from "../session/src/paint.ts";

export type Frame = { screen: string; title: string; cursor: [number, number] | null; log: string[]; quit: boolean };

const clusters = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const names = new Map(Object.entries(C).map(([name, hex]): [string, string] => [hex.toUpperCase(), name]));

type Cell = { glyph: string; style: string };

function colorName(code: string): string {
  const hex = `#${code.split(";").slice(2).map((part) => Number(part).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  return names.get(hex) ?? hex;
}

/** Una línea como sus celdas, sin contar cómo se escribieron los colores ni los espacios del final. */
export function cellsOf(line: string): Cell[] {
  const out: Cell[] = [];
  const style = { fg: "", bg: "", bold: "", inverse: "" };
  let link = "";
  for (const part of line.split(/(\x1b\[[0-9;]*m|\x1b\]8;;[^\x07]*\x07)/)) {
    if (part.startsWith("\x1b]8;;")) { link = part.length > 6 ? `→${part.slice(5, -1)}` : ""; continue; }
    const code = /^\x1b\[([0-9;]*)m$/.exec(part)?.[1];
    if (code === undefined) {
      // Un espacio sin fondo es el mismo se pinte con el color que se pinte.
      for (const { segment } of clusters.segment(part)) out.push({ glyph: segment, style: (segment === " " ? style.bg + style.inverse : style.fg + style.bg + style.bold + style.inverse) + link });
    } else if (code.startsWith("38;")) style.fg = colorName(code);
    else if (code.startsWith("48;")) style.bg = `/${colorName(code)}`;
    else if (code === "39") style.fg = "";
    else if (code === "49") style.bg = "";
    else if (code === "1") style.bold = "+";
    else if (code === "22") style.bold = "";
    else if (code === "7") style.inverse = "~";
    else if (code === "27") style.inverse = "";
    else if (code === "" || code === "0") Object.assign(style, { fg: "", bg: "", bold: "", inverse: "" });
    else throw new Error(`secuencia sin contar: ${JSON.stringify(part)}`);
  }
  while (out.at(-1)?.glyph === " " && out.at(-1)?.style === "") out.pop();
  return out;
}

export function written(line: string): string {
  let out = "", style = "";
  for (const cell of cellsOf(line)) {
    // Un espacio dentro de un tramo sin fondo no lo parte.
    if (cell.style !== style && !(cell.glyph === " " && cell.style === "" && !/[/~]/.test(style))) { style = cell.style; out += `«${style}»`; }
    out += cell.glyph;
  }
  return out;
}

/** Los pasos de un guion y lo que cambió la pantalla en cada uno. */
export function recorded(steps: unknown[], frames: Frame[]): string {
  const out: string[] = [];
  let before: string[] = [], title = "", cursor = "null";
  frames.forEach((frame, index) => {
    out.push(`── ${index + 1} ${JSON.stringify(steps[index])}`);
    const lines = frame.screen.split("\n").map(written);
    if (lines.length !== before.length) out.push(`${lines.length} filas`);
    lines.forEach((line, row) => { if (line !== (before[row] ?? "") || row >= before.length) out.push(`${String(row).padStart(2)}│${line}`); });
    if (frame.title !== title) out.push(`título ${frame.title}`);
    if (JSON.stringify(frame.cursor) !== cursor) out.push(`cursor ${JSON.stringify(frame.cursor)}`);
    for (const line of frame.log) out.push(`→ ${JSON.stringify(line)}`);
    if (frame.quit) out.push("sale");
    before = lines;
    title = frame.title;
    cursor = JSON.stringify(frame.cursor);
  });
  return `${out.join("\n")}\n`;
}

/** Compara cada guion con su fichero en `dir`; con `update`, los escribe. Devuelve los que no coinciden, contados. */
export function compareRecorded(dir: string, seen: Map<string, string>, update: boolean): string[] {
  const fileOf = (name: string): string => `${name.normalize("NFD").replace(/[^\w ]/g, "").replaceAll(" ", "-")}.txt`;
  if (update) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    for (const [name, text] of seen) writeFileSync(join(dir, fileOf(name)), text);
    return [];
  }
  const wrong: string[] = [];
  const known = new Set(existsSync(dir) ? readdirSync(dir) : []);
  for (const [name, text] of seen) {
    if (!known.delete(fileOf(name))) { wrong.push(`${name}: sin pantallas guardadas`); continue; }
    const want = readFileSync(join(dir, fileOf(name)), "utf8").split("\n"), got = text.split("\n");
    const at = want.findIndex((line, index) => line !== got[index]);
    if (at < 0 && want.length === got.length) continue;
    const line = at < 0 ? want.length : at;
    const step = got.slice(0, line + 1).findLast((one) => one.startsWith("── ")) ?? "";
    wrong.push(`${name}: línea ${line + 1}\n    ${step.slice(0, 160)}\n  - ${want[line] ?? "(nada)"}\n  + ${got[line] ?? "(nada)"}`);
  }
  for (const file of known) wrong.push(`${file}: ningún guion lo produce`);
  return wrong;
}
