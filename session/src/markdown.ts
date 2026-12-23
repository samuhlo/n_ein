// =============================================================================
// [UI] MARKDOWN DE LA RESPUESTA
// Párrafos, títulos, listas, tablas, código, citas y énfasis con los colores
// del tema ein. Se pinta mientras llega: lo que esté sin cerrar se enseña tal
// cual, sin perder texto. El razonamiento va todo en su tono apagado.
// =============================================================================
import { sectionHeading } from "../../pi-package/extensions/brand.ts";
import { C, type Painter } from "./paint.ts";
import { diffLine, highlight, languageOf, type Comment, type Syntax } from "./syntax.ts";
import { space, truncate, width as cells } from "./text.ts";

type Style = "bold" | "code" | "head" | "link" | "url" | "quote" | "plain";
type Span = { text: string; style: Style; dim: boolean; bold?: boolean };

const HEADING = /^#{1,6}\s+(.*)$/;
const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const RULE = /^\s*(-{3,}|\*{3,}|_{3,})\s*$/;
// Énfasis cerrado y pegado a su texto; un `*` suelto o un `_` dentro de un nombre no lo son.
const INLINE = /`[^`]+`|\*\*[^\s*](?:[^*]*[^\s*])?\*\*|__[^\s_](?:[^_]*[^\s_])?__|\*[^\s*](?:[^*]*[^\s*])?\*|\b_[^\s_](?:[^_]*[^\s_])?_\b|\[[^\]]+\]\([^)\s]+\)/g;
const LINK = /^\[([^\]]+)\]\(([^)\s]+)\)$/;
const TABLE_RULE = /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/;

function spans(p: Painter, text: string, dim: boolean): Span[] {
  const out: Span[] = [];
  const add = (value: string, style: Style): void => { if (value) out.push({ text: value, style, dim }); };
  let at = 0;
  for (const match of text.matchAll(INLINE)) {
    const token = match[0];
    add(text.slice(at, match.index), "plain");
    at = match.index + token.length;
    const link = LINK.exec(token);
    // Sin color, las comillas son lo único que distingue el código.
    if (token.startsWith("`")) add(p.color ? token.slice(1, -1) : token, "code");
    else if (token.startsWith("**") || token.startsWith("__")) add(token.slice(2, -2), "bold");
    else if (link) {
      add(link[1] ?? "", "link");
      if (link[1] !== link[2]) add(` (${link[2]})`, "url");
    } else add(token.slice(1, -1), "plain");
  }
  add(text.slice(at), "plain");
  return out;
}

const TONES: Record<Style, string> = {
  bold: C.concrete, code: C.yellow, head: C.yellow, link: C.yellowDim, url: C.faint, quote: C.muted, plain: C.concrete,
};

function paint(p: Painter, span: Span, text: string): string {
  const bold = span.style === "bold" || span.style === "head" || (span.bold && (span.dim || span.style === "plain"));
  const painted = p.fg(span.dim ? C.faint : TONES[span.style], text);
  return bold ? p.bold(painted) : painted;
}

/** Reparte los trozos en líneas de `width`; las siguientes a la primera empiezan por `rest`. */
function flow(p: Painter, list: Span[], width: number, first = "", rest = ""): string[] {
  const gap: Span = { text: "", style: "plain", dim: list[0]?.dim ?? false };
  const lines: string[] = [];
  let line = "", used = 0, prefix = first, pending = "";
  const room = (): number => Math.max(1, width - cells(prefix));
  const flush = (): void => { lines.push((prefix + line).replace(/ +$/, "")); line = ""; used = 0; prefix = rest; };
  for (const span of list) {
    for (const piece of span.text.split(/( )/)) {
      if (piece === " ") { if (used > 0) pending = " "; continue; }
      let text = piece;
      while (text) {
        const size = cells(text);
        if (used + pending.length + size <= room()) {
          line += paint(p, gap, pending) + paint(p, span, text);
          used += pending.length + size;
          break;
        }
        if (used > 0) { flush(); pending = ""; continue; }
        // Una palabra más larga que la línea se parte.
        const head = truncate(text, room(), "") || [...text][0] || "";
        line = paint(p, span, head);
        text = text.slice(head.length);
        flush();
      }
      if (piece) pending = "";
    }
  }
  if (used > 0 || lines.length === 0) flush();
  return lines;
}

/** Compone markdown en líneas de `width`; con `dim`, todo en el tono del razonamiento. */
export function markdown(p: Painter, text: string, width: number, dim = false): string[] {
  const lines: string[] = [];
  let paragraph: string[] = [], first = "", rest = "", table: string[] = [];
  let fenced = false, patch = false, lang: Syntax | undefined;
  const comment: Comment = { inside: false };
  const closeParagraph = (): void => {
    if (paragraph.length === 0) return;
    lines.push(...flow(p, spans(p, paragraph.join(" "), dim), width, first, rest));
    paragraph = [];
    first = rest = "";
  };
  const closeTable = (): void => {
    if (table.length > 0) lines.push(...paintTable(p, table, width, dim));
    table = [];
  };
  for (const raw of text.split("\n")) {
    const trimmed = raw.trim();
    if (trimmed.startsWith("```")) {
      closeParagraph();
      closeTable();
      fenced = !fenced;
      comment.inside = false;
      // Del rótulo cuenta la primera palabra: lo demás son atributos del bloque.
      const tag = trimmed.replace(/^`+/, "").trim().toLowerCase().split(/\s+/)[0] ?? "";
      lang = languageOf(tag);
      patch = tag === "diff" || tag === "patch";
      if (fenced && tag) lines.push(`${p.fg(C.structure, "┌─")} ${p.fg(C.faint, truncate(tag, Math.max(1, width - 3)))}`);
      continue;
    }
    if (fenced) {
      const code = raw.replaceAll("\t", "    ");
      const painted = dim ? p.fg(C.faint, code) : patch ? diffLine(p, code) : highlight(p, lang, code, comment);
      lines.push(`${p.fg(C.structure, "│")} ${truncate(painted, Math.max(1, width - 2))}`);
      continue;
    }
    if (trimmed.startsWith("|")) { closeParagraph(); table.push(trimmed); continue; }
    closeTable();
    if (trimmed === "") {
      closeParagraph();
      if (lines.length > 0 && lines.at(-1) !== "") lines.push("");
      continue;
    }
    const title = HEADING.exec(trimmed)?.[1] ?? sectionHeading(raw);
    const item = ITEM.exec(raw);
    if (RULE.test(raw)) { closeParagraph(); lines.push(p.fg(C.structure, "─".repeat(width))); }
    else if (title !== undefined) { closeParagraph(); lines.push(...flow(p, [{ text: title, style: "head", dim }], width)); }
    else if (trimmed.startsWith(">")) {
      closeParagraph();
      const bar = `${p.fg(dim ? C.structure : C.yellow, "▏")} `;
      lines.push(...flow(p, [{ text: trimmed.slice(1).trim(), style: "quote", dim }], width, bar, bar));
    } else if (item) {
      closeParagraph();
      const [, lead = "", sign = "", body = ""] = item;
      const indent = space(Math.min(lead.length, 8));
      const marker = sign.length === 1 ? "·" : sign;
      first = `${indent}${p.fg(dim ? C.faint : C.yellow, marker)} `;
      rest = indent + space(cells(marker) + 1);
      paragraph = [body];
    } else paragraph.push(trimmed);
  }
  closeParagraph();
  closeTable();
  while (lines.at(-1) === "") lines.pop();
  return lines;
}

function rowCells(row: string): string[] {
  const inner = row.trim().replace(/^\|/, "").replace(/\|$/, "");
  return inner.replaceAll("\\|", "\0").split("|").map((cell) => cell.replaceAll("\0", "|").trim());
}

const GAP = 3;

/** Alinea las columnas; si la tabla no cabe, ceden las anchas y sus celdas se parten en líneas. */
function paintTable(p: Painter, rows: string[], width: number, dim: boolean): string[] {
  const grid: Span[][][] = [];
  let header = false;
  rows.forEach((row, index) => {
    if (TABLE_RULE.test(row)) { header ||= index === 1; return; }
    const bold = index === 0;
    grid.push(rowCells(row).map((cell) => spans(p, cell, dim).map((span) => ({ ...span, bold }))));
  });
  const columns = Math.max(0, ...grid.map((row) => row.length));
  const room = width - GAP * (columns - 1);
  // Con demasiadas columnas para el ancho, la tabla se deja como llegó: partirla no la aclara.
  if (columns === 0 || room < columns * 4) return rows.map((row) => p.fg(C.concrete, truncate(row, width)));
  const widths = Array.from({ length: columns }, (_, column) =>
    Math.max(1, ...grid.map((row) => (row[column] ?? []).reduce((sum, span) => sum + cells(span.text), 0))));
  while (widths.reduce((sum, size) => sum + size, 0) > room) {
    const widest = Math.max(...widths);
    if (widest <= 4) break;
    widths[widths.indexOf(widest)] = widest - 1;
  }
  const bar = ` ${p.fg(C.structure, "│")} `;
  const lines: string[] = [];
  let wrapped = false;
  grid.forEach((row, index) => {
    const block = widths.map((size, column) => flow(p, row[column] ?? [], size));
    const height = Math.max(...block.map((cell) => cell.length));
    wrapped ||= height > 1;
    for (let line = 0; line < height; line++) {
      const parts = block.map((cell, column) => {
        const text = cell[line] ?? "";
        return text + space((widths[column] ?? 0) - cells(text));
      });
      lines.push(parts.join(bar).replace(/ +$/, ""));
    }
    // Bajo la cabecera, y entre filas cuando alguna ocupa varias líneas, va una regla.
    if (index < grid.length - 1 && ((index === 0 && header) || wrapped)) {
      lines.push(p.fg(C.structure, widths.map((size) => "─".repeat(size)).join("─┼─")));
    }
  });
  return lines;
}
