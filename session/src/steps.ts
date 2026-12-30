// =============================================================================
// [UI] CAMBIOS POR PASOS
// Los cambios se leen como un diario: arriba lo que está sin guardar y debajo
// cada commit con su título en palabras, el más reciente primero. Un paso se
// abre y enseña sus ficheros, con las pruebas y la documentación en una línea.
// =============================================================================
import { C } from "./paint.ts";
import { RAIL_FROM, railOf, railRoom, type RailLine } from "./rail.ts";
import type { Session } from "./session.ts";
import { space, truncate, truncateLeft, width as cells, wrap } from "./text.ts";

/** `from`: el nombre que tenía, si se movió. */
export type Change = { path: string; from?: string; added: number; removed: number };
/** Un commit con lo que cambió en él; `when`, en milisegundos. */
export type Commit = { id: string; title: string; when: number; changes: Change[] };
/** Un cambio y el commit que lo trae, o vacío si está sin guardar. */
export type Shown = Change & { commit: string };

/** Las filas que ocupan los cambios sin abrir nada: se leen de un vistazo. */
const ROWS = 9;
const LOOSE_FILES = 4;
const TITLE_LINES = 2;
/** Lo que suelen ocupar las cifras: cuatro celdas para lo añadido y cinco para lo quitado. */
const COUNTS = 9;

const TYPE = /^(?:feat|fix|docs|chore|refactor|test|perf|style|build|ci|revert)(?:\([^)]*\))?!?:\s*(?=\S)/i;
const TESTS = /(?:^|\/)(?:tests?|__tests__|spec|testdata|fixtures|e2e)\/|[._-](?:test|spec)\.[^/]+$/i;
const DOCS = /(?:^|\/)docs?\/|\.(?:md|mdx|rst|adoc)$/i;

/** El título en palabras, sin el tipo de Conventional Commits. */
export const titleOf = (subject: string): string => subject.replace(TYPE, "");

type Files = { shown: Change[]; tests: Change[]; docs: Change[] };

/** Aparta las pruebas y la documentación, salvo que no haya otra cosa o que apartarlas no ahorre ninguna fila. */
function sorted(changes: Change[]): Files {
  const tests = changes.filter(({ path }) => TESTS.test(path));
  const docs = changes.filter(({ path }) => !TESTS.test(path) && DOCS.test(path));
  const code = changes.filter(({ path }) => !TESTS.test(path) && !DOCS.test(path));
  return code.length === 0 || tests.length + docs.length < 2 ? { shown: [...code, ...tests, ...docs], tests: [], docs: [] } : { shown: code, tests, docs };
}

const inOrder = (changes: Change[]): Change[] => { const { shown, tests, docs } = sorted(changes); return [...shown, ...tests, ...docs]; };

/** Todos los cambios, en el orden en que se enseñan. */
export function changesShown({ rail }: Session): Shown[] {
  return [{ id: "", changes: rail.changes }, ...rail.commits].flatMap(({ id, changes }) => inOrder(changes).map((change) => ({ ...change, commit: id })));
}

const isOpen = (s: Session, id: string): boolean => s.stepsOpen !== s.turned.has(id);

type Size = Pick<Change, "added" | "removed">;

/** Las cifras alineadas; las de cuatro dígitos piden más sitio y no se pegan. */
function figures({ added, removed }: Size): [string, string] {
  const plus = (added > 0 ? `+${added}` : "").padStart(4), minus = (removed > 0 ? `−${removed}` : "").padStart(COUNTS - 4);
  return [plus, added > 0 && removed > 999 ? ` ${minus}` : minus];
}

const countsWidth = (size: Size): number => figures(size).join("").length;

function row(s: Session, text: string, tone: string, size: Size, width: number): string {
  const [plus, minus] = figures(size), span = width - countsWidth(size), shown = truncate(text, span);
  return (s.p.fg(tone, shown + space(span - cells(shown))) + s.p.fg(C.added, plus) + s.p.fg(C.removed, minus)).replace(/ +$/, "");
}

const sum = (changes: Change[]): Size =>
  changes.reduce((all, { added, removed }) => ({ added: all.added + added, removed: all.removed + removed }), { added: 0, removed: 0 });

function changeRow(s: Session, change: Change, width: number): string {
  // De una ruta larga importa el final.
  const span = width - countsWidth(change) - 2, size = cells(change.path);
  return row(s, `  ${size > span ? `…${truncateLeft(change.path, size - span + 1)}` : change.path}`, C.muted, change, width);
}

/** Los ficheros de un paso; `first` es el puesto del primero entre todos los cambios. */
function fileRows(s: Session, changes: Change[], first: number, width: number, most = Infinity): RailLine[] {
  const { p, w } = s, { shown, tests, docs } = sorted(changes);
  const fits = shown.length > most ? most - 1 : shown.length;
  const lines: RailLine[] = shown.slice(0, fits).map((change, index) => ({ text: changeRow(s, change, width), file: first + index }));
  if (fits < shown.length) lines.push({ text: p.fg(C.faint, `  ${w.others(shown.length - fits)}`), file: first + fits, span: shown.length - fits });
  const aside = tests.length + docs.length;
  if (aside > 0) lines.push({ text: p.fg(C.faint, truncate(`  ${w.aside(tests.length, docs.length)}`, width)), file: first + shown.length, span: aside });
  return lines;
}

function commitRows(s: Session, commit: Commit, first: number, width: number, open: boolean): RailLine[] {
  const { p, w } = s, tone = open ? C.concrete : C.muted;
  const wrapped = wrap(commit.title, width - 2), title = wrapped.slice(0, TITLE_LINES);
  if (wrapped.length > TITLE_LINES) title[TITLE_LINES - 1] += "…";
  // Las cifras van en la última línea del título: si no caben a su lado, bajan a otra o el título se corta.
  const size = sum(commit.changes), room = width - 2 - countsWidth(size);
  if (cells(title.at(-1) ?? "") > room) {
    if (title.length < TITLE_LINES) title.push("");
    else title[TITLE_LINES - 1] = truncate(`${title.at(-1)}…`, room);
  }
  const lines: RailLine[] = title.map((text, index) => {
    const mark = index === 0 ? p.fg(C.faint, open ? "▾ " : "▸ ") : "  ";
    return { text: mark + (index === title.length - 1 ? row(s, text, tone, size, width - 2) : p.fg(tone, text)), step: commit.id };
  });
  if (!open) return lines;
  lines.push({ text: p.fg(C.faint, truncate(`  ${w.files(commit.changes.length)} · ${w.ago(s.now - commit.when)}`, width)), step: commit.id });
  return [...lines, ...fileRows(s, commit.changes, first, width)];
}

/** Las filas de CAMBIOS. Con todo plegado caben en `room`; con algo abierto o un fichero elegido van enteras. */
export function stepRows(s: Session, width: number, room: number, chosen: number): RailLine[] {
  const { p, w, rail } = s, whole = chosen >= 0 || s.stepsOpen || rail.commits.some(({ id }) => isOpen(s, id));
  const blocks: RailLine[][] = [];
  let first = 0;
  if (rail.changes.length > 0) {
    blocks.push([{ text: row(s, w.unsavedYet, C.concrete, sum(rail.changes), width) }, ...fileRows(s, rail.changes, 0, width, whole ? Infinity : LOOSE_FILES)]);
    first = rail.changes.length;
  }
  for (const [index, commit] of rail.commits.entries()) {
    const next = first + commit.changes.length, open = isOpen(s, commit.id) || (chosen >= first && chosen < next);
    const lines = commitRows(s, commit, first, width, open);
    // Con algo sin guardar encima, lo de «ya en main» se dice donde empieza a ser verdad.
    if (index === 0 && rail.merged && rail.changes.length > 0) lines.unshift({ text: p.fg(C.faint, w.landed(rail.merged)) });
    blocks.push(lines);
    first = next;
  }
  if (blocks.length === 0) return [{ text: p.fg(C.faint, w.railNoChanges) }];
  if (whole) return [...blocks.flat(), ...(s.stepsOpen ? [{ text: p.fg(C.faint, w.foldSteps) }] : [])];

  const most = Math.max(1, Math.min(ROWS, room));
  if (blocks.flat().length <= most) return blocks.flat();
  // Un paso entra entero o no entra; la última fila cuenta los que faltan.
  const lines: RailLine[] = [];
  let taken = 0;
  while (taken < blocks.length && lines.length + blocks[taken]!.length < most) lines.push(...blocks[taken++]!);
  if (taken === 0) {
    lines.push(...blocks[0]!.slice(0, most - 1));
    if (blocks.length === 1) return most > 1 ? [...lines, { text: p.fg(C.faint, "  …") }] : blocks[0]!.slice(0, 1);
    taken = 1;
  }
  return [...lines, { text: p.fg(C.faint, `${w.moreSteps(blocks.length - taken)} · ${w.stepsKey}`), scope: true }];
}

/** Lo que dice la cabecera de CAMBIOS a su lado. */
export function scopeOf({ rail, w }: Session): string {
  if (rail.commits.length === 0) return "";
  return !rail.merged ? w.scopeBranch : rail.changes.length === 0 ? w.landed(rail.merged) : "";
}

export function toggleStep(s: Session, id: string): void {
  if (!s.turned.delete(id)) s.turned.add(id);
}

/** Abre todos los pasos, con CAMBIOS arriba del carril, o los pliega. */
export function toggleSteps(s: Session): void {
  if (s.rail.commits.length === 0) return s.say("warning", s.w.noSteps);
  if (s.width < RAIL_FROM) return s.say("warning", s.w.stepsNeedRail(RAIL_FROM));
  if (s.railHidden) {
    s.railHidden = s.stepsOpen = false;
    s.measure();
  }
  s.stepsOpen = !s.stepsOpen;
  s.turned.clear();
  s.railTop = 0;
  if (!s.stepsOpen) return;
  const { over, scope } = railOf(s, railRoom(s));
  s.railTop = Math.max(0, Math.min(scope - 1, over));
}
