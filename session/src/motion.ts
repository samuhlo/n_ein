// =============================================================================
// [UI] MOVIMIENTO
// Se anima lo que cambia de estado y el trabajo en curso, nunca por adorno. Por
// SSH lo que cuesta son las celdas que cambian: hay tres niveles y un solo
// reloj que late según el nivel. Cada animación es una función del tiempo, no
// guarda fotogramas; en calma, cada cosa aparece ya asentada.
// =============================================================================
import { focusOf, taskParts, type WorkTask } from "../../pi-package/claude-plugin/hooks/work-core.ts";
import { C, INTRO_SECONDS } from "./paint.ts";
import type { Survey } from "./rail.ts";
import { welcoming } from "./screen.ts";
import type { Entry, Level, Session } from "./session.ts";
import { truncate, width } from "./text.ts";

/** `full` anima las transiciones, `calm` solo gira la pala despacio y `off` no mueve nada. */
export type Motion = "full" | "calm" | "off";
export type Toast = { level: Level; text: string; at: number; lasts: number };

export const isMotion = (name: unknown): name is Motion => name === "full" || name === "calm" || name === "off";

const TICK_MS = 80;
/** Lo que tarda una marca en girar a su visto: tres pasos del reloj. */
export const SETTLE_MS = 3 * TICK_MS;
/** Lo que gira el número del título de una pregunta al abrirse. */
export const SPIN_MS = 4 * TICK_MS;
/** Lo que tardan en asentarse las letras del modo de permisos cuando cambia. */
export const TURN_MS = 5 * TICK_MS;
const FLAPS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const EASE_MS = 400;
// El final de un aviso pasajero, cuando se apaga; uno más ancho se va sin más, porque repinta sus celdas.
const FADE_MS = 400;
const FADE_CELLS = 40;
const TOAST_CELLS = 60;
const REVEAL_LEAST = 6;
/** Entre dos trozos del texto que llega: treinta por segundo, para que avance seguido. */
const REVEAL_MS = 33;
/** Los cambios que llegan más juntos que esto se pintan una vez. */
const FRAME_MS = 16;

/** Pide el reloj durante lo que dura una transición. */
export function animate(s: Session, lasts: number): void {
  if (s.motion === "full") s.until = Math.max(s.until, s.now + lasts);
}

/** En qué paso va lo que empezó a asentarse en `since`: 0, 1 o 2, o -1 si ya terminó. */
export function settleStep(s: Session, since: number): number {
  const elapsed = s.now - since;
  return s.motion !== "full" || !since || elapsed < 0 || elapsed >= SETTLE_MS ? -1 : Math.floor(elapsed / TICK_MS);
}

/** La marca de algo que se asienta: `▸`, `▪` y la final en el tono de lo vivo; después, `final` tal cual. */
export function settling(s: Session, since: number, glyph: string, final: string): string {
  switch (settleStep(s, since)) {
    case 0: return s.p.fg(C.yellow, "▸");
    case 1: return s.p.fg(C.concrete, "▪");
    case 2: return s.p.fg(C.concrete, glyph);
  }
  return final;
}

/** El número de un título mientras gira al abrirse. */
export function spin(s: Session, since: number, number: number): number {
  const elapsed = s.now - since;
  if (s.motion !== "full" || !since || elapsed < 0 || elapsed >= SPIN_MS) return number;
  return 100 + ((Math.floor(elapsed / TICK_MS) * 397 + 211) % 900);
}

/** Un nombre que cambia como las palas de la marca: las letras giran y se asientan de izquierda a derecha. */
export function turning(s: Session, since: number, name: string, color: string): string {
  const elapsed = s.now - since;
  if (s.motion !== "full" || !since || elapsed < 0 || elapsed >= TURN_MS) return s.p.fg(color, name);
  const chars = [...name], step = Math.floor(elapsed / TICK_MS);
  const settled = Math.floor((chars.length * step) / (TURN_MS / TICK_MS));
  const loose = chars.slice(settled).map((char, index) => (char === " " ? char : FLAPS[(step * 7 + (settled + index) * 11) % FLAPS.length]));
  return s.p.fg(color, chars.slice(0, settled).join("")) + s.p.fg(C.faint, loose.join(""));
}

/** Si la entrada es texto del mensaje que sigue llegando y se enseña a ritmo. */
export function pacing(s: Session, entry: Entry): boolean {
  return s.motion === "full" && s.working && (entry.kind === "text" || entry.kind === "thinking") && entry.message === s.message;
}

/** Lo que espera un cambio a pintarse: nada si hacía rato que no se pintaba, para que una tecla se vea al momento. */
export const frameDelay = (sincePainted: number): number => Math.max(0, FRAME_MS - sincePainted);

/** Enseña un tercio de lo que falta cada 80 ms, y su parte si pasó menos: alcanza al proveedor sin saltos. */
export function advance(s: Session): void {
  if (s.motion !== "full" || !s.working) return;
  // BLINDAJE -> El reloj del sistema puede atrasarse a media respuesta: lo ya enseñado no retrocede.
  const part = Math.max(0, Math.min(1, (s.now - s.revealed) / TICK_MS)), share = 1 - (2 / 3) ** part, least = Math.ceil(REVEAL_LEAST * part);
  s.revealed = s.now;
  for (let index = s.entries.length - 1; index >= s.turnAt; index--) {
    const entry = s.entries[index]!;
    if (!pacing(s, entry) || entry.seen >= entry.text.length) continue;
    entry.seen = Math.min(entry.text.length, entry.seen + Math.max(least, Math.floor((entry.text.length - entry.seen) * share + 1e-6)));
    // El corte no parte una letra.
    if (/[\udc00-\udfff]/.test(entry.text[entry.seen] ?? "")) entry.seen++;
    entry.rev++;
  }
}

/** El contexto que enseña el medidor: va de donde estaba a su valor nuevo, frenando al llegar. */
export function contextShown(s: Session): number {
  const to = s.rail.stats.contextPercent;
  const progress = (s.now - s.meter.at) / EASE_MS;
  if (s.motion !== "full" || !s.meter.at || to < 0 || progress < 0 || progress >= 1) return to;
  return s.meter.from + (to - s.meter.from) * (1 - (1 - progress) ** 2);
}

/** Por lo que se reconoce una tarea entre dos medidas: el resto de su línea cambia al cerrarla. */
export function taskKey(task: WorkTask): string {
  const { key, title } = taskParts(task.text);
  return key || title;
}

/** Apunta de dónde parte el medidor y qué tarea se acaba de cerrar entre dos medidas del carril. */
export function easeRail(s: Session, old: Survey): void {
  if (s.motion !== "full") return;
  const from = old.stats.contextPercent, to = s.rail.stats.contextPercent;
  if (from >= 0 && to >= 0 && Math.floor(from + 0.5) !== Math.floor(to + 0.5)) {
    s.meter = { from, at: s.now };
    animate(s, EASE_MS);
  }
  const { current } = focusOf(old.tasks);
  if (!current) return;
  if (s.rail.tasks.some((task) => task.state === "done" && taskKey(task) === taskKey(current))) {
    s.flipped = { task: taskKey(current), at: s.now };
    animate(s, SETTLE_MS);
  }
}

export const toasting = (s: Session): boolean => s.toast.text !== "" && s.now - s.toast.at < s.toast.lasts;

export function toastLine(s: Session): string {
  if (!toasting(s)) return "";
  const warning = s.toast.level === "warning";
  const line = `${warning ? "?" : "·"} ${truncate(s.toast.text, TOAST_CELLS - 2)}`;
  const left = s.toast.lasts - (s.now - s.toast.at);
  let color: string = warning ? C.yellow : C.muted;
  // Antes de irse se apaga por la escala de grises, si es corto.
  if (s.motion === "full" && width(line) <= FADE_CELLS && left < FADE_MS) color = left < FADE_MS / 2 ? C.structure : C.faint;
  return s.p.fg(color, line);
}

const SHIMMER_SPEED = 12, SHIMMER_GAP = 6, SHIMMER_CELLS = 3;

/** La palabra de la línea de trabajo, con un brillo de tres celdas que la recorre. */
export function shimmer(s: Session, word: string, elapsed: number): string {
  if (s.motion !== "full") return s.p.fg(C.concrete, word);
  const chars = [...word];
  const head = Math.floor(elapsed * SHIMMER_SPEED) % (chars.length + SHIMMER_GAP);
  const from = Math.max(0, head - SHIMMER_CELLS + 1), to = Math.min(chars.length, head + 1);
  if (from >= to) return s.p.fg(C.muted, word);
  const part = (color: string, start: number, end?: number): string => s.p.fg(color, chars.slice(start, end).join(""));
  return part(C.muted, 0, from) + part(C.concrete, from, to) + part(C.muted, to);
}

/** Si la marca de la sesión vacía sigue asentándose. */
export const opening = (s: Session): boolean => s.motion === "full" && welcoming(s) && (s.now - s.opened) / 1_000 < INTRO_SECONDS;

/** Si hay algo en pantalla que cambia solo con el tiempo. */
export function animated(s: Session): boolean {
  return s.working || s.compacting || s.recovering > 0 || (s.closing && !s.exited) || opening(s) || (s.motion === "full" && s.now < s.until)
    || toasting(s) || s.asks.some((ask) => ask.deadline > 0);
}

/** Si queda texto llegado por enseñar. */
const revealing = (s: Session): boolean => s.motion === "full" && s.working && s.entries.slice(s.turnAt).some((entry) => pacing(s, entry) && entry.seen < entry.text.length);

/** Cada cuánto late el reloj: doce veces por segundo, treinta con texto llegando, contadas desde el último trozo, dos en calma y una, para los segundos, con él apagado. */
export const pace = (s: Session): number => (revealing(s) ? Math.max(0, Math.min(REVEAL_MS, REVEAL_MS - (s.now - s.revealed))) : TICK_MS * { full: 1, calm: 6, off: 12 }[s.motion]);

const NEXT: Record<Motion, Motion> = { full: "calm", calm: "off", off: "full" };

/** Cambia al nivel nombrado o, sin nombre, al siguiente. Lo dice y lo guarda. */
export function setMotion(s: Session, name: string): void {
  const wanted = name.toLowerCase();
  const named = (Object.keys(NEXT) as Motion[]).find((level) => level === wanted || s.w.motionLevels[level] === wanted);
  const next = wanted === "" ? NEXT[s.motion] : named;
  if (!next) return s.say("warning", s.w.motionUnknown);
  s.motion = next;
  s.say("info", s.w.motionSet(s.w.motionLevels[next] ?? next));
  s.options.saveMotion(next);
}
