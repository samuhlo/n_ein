// =============================================================================
// [UI] LA TERMINAL
// Lleva pantallas a la terminal, escribiendo solo las filas que cambian, y
// traduce lo que llega de ella: teclas, pegado, ratón y foco. El modo crudo y
// los protocolos de teclado son los de Pi, probados en muchas terminales.
// =============================================================================
import type { Terminal } from "@earendil-works/pi-tui";
import { kit } from "./kit.ts";
import { C } from "./paint.ts";
import type { Screen } from "./screen.ts";
import type { Key } from "./session.ts";
import { clean } from "./text.ts";

export type Input = {
  key(key: Key): void;
  paste(text: string): void;
  wheel(x: number, step: number): void;
  mouse(action: "press" | "drag" | "release", x: number, y: number): void;
  focused(on: boolean): void;
  resize(width: number, height: number): void;
};

const MOUSE = "\x1b[?1002h\x1b[?1006h", NO_MOUSE = "\x1b[?1002l\x1b[?1006l";
// Pantalla alterna, sin saltos automáticos y avisando del foco. El fondo y el cursor son los de la marca.
const ENTER = "\x1b[?1049h\x1b[?7l\x1b[?1004h\x1b[2J";
const LEAVE = "\x1b[0m\x1b[?1004l\x1b[?7h\x1b[?25h\x1b[?1049l";
const TINT = `\x1b]11;${C.carbon}\x07\x1b]12;${C.concrete}\x07\x1b[2 q`, NO_TINT = "\x1b]111\x07\x1b]112\x07\x1b[0 q";

const NAMES: Record<string, string> = { escape: "esc", pageUp: "pgup", pageDown: "pgdown" };

/** El nombre y el texto de una tecla, o nada si es otra cosa que manda la terminal. */
export function keyOf(data: string): Key | undefined {
  if (kit.isKeyRelease(data)) return undefined;
  // En una terminal sin el protocolo de Kitty, ctrl+j es un salto de línea y no se distingue de otra forma.
  if (data === "\n") return { name: "ctrl+j", text: "" };
  // Pi lee alt+p como alt+arriba, por costumbre de otras consolas: aquí es la tecla de los permisos.
  if (/^\x1b[a-z]$/.test(data)) return { name: `alt+${data[1]}`, text: "" };
  const typed = kit.decodePrintableKey(data) ?? (/[\x00-\x1f\x7f]/.test(data) ? "" : clean(data));
  const id = kit.parseKey(data) ?? "";
  if (typed && !/^(ctrl|alt|super)\+/.test(id)) return { name: typed === " " ? "space" : typed, text: typed };
  return id ? { name: id.replace(/[A-Za-z]+$/, (key) => NAMES[key] ?? key), text: "" } : undefined;
}

export class Display {
  private painted: string[] = [];
  private title = "";
  private on = false;
  private pointer = "";
  private readonly restore = (): void => { if (this.on) this.terminal.restoreOnExit?.("", this.leaving()); };

  constructor(private readonly terminal: Terminal, private readonly input: Input, private readonly options: { mouse: boolean; color: boolean }) {}

  start(): void {
    this.on = true;
    this.painted = [];
    this.pointer = "";
    // BLINDAJE -> Una salida que no pase por stop() no puede dejar la terminal tomada.
    process.on("exit", this.restore);
    this.terminal.write(ENTER + (this.options.color ? TINT : "") + (this.options.mouse ? MOUSE : ""));
    this.terminal.start((data) => this.receive(data), () => this.resized());
    this.resized();
  }

  async stop(): Promise<void> {
    if (!this.on) return;
    // Lo que se suelta al salir no puede llegar a la consola: por SSH tarda.
    await this.terminal.drainInput(1_000);
    this.on = false;
    process.off("exit", this.restore);
    if (this.title) this.terminal.setTitle("");
    this.title = "";
    this.terminal.write(this.leaving());
    this.terminal.stop();
  }

  private leaving(): string {
    return (this.options.mouse ? NO_MOUSE : "") + (this.options.color ? NO_TINT : "") + LEAVE;
  }

  private resized(): void {
    this.painted = [];
    this.input.resize(this.terminal.columns, this.terminal.rows);
  }

  paint({ lines, cursor }: Screen, title: string): void {
    if (!this.on) return;
    let out = "";
    lines.forEach((line, row) => { if (line !== this.painted[row]) out += `\x1b[${row + 1};1H${line}\x1b[0m\x1b[K`; });
    this.painted = lines;
    const pointer = cursor ? `\x1b[${cursor.row + 1};${cursor.column + 1}H\x1b[?25h` : "\x1b[?25l";
    // Escribir mueve el cursor: se devuelve a su sitio aunque no haya cambiado. Todo llega como un fotograma.
    if (out || pointer !== this.pointer) this.terminal.write(`\x1b[?2026h\x1b[?25l${out}${pointer}\x1b[?2026l`);
    this.pointer = pointer;
    if (title !== this.title) this.terminal.setTitle(title);
    this.title = title;
  }

  /** Copia por la terminal (OSC 52): es el portapapeles que llega a quien mira, también por SSH. */
  copy(text: string): void {
    this.terminal.write(`\x1b]52;c;${Buffer.from(text).toString("base64")}\x07`);
  }

  notify(text: string): void {
    this.terminal.write(`\x1b]9;${clean(text).replaceAll("\n", " ")}\x07`);
  }

  private receive(data: string): void {
    if (data === "\x1b[I" || data === "\x1b[O") return this.input.focused(data === "\x1b[I");
    if (data.startsWith("\x1b[200~")) return this.input.paste(data.slice(6).replace(/\x1b\[201~$/, ""));
    const mouse = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])$/.exec(data);
    if (mouse) return this.pointed(Number(mouse[1]), Number(mouse[2]) - 1, Number(mouse[3]) - 1, mouse[4] === "m");
    const key = keyOf(data);
    if (key) this.input.key(key);
  }

  private pointed(code: number, x: number, y: number, up: boolean): void {
    // Los bits 4, 8 y 16 son mayúsculas, alt y ctrl; el 32, movimiento; el 64, rueda.
    const button = code & ~(4 | 8 | 16);
    if (button === 64 || button === 65) this.input.wheel(x, button === 64 ? -1 : 1);
    else if (button === 32) this.input.mouse("drag", x, y);
    else if (button === 0) this.input.mouse(up ? "release" : "press", x, y);
  }
}
