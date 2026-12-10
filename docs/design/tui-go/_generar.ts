// =============================================================================
// [UI] MAQUETAS DE LA TUI EN GO · PROTOTIPO DESECHABLE
// Compone cada pantalla como una rejilla de celdas (carácter, color, fondo,
// negrita), que es todo lo que Bubble Tea puede pintar, y la vuelca a HTML.
//
// Uso: bun docs/design/tui-go/_generar.ts                  escribe los tres HTML
//      bun docs/design/tui-go/_generar.ts --ansi [a|b|c|id]  pinta las pantallas en el terminal
//      bun docs/design/tui-go/_generar.ts --texto            las imprime sin color
//      bun docs/design/tui-go/_generar.ts --pagina <ruta>    una sola página con las tres
// =============================================================================

import { join } from "node:path";

const C = {
  carbon: "#0B0B0B", concrete: "#FAF3F0", yellow: "#FFCA40", muted: "#9A9A9A", faint: "#5A5A5A",
  structure: "#3A3A3A", focus: "#1F1A0F", tileHigh: "#1A1A1A", tileLow: "#141414", tileCard: "#161616",
  green: "#A3B86C", red: "#D96C5F", think: "#737373",
} as const;

type Opt = { b?: boolean; bg?: string; i?: boolean };
type Sp = [text: string, fg?: string, opt?: Opt];
type Cell = { ch: string; fg: string; bg: string; b: boolean; i: boolean };

const warnings: string[] = [];

class Screen {
  cells: Cell[][];
  constructor(public w: number, public h: number, public name = "") {
    this.cells = Array.from({ length: h }, () => Array.from({ length: w }, () => ({ ch: " ", fg: C.concrete, bg: "", b: false, i: false })));
  }
  put(x: number, y: number, spans: Sp[] | string, fg: string = C.concrete, opt: Opt = {}): number {
    const list: Sp[] = typeof spans === "string" ? [[spans, fg, opt]] : spans;
    for (const [text, color = C.concrete, o = {}] of list) {
      for (const ch of [...text]) {
        if (y < 0 || y >= this.h || x < 0 || x >= this.w) { warnings.push(`${this.name}: fuera de la rejilla en ${x},${y} «${text.slice(0, 24)}»`); return x; }
        const cell = this.cells[y][x];
        cell.ch = ch; cell.fg = color; cell.b = !!o.b; cell.i = !!o.i;
        if (o.bg !== undefined) cell.bg = o.bg;
        x++;
      }
    }
    return x;
  }
  right(xEnd: number, y: number, spans: Sp[]): void { this.put(xEnd - width(spans), y, spans); }
  center(x0: number, w: number, y: number, spans: Sp[]): void { this.put(x0 + Math.floor((w - width(spans)) / 2), y, spans); }
  band(x: number, y: number, w: number, bg: string): void { for (let k = x; k < x + w && k < this.w; k++) this.cells[y][k].bg = bg; }
  dim(y0: number, y1: number, fg: string): void {
    for (let y = y0; y <= y1; y++) for (const cell of this.cells[y]) if (cell.ch !== " ") { cell.fg = fg; cell.b = false; }
  }
  hline(x: number, y: number, w: number, fg: string = C.structure): void { this.put(x, y, "─".repeat(w), fg); }
  vline(x: number, y: number, h: number, fg: string = C.structure): void { for (let k = 0; k < h; k++) this.put(x, y + k, "│", fg); }
}

const width = (spans: Sp[]): number => spans.reduce((n, [t]) => n + [...t].length, 0);
const clip = (text: string, room: number): string => { const c = [...text]; return c.length <= room ? text : c.slice(0, Math.max(0, room - 1)).join("") + "…"; };
const fit = (text: string, w: number): string => clip(text, w).padEnd(w);

/** `código` en acento y **negrita**, como el tema ein de Pi. */
function md(text: string, fg: string = C.concrete): Sp[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).filter(Boolean).map((part): Sp =>
    part.startsWith("`") ? [part.slice(1, -1), C.yellow] : part.startsWith("**") ? [part.slice(2, -2), fg, { b: true }] : [part, fg]);
}

function wrap(spans: Sp[], w: number): Sp[][] {
  const words: Sp[][] = [[]];
  for (const [text, fg, opt] of spans) {
    text.split(/( )/).forEach((piece) => {
      if (piece === " ") words.push([]);
      else if (piece) words[words.length - 1].push([piece, fg, opt]);
    });
  }
  const lines: Sp[][] = [[]];
  let used = 0;
  for (const word of words.filter((x) => x.length)) {
    const size = width(word);
    if (used && used + 1 + size > w) { lines.push([]); used = 0; }
    if (used) { lines[lines.length - 1].push([" ", word[0][1], word[0][2]?.bg ? { bg: word[0][2].bg } : {}]); used++; }
    lines[lines.length - 1].push(...word); used += size;
  }
  return lines;
}

function para(s: Screen, x: number, y: number, w: number, text: string, fg: string = C.concrete): number {
  for (const line of wrap(md(text, fg), w)) s.put(x, y++, line);
  return y;
}

// ---- marca -------------------------------------------------------------------

const FONT: Record<string, string[]> = {
  n: [".....", ".....", "####.", "#...#", "#...#", "#...#", "#...#"],
  e: [".....", ".....", ".###.", "#...#", "#####", "#....", ".###."],
  i: [".#.", "...", "##.", ".#.", ".#.", ".#.", "###"],
  _: [".....", ".....", ".....", ".....", ".....", ".....", "#####"],
};

/** Fotograma final del Panel grande (39 × 6), como go/internal/brand. */
function panelLarge(s: Screen, x0: number, y0: number): void {
  [..."n_ein"].forEach((letter, k) => {
    const left = x0 + k * 8;
    const px: boolean[][] = Array.from({ length: 12 }, () => Array(7).fill(false));
    const glyph = FONT[letter], off = Math.floor((7 - glyph[0].length) / 2);
    glyph.forEach((row, gy) => [...row].forEach((p, gx) => { if (p === "#") px[gy + 2][off + gx] = true; }));
    for (let y = 0; y < 6; y++) for (let x = 0; x < 7; x++) {
      const top = px[y * 2][x], bottom = px[y * 2 + 1][x];
      s.put(left + x, y0 + y, top && bottom ? "█" : top ? "▀" : bottom ? "▄" : " ", letter === "_" ? C.yellow : C.concrete, { bg: y < 3 ? C.tileHigh : C.tileLow });
    }
  });
}

/** Palas de 3 × 3 con la letra en texto: la marca pequeña y las palabras de estado. */
function tiles(s: Screen, x0: number, y0: number, word: string, color: (letter: string) => string): number {
  [...word].forEach((letter, k) => {
    [C.tileHigh, C.tileCard, C.tileLow].forEach((bg, y) => s.put(x0 + k * 4, y0 + y, y === 1 ? ` ${letter} ` : "   ", color(letter), { bg }));
  });
  return x0 + [...word].length * 4 - 1;
}
const wordmark: Sp[] = [["n"], ["_", C.yellow], ["ein"]];
const brandColor = (letter: string): string => (letter === "_" ? C.yellow : C.concrete);

// ---- piezas compartidas --------------------------------------------------------

type State = "done" | "run" | "fail" | "ask";
function receipt(state: State, label: string, target: string, meta: string, room: number): Sp[] {
  const glyph: Sp = state === "done" ? ["✓", C.green] : state === "run" ? ["▸", C.yellow] : state === "ask" ? ["?", C.yellow] : ["×", C.red];
  const tail = meta ? `  · ${meta}` : "";
  const live = state === "run" || state === "ask";
  return [glyph, [" " + label.padEnd(9) + " ", C.muted], [clip(target, room - 12 - [...tail].length), live ? C.concrete : C.muted], [tail, C.faint]];
}

function header(s: Screen, title: string, right = "n_ein · feat/aviso-80col · preview"): void {
  s.put(2, 0, [...wordmark, ["   " + title, C.muted]]);
  s.right(s.w - 2, 0, [[right, C.faint]]);
}

function editor(s: Screen, x: number, y: number, w: number, text: string, placeholder = false): void {
  s.hline(x, y, w);
  const end = s.put(x, y + 1, [["▸ ", C.yellow], [text, placeholder ? C.faint : C.concrete]]);
  if (!placeholder) s.put(end, y + 1, " ", C.carbon, { bg: C.concrete });
}

function working(s: Screen, x: number, y: number, letter: string, word: string, rest: string): void {
  s.put(x, y, [[` ${letter} `, C.yellow, { bg: C.tileCard }], [`  ${word}…`, C.concrete], [`  ${rest}`, C.faint]]);
}

function meter(s: Screen, x: number, y: number, percent: number, cells = 10, fg: string = C.muted): void {
  const filled = Math.round((percent / 100) * cells);
  s.put(x, y, [["━".repeat(filled), fg], ["━".repeat(cells - filled), C.structure]]);
}

const USER = ["el aviso de versión nueva se sale en terminales de 80 columnas.", "que parta en dos líneas sin mover el menú"];
const PLAN = "El aviso se compone en `renderHome` como una sola fila centrada. En 80 columnas el título más las teclas no caben y `center` lo recorta. Lo parto con `wrapParts`, que ya usa la línea de lo que trae, y reservo la fila del parpadeo para que el menú no se mueva.";
const RECEIPTS: [State, string, string, string][] = [
  ["done", "explora", "renderHome wrapParts header", "3 símbolos, 1 fichero"],
  ["done", "lee", "go/cmd/n-ein/ui.go:326-420", "95 líneas"],
  ["done", "edita", "go/cmd/n-ein/ui.go", "+9 −3"],
  ["done", "edita", "go/cmd/n-ein/ui_test.go", "+14"],
  ["run", "ejecuta", "go test ./cmd/n-ein/ -run TestHome", "6 s"],
];
const QUESTION = "¿la segunda línea del aviso parpadea con el título?";
const OPTIONS: [string, string][] = [
  ["no, queda fija debajo (recomendado)", "el menú no se mueve y lo que trae se puede leer"],
  ["sí, parpadea con el título", "llama más la atención; cuesta leer lo que trae"],
  ["otra respuesta…", ""],
];

function userMessage(s: Screen, x: number, y: number, w: number): number {
  for (const line of USER) { s.put(x, y, [["▏", C.structure], [" " + clip(line, w - 2), C.muted]]); y++; }
  return y;
}

function options(s: Screen, x: number, y: number, w: number, selected: number, list = OPTIONS, labelWidth = 38): number {
  list.forEach(([label, note], k) => {
    const focus = k === selected;
    if (focus) s.band(x, y, w, C.focus);
    s.put(x, y, [[focus ? "▸ " : "  ", C.yellow, focus ? { bg: C.focus } : {}], [label.padEnd(labelWidth), focus ? C.concrete : C.muted, focus ? { b: true, bg: C.focus } : {}], [clip(note, w - labelWidth - 3), C.faint, focus ? { bg: C.focus } : {}]]);
    y++;
  });
  return y;
}

const DIFF: [kind: " " | "-" | "+" | "@", number: string, text: string][] = [
  ["@", "", "renderHome · aviso de versión nueva"],
  [" ", "358", "\t\t\tkeys := \"u actualizar · n novedades\""],
  ["-", "359", "\t\t\tinline := visibleWidth(title+\" · \"+keys) <= total-4"],
  ["-", "360", "\t\t\tif !s.blinkOff {"],
  ["-", "361", "\t\t\t\thead := p.Bold(p.Fg(brand.Yellow, title))"],
  ["+", "359", "\t\t\thead := wrapParts(strings.Split(title, \" · \"), \" · \", total-4)"],
  ["+", "360", "\t\t\tinline := len(head) == 1 && visibleWidth(head[0]+\" · \"+keys) <= total-4"],
  ["+", "361", "\t\t\tfor index, line := range head {"],
  ["+", "362", "\t\t\t\tif s.blinkOff {"],
  ["+", "363", "\t\t\t\t\tb.WriteString(\"\\n\") // la fila se reserva: el menú no se mueve"],
  ["+", "364", "\t\t\t\t\tcontinue"],
  ["+", "365", "\t\t\t\t}"],
  ["+", "366", "\t\t\t\ttext := p.Bold(p.Fg(brand.Yellow, line))"],
  [" ", "367", "\t\t\t\tif inline {"],
  [" ", "368", "\t\t\t\t\thead += p.Fg(brand.Faint, \" · \"+keys)"],
  [" ", "369", "\t\t\t\t}"],
];

function diff(s: Screen, x: number, y: number, w: number, rows = DIFF): number {
  for (const [kind, number, raw] of rows) {
    const text = raw.replaceAll("\t", "  ");
    if (kind === "@") { s.put(x, y++, [["@@ ", C.faint], [text, C.think]]); continue; }
    const fg = kind === "+" ? C.green : kind === "-" ? C.red : C.think;
    s.put(x, y++, [[number.padStart(4) + " ", C.faint], [kind + " ", fg], [clip(text, w - 7), fg]]);
  }
  return y;
}

// ---- A · columna ---------------------------------------------------------------

function columnBase(s: Screen, x: number, w: number, streaming = true): number {
  header(s, "sesión");
  let y = userMessage(s, x, 2, w) + 1;
  y = para(s, x, y, w, PLAN) + 1;
  for (const r of RECEIPTS) s.put(x, y++, receipt(...r, w));
  y++;
  if (streaming) y = para(s, x, y, w, "Con el título partido, la segunda línea lleva «solo programas base» y las teclas bajan a su propia fila cuando no", C.concrete);
  return y;
}

function a1(): Screen {
  const s = new Screen(120, 38, "a1");
  panelLarge(s, 40, 3);
  s.center(0, 120, 11, [["no hace falta tanto", C.faint]]);
  s.center(0, 120, 12, [["preview · 0.10.0-alpha.1 · pi 1.7.0", C.muted]]);
  const rows: [string, string][] = [
    ["rama", "main · limpio"],
    ["índice", "codegraph al día"],
    ["encargo", "sin documento de trabajo en esta rama"],
    ["modelos", "nein/auto · luna · sol · opus por el puente"],
  ];
  rows.forEach(([key, value], k) => s.put(40, 15 + k, [[key.padEnd(10), C.faint], [value, C.muted]]));
  s.put(40, 21, "cuéntame qué necesitas", C.concrete);
  s.put(40, 22, "/nein:models cambia el modelo del encargo", C.faint);
  editor(s, 10, 32, 100, "");
  s.put(10, 36, "enter enviar · / comandos · @ fichero · tab paneles", C.faint);
  s.right(110, 36, [["Codex 5h 23% · sem 40% │ Claude 5h 82% (2h 0m)", C.faint]]);
  return s;
}

function a2(): Screen {
  const s = new Screen(120, 34, "a2");
  columnBase(s, 10, 100);
  working(s, 10, 27, "k", "ejecutando", "6 s · esc interrumpe");
  editor(s, 10, 29, 100, "escribe para redirigir a ein · enter lo encola", true);
  s.put(10, 32, [["encargo 2/4 ", C.muted], ["▸ ", C.yellow], ["T3 partir el aviso en estrecho", C.concrete]]);
  s.right(110, 32, [["sol medium · ctx 38% · Codex 5h 23% · sem 40%", C.faint]]);
  return s;
}

function a3(): Screen {
  const s = new Screen(120, 34, "a3");
  const end = columnBase(s, 10, 100, false);
  s.dim(2, end, C.faint);
  let y = 20;
  s.hline(10, y++, 100);
  y++;
  s.put(10, y++, [["//", C.yellow], [" 001", C.structure], ["  DECISIÓN", C.concrete]]);
  y++;
  s.put(10, y++, QUESTION, C.concrete);
  y++;
  y = options(s, 10, y, 100, 0) + 1;
  s.put(10, y, "j/k mover · enter elegir · esc cancelar", C.faint);
  s.put(10, 32, [["encargo 2/4 ", C.faint], ["T3 partir el aviso en estrecho", C.faint]]);
  s.right(110, 32, [["ein espera tu respuesta", C.muted]]);
  return s;
}

function a4(): Screen {
  const s = new Screen(120, 34, "a4");
  header(s, "modelos");
  s.put(10, 2, [["//", C.yellow], [" 004", C.structure], ["  MODELOS", C.concrete]]);
  s.put(12, 4, [["clase".padEnd(13) + "modelo".padEnd(34) + "esfuerzo".padEnd(12) + "para qué", C.faint]]);
  const rows: [string, string, string, string, boolean][] = [
    ["mecánico", "openai-codex/gpt-6-luna", "high", "documentación, textos, estilos", false],
    ["ordinario", "openai-codex/gpt-6-sol", "medium", "el encargo normal", false],
    ["riesgo", "openai-codex/gpt-6-sol", "high", "datos, permisos, contratos", false],
    ["abierto", "claude-bridge/claude-opus-5-5", "high", "diseño y decisiones", true],
  ];
  rows.forEach(([cls, model, effort, use, pending], k) => {
    const y = 6 + k, focus = k === 3, bg = focus ? { bg: C.focus } : {};
    if (focus) s.band(10, y, 100, C.focus);
    s.put(10, y, [[focus ? "▸ " : "  ", C.yellow, bg], [cls.padEnd(13), focus ? C.concrete : C.muted, focus ? { b: true, bg: C.focus } : {}], [model.padEnd(34), focus ? C.concrete : C.muted, bg], [effort.padEnd(9), focus ? C.concrete : C.muted, bg], [pending ? "•  " : "   ", C.yellow, bg], [use, C.faint, bg]]);
  });
  s.put(12, 11, [["claude".padEnd(13), C.muted], ["solo esfuerzo".padEnd(34), C.faint], ["high", C.muted]]);
  s.put(10, 14, [["//", C.yellow], [" 005", C.structure], ["  CATÁLOGO", C.concrete], ["   28 modelos · filtro: ", C.faint], ["opus", C.concrete], [" ", C.carbon, { bg: C.concrete }]]);
  const catalog: [string, string, string][] = [
    ["claude-bridge/claude-opus-5-5", "suscripción de claude", "5h 82% · se reinicia en 2h 0m"],
    ["claude-bridge/claude-opus-5-5[1m]", "suscripción de claude", "contexto de 1 M"],
    ["claude-bridge/claude-opus-5-1", "suscripción de claude", ""],
  ];
  catalog.forEach(([id, source, note], k) => {
    const y = 16 + k, focus = k === 0, bg = focus ? { bg: C.focus } : {};
    if (focus) s.band(10, y, 100, C.focus);
    s.put(10, y, [[focus ? "▸ " : "  ", C.yellow, bg], [id.padEnd(40), focus ? C.concrete : C.muted, bg], [source.padEnd(26), C.faint, bg], [note, C.faint, bg]]);
  });
  s.put(10, 30, [["• ", C.yellow], ["un cambio sin guardar · nada se escribe hasta guardar", C.muted]]);
  s.put(10, 32, "enter elegir · e esfuerzo · r volver al paquete · s guardar · esc cerrar", C.faint);
  return s;
}

// ---- B · puesto ----------------------------------------------------------------

function rail(s: Screen, x: number, focus: "" | "cambios" = ""): void {
  const w = s.w - x - 2;
  s.vline(x - 3, 2, s.h - 4);
  s.put(x, 2, [["//", C.yellow], [" 001", C.structure], ["  ENCARGO", C.concrete]]);
  let y = para(s, x, 4, w, "el aviso de versión nueva cabe en 80 columnas sin mover el menú", C.muted) + 1;
  const tasks: [State | "todo", string][] = [["done", "T1 reproducir en 80 columnas"], ["done", "T2 test del recorte"], ["run", "T3 partir el aviso"], ["todo", "T4 notas de versión"]];
  for (const [state, title] of tasks) {
    s.put(x, y++, state === "done" ? [["✓ " + title, C.structure]] : state === "run" ? [["▸ ", C.yellow], [title, C.concrete]] : [["  " + title, C.muted]]);
  }
  y++;
  s.put(x, y, [["//", C.yellow], [" 002", C.structure], ["  CAMBIOS", C.concrete]]);
  y += 2;
  const files: [string, string, string][] = [["cmd/n-ein/ui.go", "+9", "−3"], ["cmd/n-ein/ui_test.go", "+14", ""]];
  files.forEach(([path, added, removed], k) => {
    const on = focus === "cambios" && k === 0, bg = on ? { bg: C.focus } : {};
    if (on) s.band(x - 2, y, w + 2, C.focus);
    s.put(x - 2, y, [[on ? "▸ " : "  ", C.yellow, bg], [path.padEnd(w - 9), on ? C.concrete : C.muted, on ? { b: true, bg: C.focus } : {}], [added.padStart(4), C.green, bg], [removed.padStart(4), C.red, bg]]);
    y++;
  });
  y++;
  s.put(x, y, [["//", C.yellow], [" 003", C.structure], ["  SESIÓN", C.concrete]]);
  y += 2;
  s.put(x, y++, [["modelo    ", C.faint], ["sol · medium", C.muted]]);
  s.put(x, y++, [["rama      ", C.faint], ["feat/aviso-80col", C.muted]]);
  y++;
  const meters: [string, number, string][] = [["contexto", 38, ""], ["codex 5h", 23, ""], ["codex sem", 40, ""], ["claude 5h", 82, "2h 0m"]];
  for (const [label, percent, note] of meters) {
    const hot = percent >= 75;
    s.put(x, y, [[label.padEnd(10), C.faint], [`${percent}%`.padStart(4) + " ", hot ? C.concrete : C.muted]]);
    meter(s, x + 15, y, percent, 10, hot ? C.concrete : C.muted);
    if (note) s.put(x + 26, y, note, C.faint);
    y++;
  }
}

function b1(): Screen {
  const s = new Screen(120, 34, "b1");
  header(s, "sesión", "n_ein · preview");
  const x = 2, w = 78;
  let y = userMessage(s, x, 2, w) + 1;
  y = para(s, x, y, w, PLAN) + 1;
  for (const r of RECEIPTS) s.put(x, y++, receipt(...r, w));
  y++;
  para(s, x, y, w, "Con el título partido, la segunda línea lleva «solo programas base» y las teclas bajan a su propia fila cuando no");
  working(s, x, 27, "k", "ejecutando", "6 s · esc interrumpe");
  editor(s, x, 29, w, "escribe para redirigir a ein · enter lo encola", true);
  s.put(x, 32, "tab cambia el foco · / comandos · @ fichero · ctrl+b oculta el carril", C.faint);
  rail(s, 86);
  return s;
}

function b2(): Screen {
  const s = new Screen(120, 34, "b2");
  header(s, "cambios", "n_ein · preview");
  const x = 2, w = 78;
  s.put(x, 2, [["go/cmd/n-ein/ui.go", C.concrete, { b: true }], ["   +9", C.green], [" −3", C.red], ["   1 de 2", C.faint]]);
  diff(s, x, 4, w);
  s.put(x, 22, [["@@ ", C.faint], ["wrapParts · sin cambios, 14 líneas plegadas", C.faint]]);
  working(s, x, 27, "m", "ejecutando", "9 s · el diff se actualiza al terminar la edición");
  s.hline(x, 29, w);
  s.put(x, 30, [["  ", C.faint], ["la conversación sigue debajo · esc vuelve a ella", C.faint]]);
  s.put(x, 32, "j/k fichero · enter abre en $EDITOR · c comenta la línea a ein · esc conversación", C.faint);
  rail(s, 86, "cambios");
  return s;
}

function b3(): Screen {
  const s = new Screen(80, 28, "b3");
  s.put(2, 0, [...wordmark, ["   sesión", C.muted]]);
  s.right(78, 0, [["feat/aviso-80col", C.faint]]);
  const x = 2, w = 76;
  let y = userMessage(s, x, 2, w) + 1;
  for (const r of RECEIPTS.slice(1, 4)) s.put(x, y++, receipt(...r, w));
  s.put(x, y++, receipt("ask", "ejecuta", "git clean -fd go/cmd/n-ein/testdata", "", w));
  s.dim(2, y - 2, C.faint);
  y++;
  s.hline(x, y++, w);
  y++;
  s.put(x, y++, [["//", C.yellow], [" 001", C.structure], ["  COMANDO DESTRUCTIVO", C.concrete]]);
  y++;
  s.put(x, y++, [["borra ficheros sin seguimiento", C.red]]);
  s.put(x, y++, [["git clean -fd go/cmd/n-ein/testdata", C.concrete, { b: true }]]);
  y++;
  y = options(s, x, y, w, 0, [["no ejecutar", "ein busca otra forma"], ["ejecutar", "solo esta vez"]], 18) + 1;
  s.put(x, y, "j/k mover · enter elegir · esc no ejecutar", C.faint);
  s.put(x, 26, [["2/4 ", C.muted], ["▸ ", C.yellow], ["T3 partir el aviso", C.muted], ["  ·  2 cambios  ·  sol medium  ·  ctx 38%", C.faint]]);
  return s;
}

// ---- C · tablero ---------------------------------------------------------------

function board(s: Screen, state: string, note: Sp[], done = "2/4"): void {
  tiles(s, 2, 1, "n_ein", brandColor);
  const fields: [string, string, number][] = [["encargo", `aviso en 80 columnas · ${done}`, 25], ["modelo", "sol · medium", 56], ["contexto", "38%", 73]];
  for (const [label, value, x] of fields) { s.put(x, 1, label, C.faint); s.put(x, 2, value, C.muted); }
  s.put(25, 3, note);
  const x0 = s.w - 2 - state.length * 4 + 1;
  tiles(s, x0, 1, state, () => C.concrete);
  s.hline(2, 5, s.w - 4);
}

type Step = [time: string, state: State | "you" | "ein", label: string, text: string];
const THREAD: Step[] = [
  ["12:04", "you", "tú", "el aviso de versión nueva se sale en 80…"],
  ["12:04", "ein", "ein", "el aviso se compone en renderHome como…"],
  ["12:05", "done", "explora", "renderHome wrapParts header"],
  ["12:05", "done", "lee", "ui.go:326-420"],
  ["12:06", "done", "edita", "ui.go · +9 −3"],
  ["12:06", "done", "edita", "ui_test.go · +14"],
];

function thread(s: Screen, steps: Step[], selected: number, y0 = 9): void {
  s.put(2, 7, [["//", C.yellow], [" 001", C.structure], ["  HILO", C.concrete]]);
  s.vline(52, 7, s.h - 11);
  steps.forEach(([time, state, label, text], k) => {
    const y = y0 + k, focus = k === selected, bg = focus ? { bg: C.focus } : {};
    if (focus) s.band(2, y, 48, C.focus);
    const glyph: Sp = state === "done" ? ["✓ ", C.green, bg] : state === "run" ? ["▸ ", C.yellow, bg] : state === "ask" ? ["? ", C.yellow, bg] : state === "fail" ? ["× ", C.red, bg] : ["  ", C.faint, bg];
    const speaker = state === "you" || state === "ein";
    s.put(2, y, [[time + "  ", C.faint, bg], glyph, [label.padEnd(9), speaker ? C.concrete : C.muted, focus ? { b: true, bg: C.focus } : speaker ? { b: true } : {}], [clip(text, 30), focus ? C.concrete : C.muted, bg]]);
  });
}

function c1(): Screen {
  const s = new Screen(120, 34, "c1");
  board(s, "ejecuta", [["go test ./cmd/n-ein/ · 6 s", C.faint]]);
  thread(s, [...THREAD, ["12:07", "run", "ejecuta", "go test ./cmd/n-ein/ -run TestHome"]], 6);
  const x = 55, w = 63;
  s.put(x, 7, [["//", C.yellow], [" 002", C.structure], ["  EJECUTA", C.concrete], ["   en curso · 6 s", C.faint]]);
  s.put(x, 9, [["$ ", C.faint], ["go test ./cmd/n-ein/ -run TestHome -v", C.concrete]]);
  const out = ["=== RUN   TestHomeUpdateNotice", "--- PASS: TestHomeUpdateNotice (0.00s)", "=== RUN   TestHomeUpdateNoticeNarrow", "--- PASS: TestHomeUpdateNoticeNarrow (0.00s)", "=== RUN   TestHomeUpdateNoticeKeepsMenuRow", "--- PASS: TestHomeUpdateNoticeKeepsMenuRow (0.00s)", "=== RUN   TestHomeBlinkReservesRow"];
  out.forEach((line, k) => s.put(x, 11 + k, clip(line, w), line.startsWith("---") ? C.muted : C.think));
  s.put(x, 11 + out.length, " ", C.carbon, { bg: C.muted });
  editor(s, 2, 29, 116, "escribe para redirigir a ein · enter lo encola", true);
  s.put(2, 32, "j/k paso · enter amplía · g va al último · tab editor · esc interrumpe", C.faint);
  s.right(118, 32, [["Codex 5h 23% · sem 40%", C.faint]]);
  return s;
}

function c2(): Screen {
  const s = new Screen(120, 34, "c2");
  board(s, "listo", [["commit a3f9c21 · queda T4", C.faint]], "3/4");
  const steps: Step[] = [...THREAD, ["12:07", "done", "ejecuta", "go test ./cmd/n-ein/ · ok"], ["12:08", "done", "ejecuta", "scripts/check.sh · ok"], ["12:09", "done", "ejecuta", "git commit · a3f9c21"], ["12:09", "ein", "ein", "el aviso cabe en 80 columnas"]];
  thread(s, steps, 9);
  const x = 55, w = 63;
  s.put(x, 7, [["//", C.yellow], [" 002", C.structure], ["  EIN", C.concrete], ["   12:09 · sol medium · 5 min", C.faint]]);
  let y = para(s, x, 9, w, "El aviso cabe en 80 columnas y el menú no se mueve.") + 1;
  const bullets = ["el título y las teclas se parten con `wrapParts`, igual que la línea de lo que trae", "la fila del parpadeo queda reservada aunque el aviso esté apagado", "test nuevo: `TestHomeUpdateNoticeNarrow` falla si el título vuelve a recortarse"];
  for (const item of bullets) {
    const lines = wrap(md(item), w - 2);
    lines.forEach((line, k) => s.put(x, y++, [[k === 0 ? "· " : "  ", C.yellow], ...line]));
  }
  y++;
  s.put(x, y++, [["comprobado", C.muted]]);
  s.band(x, y, w, C.tileCard); s.put(x, y++, [[" go test ./cmd/n-ein/".padEnd(44), C.concrete, { bg: C.tileCard }], ["ok   0.41s".padEnd(w - 44), C.green, { bg: C.tileCard }]]);
  s.band(x, y, w, C.tileCard); s.put(x, y++, [[" scripts/check.sh".padEnd(44), C.concrete, { bg: C.tileCard }], ["ok   38 s".padEnd(w - 44), C.green, { bg: C.tileCard }]]);
  y++;
  y = para(s, x, y, w, "Commit `a3f9c21` en `feat/aviso-80col`. Queda pendiente T4, las notas de versión.", C.concrete);
  editor(s, 2, 29, 116, "");
  s.put(2, 32, "j/k paso · enter amplía · y copia la respuesta · tab editor", C.faint);
  s.right(118, 32, [["Codex 5h 24% · sem 40%", C.faint]]);
  return s;
}

function c3(): Screen {
  const s = new Screen(120, 34, "c3");
  board(s, "espera", [["▲ ", C.yellow], ["ein espera tu respuesta", C.concrete]]);
  thread(s, [...THREAD.slice(0, 5), ["12:06", "ask", "pregunta", "¿la segunda línea parpadea…"]], 5);
  const x = 55, w = 63;
  s.put(x, 7, [["//", C.yellow], [" 002", C.structure], ["  DECISIÓN", C.concrete]]);
  s.put(x, 9, QUESTION, C.concrete);
  let y = 11;
  OPTIONS.forEach(([label, note], k) => {
    const focus = k === 0, bg = focus ? { bg: C.focus } : {};
    if (focus) { s.band(x, y, w, C.focus); if (note) s.band(x, y + 1, w, C.focus); }
    s.put(x, y++, [[focus ? "▸ " : "  ", C.yellow, bg], [label, focus ? C.concrete : C.muted, focus ? { b: true, bg: C.focus } : {}]]);
    if (note) s.put(x, y++, [["  " + note, C.faint, bg]]);
    y++;
  });
  s.put(x, y, "j/k mover · enter elegir · esc cancelar", C.faint);
  s.hline(2, 29, 116);
  s.put(2, 30, [["▸ ", C.structure], ["el editor vuelve cuando respondas", C.faint]]);
  s.put(2, 32, "tab vuelve al hilo sin responder", C.faint);
  s.right(118, 32, [["Codex 5h 23% · sem 40%", C.faint]]);
  return s;
}

// ---- HTML ----------------------------------------------------------------------

const DRAWN: Record<string, string> = { "─": "hl", "━": "hh", "│": "vl", "▏": "lb", "▀": "tb", "▄": "bb", "█": "fb" };
const esc = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const css = (cell: Cell): string => [cell.fg !== C.concrete ? `color:${cell.fg}` : "", cell.bg ? `background-color:${cell.bg}` : "", cell.b ? "font-weight:700" : ""].filter(Boolean).join(";");

function rowHtml(row: Cell[]): string {
  let last = row.length - 1;
  while (last >= 0 && row[last].ch === " " && !row[last].bg) last--;
  let out = "", run = "", runStyle = "";
  const flush = (): void => { if (run) out += runStyle ? `<span style="${runStyle}">${esc(run)}</span>` : esc(run); run = ""; };
  for (let k = 0; k <= last; k++) {
    const cell = row[k], style = css(cell), drawn = DRAWN[cell.ch];
    if (drawn || (cell.ch.codePointAt(0) ?? 0) >= 0x250) {
      flush();
      out += `<i${drawn ? ` class="${drawn}"` : ""}${style ? ` style="${style}"` : ""}>${drawn ? " " : esc(cell.ch)}</i>`;
      continue;
    }
    if (style !== runStyle) { flush(); runStyle = style; }
    run += cell.ch;
  }
  flush();
  return `<div class="r">${out || " "}</div>`;
}

type Frame = { id: string; title: string; say: string; screen: Screen; ready: string; build: string; channel?: string };
type Variant = { file: string; key: string; name: string; premise: string; cost: string; frames: Frame[] };

const STYLE = `
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:${C.carbon};color:${C.concrete};font:14px/1.55 "SF Mono",ui-monospace,Menlo,"Cascadia Mono",Consolas,"DejaVu Sans Mono",monospace}
main{max-width:1180px;margin:0 auto;padding:32px 20px 80px}
h1{font-size:15px;font-weight:400;margin:0 0 20px;color:${C.muted}}
h1 b{color:${C.concrete};font-weight:400}h1 em,h2 em{color:${C.yellow};font-style:normal}
.lead{max-width:76ch;color:${C.muted};margin:0 0 6px}.lead b{color:${C.concrete};font-weight:400}
section{margin-top:56px}
h2{font-size:14px;font-weight:400;margin:0 0 6px;letter-spacing:.02em}h2 span{color:${C.structure}}
.say{max-width:76ch;color:${C.muted};margin:0 0 16px}
.wrap{overflow-x:auto}
.term{--lh:1.5em;width:fit-content;border:1px solid ${C.structure};font-size:min(13px,calc((100vw - 44px)/(var(--cols)*.605)))}
.bar{padding:3px 1ch;color:${C.faint};border-bottom:1px solid ${C.tileHigh};font-size:.85em}
.scr{width:calc(var(--cols)*1ch);padding:0;background:${C.carbon}}
.r{height:var(--lh);line-height:var(--lh);white-space:pre;overflow:hidden}
.r span,.r i{display:inline-block;height:var(--lh);vertical-align:top;font-style:normal}
.r i{width:1ch;text-align:center;background-repeat:no-repeat;background-image:none}
.hl,.hh,.vl,.lb,.tb,.bb,.fb{background-image:linear-gradient(currentColor,currentColor)!important}
.hl{background-size:100% 1px;background-position:0 50%}.hh{background-size:100% 2px;background-position:0 50%}
.vl{background-size:1px 100%;background-position:50% 0}.lb{background-size:2px 100%;background-position:0 0}
.tb{background-size:100% 50%;background-position:0 0}.bb{background-size:100% 50%;background-position:0 100%}.fb{background-size:100% 100%}
dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 2ch;margin:14px 0 0;max-width:100ch;font-size:13px}
dt{color:${C.faint}}dd{margin:0;color:${C.muted}}dd code{color:${C.concrete};font:inherit}
@media(max-width:560px){dl{grid-template-columns:1fr}dd{margin-bottom:8px}}
`;

function pageHtml(v: Variant): string {
  const frames = v.frames.map((f, k) => `
<section id="${f.id}">
<h2><em>//</em> <span>${String(k + 1).padStart(3, "0")}</span>  ${esc(f.title)}</h2>
<p class="say">${esc(f.say)}</p>
<div class="wrap"><div class="term" style="--cols:${f.screen.w}" role="img" aria-label="Maqueta de terminal: ${esc(f.title)}">
<div class="bar">nein · ${f.screen.w} × ${f.screen.h}</div>
<div class="scr">${f.screen.cells.map(rowHtml).join("")}</div>
</div></div>
<dl>
<dt>ya llega por RPC</dt><dd>${f.ready}</dd>
<dt>se escribe en Go</dt><dd>${f.build}</dd>${f.channel ? `\n<dt>pide canal propio</dt><dd>${f.channel}</dd>` : ""}
</dl>
</section>`).join("\n");
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>n_ein · TUI en Go · ${v.key} ${v.name}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1><b>n<em>_</em>ein</b>   tui en go · variante ${v.key} · <b>${esc(v.name)}</b></h1>
<p class="lead"><b>En qué se distingue.</b> ${esc(v.premise)}</p>
<p class="lead"><b>Qué cuesta.</b> ${esc(v.cost)}</p>
<p class="lead">Maqueta en HTML de una rejilla de celdas: cada pantalla usa solo carácter, color, fondo y negrita, que es lo que Bubble Tea pinta. Contenido de ejemplo.</p>
${frames}
</main>
</body>
</html>
`;
}

const variants: Variant[] = [
  {
    file: "01-columna.html", key: "A", name: "columna",
    premise: "Una sola columna centrada. La conversación ocupa toda la pantalla; el encargo y la sesión caben en una línea al pie y los paneles toman la pantalla entera cuando se piden.",
    cost: "La más barata de construir y la más parecida a Pi hoy. Lo que no es conversación queda detrás de una tecla.",
    frames: [
      { id: "a-inicio", title: "INICIO", say: "La marca abre la sesión y debajo entra el estado, como el banner actual.", screen: a1(), ready: "modelos (<code>get_available_models</code>), cuota (<code>setStatus nein-usage</code>)", build: "Panel de marca (ya existe en <code>go/internal/brand</code>), editor de entrada, estado de rama e índice leídos desde Go" },
      { id: "a-trabajando", title: "TRABAJANDO", say: "Recibos de una línea, texto en streaming y la pala como indicador de trabajo.", screen: a2(), ready: "texto (<code>message_update</code>), recibos (<code>tool_execution_start/end</code>), cuota, cola de mensajes (<code>queue_update</code>)", build: "markdown en streaming, gramática de recibos (hoy en TypeScript, <code>receipt-core.ts</code>), línea del encargo leída del documento de trabajo", channel: "el modo de actividad: <code>setWorkingMessage</code> no cruza por RPC" },
      { id: "a-decision", title: "DECISIÓN", say: "La pregunta ocupa el sitio del editor y lo anterior se apaga. Sin recuadro flotante.", screen: a3(), ready: "<code>nein_ask</code> llega como <code>extension_ui_request</code> de tipo <code>select</code> e <code>input</code>", build: "el bloque de opciones y el apagado del resto" },
      { id: "a-modelos", title: "MODELOS", say: "El panel toma la pantalla, con la tabla de clases y el catálogo filtrable.", screen: a4(), ready: "catálogo (<code>get_available_models</code>), cambio de modelo (<code>set_model</code>, <code>set_thinking_level</code>)", build: "el panel entero: hoy usa <code>ctx.ui.custom()</code>, que en RPC devuelve <code>undefined</code>", channel: "leer y guardar las clases del enrutador (mecánico, ordinario, riesgo, abierto)" },
    ],
  },
  {
    file: "02-puesto.html", key: "B", name: "puesto",
    premise: "Dos columnas fijas: la conversación a la izquierda y un carril a la derecha con el encargo, los cambios y la sesión siempre a la vista. El carril también se navega: abrir un cambio pone su diff en la columna principal.",
    cost: "Quita 40 columnas a la conversación y obliga a mantener el carril al día. En terminales estrechos el carril se pliega a una línea.",
    frames: [
      { id: "b-trabajando", title: "TRABAJANDO", say: "El carril responde sin preguntar a «por dónde va», «qué ha tocado» y «cuánto queda».", screen: b1(), ready: "texto, recibos y cuota, como en A; contexto (<code>get_session_stats</code>)", build: "carril con tres secciones, medidores, tareas leídas del documento de trabajo, cambios leídos de Git desde Go" },
      { id: "b-cambios", title: "CAMBIOS", say: "Con el foco en el carril, el diff sustituye a la conversación sin cerrar la sesión.", screen: b2(), ready: "nada específico: el diff sale de Git", build: "vista de diff (el revisor en Go ya pinta diffs, <code>go/internal/reviewer/render.go</code>), foco entre columnas, comentar una línea como mensaje a Ein (<code>steer</code>)" },
      { id: "b-estrecho", title: "ESTRECHO · COMANDO DESTRUCTIVO", say: "A 80 columnas el carril se pliega a una línea al pie. La guarda pregunta en el sitio del editor.", screen: b3(), ready: "la guarda llega como <code>extension_ui_request</code> de tipo <code>confirm</code>", build: "maquetación adaptable por ancho, bloque de confirmación" },
    ],
  },
  {
    file: "03-tablero.html", key: "C", name: "tablero",
    premise: "Lista y detalle, como el revisor. Arriba, un tablero de estación con el estado en palas; a la izquierda el hilo de la sesión paso a paso; a la derecha, el paso elegido entero: la salida de un comando, un diff o la respuesta.",
    cost: "La más propia y la más cara. Deja de parecer un chat: leer una respuesta larga pide elegirla, y el hilo necesita resumir cada turno en una línea.",
    frames: [
      { id: "c-trabajando", title: "TRABAJANDO", say: "El paso en curso está elegido y su salida corre a la derecha. Las palas dicen qué hace Ein.", screen: c1(), ready: "salida parcial de herramientas (<code>tool_execution_update</code>), recibos, cuota", build: "tablero con palas de estado, hilo navegable, panel de detalle por tipo de paso", channel: "el modo de actividad para las palas" },
      { id: "c-respuesta", title: "RESPUESTA", say: "Al terminar, el hilo queda como registro del encargo y la respuesta se lee completa.", screen: c2(), ready: "mensaje final (<code>message_end</code>), fin real del turno (<code>agent_settled</code>)", build: "markdown con listas y bloques, resumen de una línea por turno" },
      { id: "c-decision", title: "DECISIÓN", say: "La pregunta es un paso más del hilo; el tablero avisa de que Ein espera.", screen: c3(), ready: "<code>extension_ui_request</code> de tipo <code>select</code> e <code>input</code>", build: "opciones en el panel de detalle, aviso en el tablero" },
    ],
  },
];

// ---- terminal y página publicada -------------------------------------------------

const rgb = (hex: string): string => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)).join(";");

/** La pantalla con color real, para verla en el propio terminal. */
function ansi(s: Screen): string {
  return s.cells.map((row) => {
    let out = "", last = "";
    for (const cell of row) {
      const style = `\x1b[0;${cell.b ? "1;" : ""}38;2;${rgb(cell.fg)}${cell.bg ? `;48;2;${rgb(cell.bg)}` : ""}m`;
      if (style !== last) { out += style; last = style; }
      out += cell.ch;
    }
    return out + "\x1b[0m";
  }).join("\n");
}

/** Una sola página con las tres variantes, sin <html> ni <body>: la envuelve quien la publica. */
function artifactHtml(): string {
  const nav = variants.map((v) => `<a href="#${v.key}">${v.key} · ${v.name}</a>`).join("");
  const body = variants.map((v) => {
    const frames = v.frames.map((f, k) => `
<section id="${f.id}">
<h3><em>//</em> <span>${String(k + 1).padStart(3, "0")}</span>  ${esc(f.title)}</h3>
<p class="say">${esc(f.say)}</p>
<div class="wrap"><div class="term" style="--cols:${f.screen.w}" role="img" aria-label="Maqueta de terminal: ${v.name}, ${esc(f.title)}">
<div class="bar">nein · ${f.screen.w} × ${f.screen.h}</div>
<div class="scr">${f.screen.cells.map(rowHtml).join("")}</div>
</div></div>
<dl>
<dt>ya llega por RPC</dt><dd>${f.ready}</dd>
<dt>se escribe en Go</dt><dd>${f.build}</dd>${f.channel ? `\n<dt>pide canal propio</dt><dd>${f.channel}</dd>` : ""}
</dl>
</section>`).join("\n");
    return `
<article id="${v.key}">
<h2>variante ${v.key} · <b>${esc(v.name)}</b></h2>
<p class="lead"><b>En qué se distingue.</b> ${esc(v.premise)}</p>
<p class="lead"><b>Qué cuesta.</b> ${esc(v.cost)}</p>
${frames}
</article>`;
  }).join("\n");
  const extra = `
:root{color-scheme:dark}
body{padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px))}
main{padding:32px 0 80px}
nav{display:flex;flex-wrap:wrap;gap:8px 3ch;margin:18px 0 0}
nav a{color:${C.concrete};text-decoration:none;border-bottom:1px solid ${C.structure};padding-bottom:2px}
nav a:hover,nav a:focus-visible{border-color:${C.yellow};outline:none}
article{margin-top:72px;border-top:1px solid ${C.structure};padding-top:28px}
h2{font-size:15px;font-weight:400;color:${C.muted};margin:0 0 14px}h2 b{color:${C.concrete};font-weight:400}
h3{font-size:14px;font-weight:400;margin:0 0 6px;letter-spacing:.02em}h3 span{color:${C.structure}}h3 em{color:${C.yellow};font-style:normal}
.term{font-size:max(6.5px,min(13px,calc((100vw - 34px)/(var(--cols)*.605))))}
`;
  return `<title>TUI de n_ein en Go</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>${STYLE}${extra}</style>
<main>
<h1><b>n<em>_</em>ein</b>   tui en go · tres direcciones</h1>
<p class="lead">Cómo se vería una interfaz propia en Go y Bubble Tea con Pi como motor. Cada pantalla es una rejilla de celdas que solo usa carácter, color, fondo y negrita, que es lo que Bubble Tea pinta. El contenido es de ejemplo.</p>
<nav aria-label="Variantes">${nav}</nav>
${body}
</main>
`;
}

const here = import.meta.dir;
const args = process.argv.slice(2);
const mode = args[0] ?? "";
if (mode === "--texto" || mode === "--ansi") {
  const only = (args[1] ?? "").toLowerCase();
  for (const v of variants) for (const f of v.frames) {
    if (only && only !== v.key.toLowerCase() && only !== f.id) continue;
    console.log(`\n${v.key} · ${v.name} · ${f.title} (${f.screen.w}×${f.screen.h}) · ${f.id}\n`);
    console.log(mode === "--ansi" ? ansi(f.screen) : f.screen.cells.map((row) => row.map((c) => c.ch).join("").trimEnd()).join("\n"));
  }
} else if (mode === "--pagina") {
  await Bun.write(args[1], artifactHtml());
  console.log(args[1]);
} else {
  for (const v of variants) await Bun.write(join(here, v.file), pageHtml(v));
  console.log(variants.map((v) => v.file).join(" "));
}
if (warnings.length) { console.error(warnings.join("\n")); process.exit(1); }
