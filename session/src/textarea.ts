// =============================================================================
// [UI] ENTRADA DE VARIAS LÍNEAS
// El texto que se escribe, el cursor y sus teclas de edición. Parte las líneas
// por palabras al ancho que se le dé y enseña una ventana de pocas filas que
// sigue al cursor. No sabe de encargos: eso es de editor.ts.
// =============================================================================
import { width as cells } from "./text.ts";

type Line = string[];
type Row = { line: number; from: number; chars: Line };
/** `top` es cuántas filas quedan fuera por arriba. */
export type Shown = { rows: string[]; top: number; cursor: { row: number; column: number } };

const clusters = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const split = (text: string): Line => [...clusters.segment(text)].map(({ segment }) => segment);
const blank = (char: string | undefined): boolean => char !== undefined && /^\s/.test(char);
const size = (chars: Line): number => chars.reduce((sum, char) => sum + cells(char), 0);

// La última fila lleva siempre sitio para el cursor: si el texto llena la línea, abre otra.
function wrapLine(line: Line, room: number): Line[] {
  const rows: Line[] = [[]];
  let word: Line = [];
  const last = (): Line => rows[rows.length - 1]!;
  for (const char of line) {
    if (blank(char)) {
      if (size(last()) + size(word) + 1 > room) rows.push([]);
      last().push(...word, char);
      word = [];
      continue;
    }
    word.push(char);
    if (size(word) + cells(char) > room) {
      if (last().length > 0) rows.push([]);
      last().push(...word);
      word = [];
    }
  }
  if (size(last()) + size(word) >= room) rows.push(word);
  else last().push(...word);
  return rows;
}

export class Textarea {
  private lines: Line[] = [[]];
  private line = 0;
  private column = 0;
  private room = 80;
  private top = 0;
  /** La columna a la que se quiere volver al pasar por filas más cortas. */
  private wanted: number | undefined;

  constructor(private readonly maxRows: number, private readonly limit: number) {}

  get value(): string {
    return this.lines.map((line) => line.join("")).join("\n");
  }

  /** Lo escrito en la línea del cursor, hasta él. */
  get before(): string {
    return this.current().slice(0, this.column).join("");
  }

  set(text: string): void {
    this.lines = [[]];
    this.line = this.column = this.top = 0;
    this.wanted = undefined;
    this.insert(text);
  }

  toEnd(): void {
    this.line = this.lines.length - 1;
    this.move(this.current().length);
  }

  insert(text: string): void {
    const free = this.limit - [...this.value].length;
    if (free <= 0) return;
    const parts = [...text.replaceAll("\t", "    ")].slice(0, free).join("").split("\n").map(split);
    const line = this.current();
    const tail = line.splice(this.column);
    line.push(...(parts[0] ?? []));
    if (parts.length > 1) this.lines.splice(this.line + 1, 0, ...parts.slice(1));
    this.line += parts.length - 1;
    const end = this.current().length;
    this.current().push(...tail);
    this.move(end);
    this.follow();
  }

  /** Cambia las `count` letras anteriores al cursor por `text`. */
  replaceBefore(count: number, text: string): void {
    this.current().splice(this.column - count, count);
    this.move(this.column - count);
    this.insert(text);
  }

  resize(width: number): void {
    this.room = Math.max(1, width);
    this.follow();
  }

  /** Si el cursor está en la primera o en la última fila a la vista del texto. */
  get edges(): { first: boolean; last: boolean } {
    const { index, rows } = this.locate();
    return { first: index === 0, last: index === rows.length - 1 };
  }

  view(): Shown {
    this.follow();
    const { rows, index, column } = this.locate();
    return {
      rows: rows.slice(this.top, this.top + this.maxRows).map((row) => row.chars.join("")),
      top: this.top,
      cursor: { row: index - this.top, column },
    };
  }

  /** Atiende una tecla de edición; dice si lo era. */
  key(name: string, text: string): boolean {
    const line = this.current();
    switch (name) {
      case "alt+enter": case "shift+enter": case "ctrl+j":
        this.insert("\n");
        break;
      case "backspace": case "ctrl+h":
        if (this.column > 0) { line.splice(this.column - 1, 1); this.move(this.column - 1); } else this.joinAbove();
        break;
      case "delete": case "ctrl+d":
        if (this.column < line.length) line.splice(this.column, 1); else this.joinBelow();
        break;
      case "alt+backspace": case "ctrl+w": case "ctrl+backspace": {
        if (this.column === 0) { this.joinAbove(); break; }
        const from = this.wordStart();
        line.splice(from, this.column - from);
        this.move(from);
        break;
      }
      case "alt+delete": case "alt+d": case "ctrl+delete":
        if (this.column >= line.length) this.joinBelow();
        else line.splice(this.column, this.wordEnd() - this.column);
        break;
      case "ctrl+k":
        if (this.column >= line.length) this.joinBelow(); else line.splice(this.column);
        break;
      case "ctrl+u":
        if (this.column === 0) this.joinAbove(); else { line.splice(0, this.column); this.move(0); }
        break;
      case "ctrl+a": this.move(0); break;
      case "ctrl+e": this.move(line.length); break;
      case "ctrl+home": case "alt+<": this.line = 0; this.move(0); break;
      case "ctrl+end": case "alt+>": this.toEnd(); break;
      case "left":
        if (this.column > 0) this.move(this.column - 1);
        else if (this.line > 0) { this.line--; this.move(this.current().length); }
        break;
      case "right":
        if (this.column < line.length) this.move(this.column + 1);
        else if (this.line < this.lines.length - 1) { this.line++; this.move(0); }
        break;
      case "alt+left": case "ctrl+left": case "alt+b":
        if (this.column === 0 && this.line > 0) { this.line--; this.move(this.current().length); }
        this.move(this.wordStart());
        break;
      case "alt+right": case "ctrl+right": case "alt+f":
        if (this.column >= line.length && this.line < this.lines.length - 1) { this.line++; this.move(0); }
        this.move(this.wordEnd());
        break;
      case "up": this.jump(-1); break;
      case "down": this.jump(1); break;
      default:
        if (!text) return false;
        this.insert(text);
        return true;
    }
    this.follow();
    return true;
  }

  private current(): Line {
    return this.lines[this.line]!;
  }

  private move(column: number): void {
    this.column = Math.max(0, Math.min(column, this.current().length));
    this.wanted = undefined;
  }

  private joinAbove(): void {
    if (this.line === 0) return;
    const [line = []] = this.lines.splice(this.line, 1);
    this.line--;
    const end = this.current().length;
    this.current().push(...line);
    this.move(end);
  }

  private joinBelow(): void {
    if (this.line >= this.lines.length - 1) return;
    const [line = []] = this.lines.splice(this.line + 1, 1);
    this.current().push(...line);
  }

  private wordStart(): number {
    const line = this.current();
    let at = this.column;
    while (at > 0 && blank(line[at - 1])) at--;
    while (at > 0 && !blank(line[at - 1])) at--;
    return at;
  }

  private wordEnd(): number {
    const line = this.current();
    let at = this.column;
    while (at < line.length && blank(line[at])) at++;
    while (at < line.length && !blank(line[at])) at++;
    return at;
  }

  private rows(): Row[] {
    return this.lines.flatMap((chars, line) => {
      let from = 0;
      return wrapLine(chars, this.room).map((row) => {
        const start = from;
        from += row.length;
        return { line, from: start, chars: row };
      });
    });
  }

  private locate(): { rows: Row[]; index: number; column: number } {
    const rows = this.rows();
    // Al final de una fila partida el cursor está ya al principio de la siguiente.
    const index = rows.findLastIndex((row) => row.line === this.line && row.from <= this.column);
    const row = rows[index]!;
    return { rows, index, column: size(row.chars.slice(0, this.column - row.from)) };
  }

  private jump(step: number): void {
    const { rows, index, column } = this.locate();
    const target = rows[index + step];
    if (!target) return;
    const wanted = this.wanted ?? column;
    let at = 0;
    for (let used = 0; at < target.chars.length; at++) {
      used += cells(target.chars[at]!);
      if (used > wanted) break;
    }
    // Una fila que sigue en otra no admite el cursor en su final: ahí ya es la siguiente.
    if (rows[index + step + 1]?.line === target.line) at = Math.min(at, target.chars.length - 1);
    this.line = target.line;
    this.move(target.from + at);
    this.wanted = wanted;
  }

  private follow(): void {
    const { rows, index } = this.locate();
    this.top = Math.max(0, Math.min(this.top, rows.length - this.maxRows));
    if (index < this.top) this.top = index;
    else if (index >= this.top + this.maxRows) this.top = index - this.maxRows + 1;
  }
}
