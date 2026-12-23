// =============================================================================
// [CORE] TEXTO EN CELDAS
// Medir, cortar y partir texto que lleva colores. Las secuencias de escape no
// ocupan y sobreviven a los cortes: lo que se recorta es siempre lo visible.
// =============================================================================

const ESCAPE = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[P^_X][\s\S]*?\x1b\\|\x1b[ -/]*[0-~]/y;
const PLAIN = /^[\x20-\x7e]*$/;
const clusters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

type Token = { text: string; cells: number; escape: boolean };

function* tokens(text: string): Generator<Token> {
  let at = 0;
  while (at < text.length) {
    if (text[at] === "\x1b") {
      ESCAPE.lastIndex = at;
      const found = ESCAPE.exec(text)?.[0] ?? "\x1b";
      yield { text: found, cells: 0, escape: true };
      at += found.length;
      continue;
    }
    const next = text.indexOf("\x1b", at);
    const run = text.slice(at, next < 0 ? undefined : next);
    if (PLAIN.test(run)) for (const char of run) yield { text: char, cells: 1, escape: false };
    else for (const { segment } of clusters.segment(run)) yield { text: segment, cells: Bun.stringWidth(segment), escape: false };
    at += run.length;
  }
}

export function width(text: string): number {
  return PLAIN.test(text) ? text.length : Bun.stringWidth(text);
}

export const strip = (text: string): string => Bun.stripANSI(text);

/** Deja `text` en `cells` celdas como mucho; si hubo que cortar, acaba en `tail`. */
export function truncate(text: string, cells: number, tail = "…"): string {
  if (width(text) <= cells) return text;
  const room = cells - width(tail);
  if (room < 0) return "";
  let out = "";
  let used = 0;
  let cut = false;
  for (const token of tokens(text)) {
    if (token.escape) { out += token.text; continue; }
    if (cut) continue;
    used += token.cells;
    if (used > room) { cut = true; out += tail; } else out += token.text;
  }
  return out;
}

/** Quita las primeras `cells` celdas y pone `prefix` en su sitio. */
export function truncateLeft(text: string, cells: number, prefix = ""): string {
  if (cells <= 0) return text;
  let out = "";
  let used = 0;
  let open = false;
  for (const token of tokens(text)) {
    if (token.escape || open) { out += token.text; continue; }
    used += token.cells;
    if (used > cells) { open = true; out += prefix + token.text; }
  }
  return out;
}

/** Las celdas de `from` a antes de `to`, con los colores que les tocan. */
export function cut(text: string, from: number, to: number): string {
  return truncateLeft(truncate(text, to, ""), from);
}

/** Rellena con espacios hasta `cells`, o recorta si no cabe. */
export function pad(text: string, cells: number): string {
  const shown = truncate(text, cells);
  return shown + " ".repeat(Math.max(0, cells - width(shown)));
}

export const space = (cells: number): string => " ".repeat(Math.max(0, cells));

/** Parte en líneas de `limit` celdas por los espacios y tras un guion; una palabra más larga se corta. */
export function wrap(text: string, limit: number): string[] {
  if (limit < 1) return text.split("\n");
  let out = "", word = "", gap = "";
  let used = 0, wordCells = 0, gapCells = 0;
  const addGap = (): void => { used += gapCells; out += gap; gap = ""; gapCells = 0; };
  const addWord = (): void => {
    if (!word) return;
    addGap();
    used += wordCells;
    out += word;
    word = "";
    wordCells = 0;
  };
  const newline = (): void => { out += "\n"; used = 0; gap = ""; gapCells = 0; };
  const endLine = (): void => {
    if (wordCells !== 0) return;
    if (used + gapCells > limit) used = 0;
    else out += gap;
    gap = "";
    gapCells = 0;
  };
  for (const token of tokens(text)) {
    if (token.escape) { word += token.text; continue; }
    const ascii = token.text.charCodeAt(0) < 0x80;
    if (token.text === "\n") { endLine(); addWord(); newline(); continue; }
    if (token.text !== "\u00a0" && /^\s/.test(token.text)) { addWord(); gap += token.text; gapCells += token.cells; continue; }
    if (token.text === "-") {
      addGap();
      if (used + wordCells >= limit) { word += "-"; wordCells++; } else { addWord(); out += "-"; used++; }
      continue;
    }
    if (ascii) {
      if (used === limit) newline();
      word += token.text;
      wordCells++;
      if (wordCells === limit) addWord();
      if (used + wordCells + gapCells > limit) newline();
      continue;
    }
    if (wordCells + token.cells > limit) addWord();
    word += token.text;
    wordCells += token.cells;
    if (used + wordCells + gapCells > limit) newline();
    if (wordCells === limit) addWord();
  }
  endLine();
  addWord();
  return out.split("\n");
}

const UNSAFE = /[\x00-\x09\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/;
const UNSAFE_ALL = new RegExp(UNSAFE, "g");

/**
 * [AUTH] El texto del modelo, de una herramienta o de un fichero puede traer secuencias que mueven
 * el cursor o escriben en el portapapeles, y marcas que reordenan lo visible: se quitan antes de pintar.
 */
export function clean(text: string): string {
  if (!UNSAFE.test(text)) return text;
  return strip(text).replaceAll("\t", "    ").replace(UNSAFE_ALL, "");
}

/** Limpia todas las cadenas de un valor, sin tocar el original. */
export function cleanValue(value: unknown): unknown {
  if (typeof value === "string") return clean(value);
  if (Array.isArray(value)) return value.map(cleanValue);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, cleanValue(child)]));
}

export const oneLine = (text: string): string => text.split(/\s+/).filter(Boolean).join(" ");

/** Los primeros `limit` caracteres, sin partir ninguno. */
export function limitRunes(text: string, limit: number): string {
  return text.length <= limit ? text : [...text].slice(0, limit).join("");
}

export const dropLast = (text: string): string => [...text].slice(0, -1).join("");
