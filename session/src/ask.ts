// =============================================================================
// [AUTH] PREGUNTAS DE LAS EXTENSIONES
// Una extensión que pregunta (la guarda de comandos destructivos, nein_ask, un
// selector) detiene la sesión hasta que se contesta, en el sitio de la entrada.
// Lo seguro va primero y es lo que se obtiene con esc, con el plazo vencido o
// saliendo: nada se ejecuta sin que alguien lo elija.
// =============================================================================
import { scrollBy, maxScroll, WHEEL_LINES } from "./conversation.ts";
import type { Answer, Question } from "./engine.ts";
import { animate, spin, SPIN_MS } from "./motion.ts";
import { C, heading } from "./paint.ts";
import { statusLines } from "./rail.ts";
import { band, cursor, field, fitKeys, rule } from "./screen.ts";
import type { Key, Layer, Session } from "./session.ts";
import { stepOf } from "../../pi-package/extensions/ask-core.ts";
import { PERMISSION_TITLES } from "../../pi-package/extensions/permission-words.ts";
import { clean, dropLast, limitRunes, space, truncate, width as cells, wrap } from "./text.ts";

const HEADING_CELLS = 40;
export const INPUT_LIMIT = 8_000;
// Quien venía escribiendo no contesta con lo que ya tenía en los dedos.
const GRACE_MS = 600;
/** Lo menos que ocupa una pregunta: su marco y una línea de opciones. */
const LEAST_LINES = 8;

export type Ask = {
  question: Question;
  /** Su sitio entre las que hace nein_ask de una vez. */
  step: { number: number; total: number } | undefined;
  folded: boolean;
  cursor: number;
  text: string;
  /** Cuándo se da por cancelada; cero si espera sin plazo. */
  deadline: number;
  /** Cuándo pasó a ser la que se ve. */
  since: number;
  /** La herramienta por la que se pregunta, si se sabe: al terminar ella, ya no espera respuesta. */
  tool: string;
};
/** Pide permiso para algo: la guarda reúne en el título el encabezado y lo que se va a hacer. */
const forPermission = ({ title }: Question): boolean => PERMISSION_TITLES.has(title);
type Choice = { label: string; note: string; answer: Answer };

function choicesOf(s: Session, q: Question): Choice[] {
  if (q.method === "confirm") {
    const guard = forPermission(q);
    return [
      { label: guard ? s.w.dontRun : s.w.no, note: guard ? s.w.dontRunNote : "", answer: { confirmed: false } },
      { label: guard ? s.w.run : s.w.yes, note: guard ? s.w.runNote : "", answer: { confirmed: true } },
    ];
  }
  // nein_ask escribe «opción — explicación»; se contesta con la línea entera.
  return (q.options ?? []).map((option) => {
    const at = option.indexOf(" — ");
    return { label: at < 0 ? option : option.slice(0, at), note: at < 0 ? "" : option.slice(at + 3), answer: { value: option } };
  });
}

export function openAsk(s: Session, asked: Question): void {
  const step = stepOf(asked.title);
  const [title = "", ...rest] = asked.title.split("\n");
  const question = step ? { ...asked, title: step.question }
    : PERMISSION_TITLES.has(title) && asked.method === "select" && rest.length > 0 ? { ...asked, title, message: rest.join("\n") } : asked;
  // La guarda pregunta por la herramienta en marcha y nein_ask es él mismo una: si es la única, es suya.
  let tool = "";
  const [only] = s.tools;
  if (s.tools.size === 1 && only) {
    const name = s.entries[only[1]]?.tool ?? "";
    if (name === "nein_ask" || forPermission(question)) tool = only[0];
  }
  s.asks.push({
    question, step, folded: false, cursor: 0, tool, since: 0,
    text: question.method === "editor" ? question.prefill ?? "" : "",
    deadline: question.timeout ? s.now + question.timeout : 0,
  });
  front(s);
}

function front(s: Session): void {
  const first = s.asks[0];
  if (!first || first.since) return;
  first.since = s.now;
  animate(s, SPIN_MS);
}

function reply(s: Session, answer: Answer): void {
  const asked = s.asks.shift();
  front(s);
  if (asked) s.engine.answer(asked.question.id, answer);
}

/** Retira preguntas que ya no esperan respuesta: contestarlas ahora no haría nada. */
export function dropAsk(s: Session, stale: (ask: Ask) => boolean): void {
  const dropped = s.asks.filter(stale);
  if (dropped.length === 0) return;
  s.asks = s.asks.filter((ask) => !dropped.includes(ask));
  front(s);
  for (const ask of dropped) s.engine.answer(ask.question.id, undefined);
}

export function expireAsks(s: Session): void {
  const late = (ask: Ask): boolean => ask.deadline > 0 && s.now >= ask.deadline;
  for (const ask of s.asks.filter(late)) s.note("warning", `${ask.question.title} · ${s.w.expired}`);
  dropAsk(s, late);
}

// -----------------------------------------------------------------------------
// TECLAS
// -----------------------------------------------------------------------------

function choose(s: Session, ask: Ask, name: string): void {
  const choices = choicesOf(s, ask.question);
  // RUIDO -> En una confirmación solo mueven las flechas: una «j» de lo que se estaba escribiendo no
  // puede dejar el cursor sobre «ejecutar».
  const strict = ask.question.method === "confirm" || forPermission(ask.question);
  if (name === "down" || (name === "j" && !strict)) ask.cursor = Math.min(ask.cursor + 1, Math.max(0, choices.length - 1));
  else if (name === "up" || (name === "k" && !strict)) ask.cursor = Math.max(ask.cursor - 1, 0);
  else if (name === "enter") reply(s, choices[ask.cursor]?.answer);
}

function write(s: Session, ask: Ask, { name, text }: Key): void {
  const multiline = ask.question.method === "editor";
  if (name === (multiline ? "ctrl+s" : "enter")) reply(s, { value: ask.text });
  else if (name === "enter") ask.text += "\n";
  else if (name === "backspace") ask.text = dropLast(ask.text);
  else if (name === "ctrl+u") ask.text = "";
  else if (text) ask.text = limitRunes(ask.text + clean(text), INPUT_LIMIT);
}

// -----------------------------------------------------------------------------
// EL PANEL
// -----------------------------------------------------------------------------

// Un título corto es el encabezado; una pregunta entera va debajo, con uno genérico.
function headingOf(s: Session, title: string): { head: string; question: string } {
  const name = title.trim().replace(/^\/\/\s*\d+\s+/, "");
  return !name || /[?¿\n]/.test(name) || [...name].length > HEADING_CELLS
    ? { head: s.w.decision, question: title }
    : { head: name.toUpperCase(), question: "" };
}

/** Las opciones en líneas, y cuáles son de la elegida. */
function choiceLines(s: Session, ask: Ask, width: number): { lines: string[]; at: number; size: number } {
  const p = s.p;
  const choices = choicesOf(s, ask.question);
  // Las etiquetas cortas comparten columna con sitio.
  const labels = Math.min(Math.max(16, ...choices.map((choice) => cells(choice.label))), Math.max(8, Math.floor(width / 2)));
  const beside = width - 2 - labels - 2;
  // Si alguna explicación no cabe junto a su opción, todas van debajo y enteras: hay que poder leerlas.
  const stacked = choices.some((choice) => cells(choice.note) > beside);
  const lines: string[] = [];
  let at = 0, size = 1;
  for (const [index, { label, note }] of choices.entries()) {
    const focus = index === ask.cursor;
    const start = lines.length;
    let shown = truncate(label, stacked ? Math.max(1, width - 2) : labels), aside = "";
    if (!stacked && note) {
      shown += space(labels - cells(shown));
      aside = `  ${p.fg(C.faint, truncate(note, Math.max(0, beside)))}`;
    }
    const line = focus
      ? band(s, `${p.fg(C.yellow, "▸")} ${p.bold(p.fg(C.concrete, shown))}${aside}`, width)
      : `  ${p.fg(C.muted, shown)}${aside}`;
    lines.push(line.replace(/ +$/, ""));
    if (stacked && note) for (const part of wrap(note, Math.max(1, width - 4))) lines.push(`    ${p.fg(C.faint, part)}`);
    if (focus) { at = start; size = lines.length - start; }
  }
  return { lines, at, size };
}

// Regla, encabezado y teclas con sus respiros.
const FRAME = 7;

/** La pregunta en curso. Si no cabe en `rows` se recorta su texto, nunca las opciones ni las teclas. */
function panel(s: Session, width: number, rows: number): { lines: string[]; offset: number } {
  const p = s.p, ask = s.asks[0]!, q = ask.question;
  const left = ask.deadline ? ` · ${s.w.seconds(Math.max(0, Math.floor((ask.deadline - s.now) / 1_000 + 0.999)))}` : "";
  if (ask.folded) {
    const label = `${s.w.unfoldQuestion}${left} · ${q.title.split(/\s+/).filter(Boolean).join(" ")}`;
    return { lines: [p.fg(C.yellow, truncate(label, width))], offset: 1 };
  }
  const { head, question } = headingOf(s, q.title);
  const place = ask.step ? s.w.step(ask.step.number, ask.step.total) : s.asks.length > 1 ? s.w.position(1, s.asks.length) : "";
  const title = truncate(heading(p, spin(s, ask.since, ask.step?.number ?? 1), head) + (place && p.fg(C.faint, `  · ${place}`)), width);
  let text = `${question}\n${q.message ?? ""}`.split("\n").filter((line) => line.trim()).flatMap((line) => wrap(line, width));

  let controls: string[], keys: string, at = ask.cursor, size = 1;
  if (q.method === "input") {
    controls = [field(s, ask.text, q.placeholder ?? "", width)];
    keys = s.w.keysAnswer;
  } else if (q.method === "editor") {
    controls = ask.text.split("\n").map((line, index, all) => p.fg(C.concrete, truncate(line, width - 1)) + (index === all.length - 1 ? cursor(s) : ""));
    keys = s.w.keysEditor;
  } else {
    ({ lines: controls, at, size } = choiceLines(s, ask, width));
    keys = forPermission(q) ? s.w.keysGuard : q.method === "confirm" ? s.w.keysConfirm : s.w.keysChoose;
  }
  const span = Math.max(1, rows - FRAME);
  if (controls.length > span) {
    // De una lista larga se ve la opción elegida, centrada si sobra sitio, y de un editor, el final.
    const last = controls.length - span;
    const start = q.method === "editor" ? last : Math.min(Math.max(0, at - Math.floor(Math.max(0, span - size) / 2)), last);
    controls = controls.slice(start, start + span);
  }
  text = text.slice(0, Math.max(0, rows - FRAME - controls.length - 1));
  const lines = [rule(s, width), "", title, "", ...text.map((line) => p.fg(C.concrete, line)), ...(text.length > 0 ? [""] : []), ...controls, "",
    p.fg(C.faint, fitKeys(`${keys}${left} · ${s.w.foldQuestion}`, width)), ""];
  // Con sitio, una línea en blanco separa la conversación de la regla.
  return lines.length < rows ? { lines: ["", ...lines], offset: 2 } : { lines, offset: 1 };
}

export const askLayer: Layer = {
  key(s, key) {
    const ask = s.asks[0]!;
    // Lo anterior se sigue leyendo con la pregunta abierta.
    if (s.scrollKey(key.name)) return;
    // esc es siempre la respuesta segura: no espera.
    if (key.name === "esc") return reply(s, undefined);
    if (key.name === "tab") {
      ask.folded = !ask.folded;
      s.scroll = Math.min(s.scroll, maxScroll(s));
      return;
    }
    if (ask.folded) {
      if (key.name === "up") scrollBy(s, 1);
      else if (key.name === "down") scrollBy(s, -1);
      return;
    }
    if (s.now - ask.since < GRACE_MS) return;
    if (ask.question.method === "confirm" || ask.question.method === "select") choose(s, ask, key.name);
    else write(s, ask, key);
  },
  paste(s, text) {
    const ask = s.asks[0]!;
    if (ask.folded || (ask.question.method !== "input" && ask.question.method !== "editor")) return;
    const content = ask.question.method === "input" ? text.replaceAll("\n", " ") : text;
    ask.text = limitRunes(ask.text + clean(content), INPUT_LIMIT);
  },
  wheel: (s, step) => scrollBy(s, -step * WHEEL_LINES),
  foot(s, width, _across, height) {
    const rows = Math.max(0, height - 2 - statusLines(s, width).length);
    // Quien sube a leer se queda con media pantalla: la pregunta se encoge y no se pega a lo que se lee.
    const limit = Math.max(LEAST_LINES + 1, Math.floor(height / 2));
    if (s.scroll === 0 || rows <= limit) return panel(s, width, rows);
    const { lines, offset } = panel(s, width, limit - 1);
    return offset === 1 ? { lines: ["", ...lines], offset: 2 } : { lines, offset };
  },
};
