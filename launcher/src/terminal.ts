// =============================================================================
// [UI] LA TERMINAL DEL LAUNCHER
// Teclas sueltas y filas pintadas, nada más. Es propia y no la de Pi porque el
// launcher tiene que abrir también cuando Pi falta o está roto: es desde donde
// se ve qué pasa y se vuelve a la versión anterior.
// =============================================================================
import { colorEnabled, C, painter } from "../../session/src/paint.ts";
import type { Launcher } from "./launcher.ts";
import { screen } from "./screen.ts";

const ENTER = "\x1b[?1049h\x1b[?7l\x1b[?25l\x1b[2J", LEAVE = "\x1b[0m\x1b[?7h\x1b[?25h\x1b[?1049l";
const TINT = `\x1b]11;${C.carbon}\x07`, NO_TINT = "\x1b]111\x07";
const BEAT_MS = 40;
// Por SSH una flecha puede llegar partida: un esc suelto espera un instante a lo que le siga.
const ESCAPE_MS = 50;

const NAMES: Record<string, string> = {
  "\r": "enter", "\n": "enter", "\t": "tab", "\x7f": "backspace", "\b": "backspace", "\x03": "ctrl+c", " ": "space", "\x1b": "esc",
  "\x1b[A": "up", "\x1b[B": "down", "\x1bOA": "up", "\x1bOB": "down", "\x1b[Z": "shift+tab",
};

/** Las teclas de lo que llega junto. Lo que no es una tecla que se use no da ninguna. */
export function keysOf(data: string): string[] {
  const parts = data.match(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1bO.|[\s\S]/gu) ?? [];
  return parts.flatMap((part) => NAMES[part] ?? (/^[^\x00-\x1f\x7f-\x9f]$/u.test(part) ? part : []));
}

/** Enseña el launcher hasta que `closed` se cumple, y devuelve la terminal como estaba. */
export async function show(l: Launcher, closed: Promise<void>): Promise<void> {
  const { stdin, stdout } = process, color = colorEnabled(), p = painter(color);
  let painted: string[] = [], beat: ReturnType<typeof setTimeout> | undefined, held = "", hold: ReturnType<typeof setTimeout> | undefined;
  const paint = (): void => {
    // Una terminal muy baja no llega al pie: lo que no cabe no se escribe.
    const lines = screen(l, p).slice(0, stdout.rows);
    const height = Math.max(lines.length, painted.length);
    let out = "";
    for (let row = 0; row < height; row++) if (lines[row] !== painted[row]) out += `\x1b[${row + 1};1H${lines[row] ?? ""}\x1b[0m\x1b[K`;
    painted = lines;
    if (out) stdout.write(`\x1b[?2026h${out}\x1b[?2026l`);
    if (l.animated) beat ??= setTimeout(() => { beat = undefined; l.tick(); }, BEAT_MS);
  };
  const press = (data: string): void => { for (const key of keysOf(data)) l.key(key); };
  const receive = (data: string): void => {
    clearTimeout(hold);
    const all = held + data;
    held = all.endsWith("\x1b") ? "\x1b" : "";
    press(all.slice(0, all.length - held.length));
    if (held) hold = setTimeout(() => { held = ""; press("\x1b"); }, ESCAPE_MS);
  };
  const resize = (): void => { painted = []; stdout.write("\x1b[2J"); l.resize(stdout.columns, stdout.rows); };
  const restore = (): void => { stdout.write((color ? NO_TINT : "") + LEAVE); };

  // BLINDAJE -> Una salida que no pase por el final no puede dejar la terminal tomada.
  process.once("exit", restore);
  stdin.setRawMode(true);
  stdin.setEncoding("utf8");
  stdout.write(ENTER + (color ? TINT : ""));
  l.changed = paint;
  stdin.on("data", receive);
  stdout.on("resize", resize);
  resize();
  l.start();
  await closed;
  l.changed = () => {};
  clearTimeout(beat);
  clearTimeout(hold);
  stdin.off("data", receive);
  stdout.off("resize", resize);
  stdin.setRawMode(false);
  stdin.pause();
  process.off("exit", restore);
  restore();
}
