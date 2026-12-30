// =============================================================================
// [UI] PÁGINAS DE LA TUI
// Cada vista se construye entera: líneas ya pintadas y los elementos que el
// cursor puede elegir (un hallazgo, un archivo, una fila del diff, un paso).
// Después solo se enseña la ventana visible. Funciones puras: entra el estado,
// sale texto.
// =============================================================================
import { C, type Painter } from "../../../session/src/paint.ts";
import { space, truncate, width as cells, wrap } from "../../../session/src/text.ts";
import { headline } from "../suite.ts";
import type { FindingView, HistoryView, RowView } from "../view-model.ts";
import type { Review } from "./review.ts";

export type Tab = "tour" | "findings" | "changes" | "chain";

/** Un elemento elegible: dónde empieza, cuánto ocupa y a qué parte de la vista corresponde. */
export type Item = { key: string; line: number; height: number; finding?: number; file?: number; row?: number; step?: number; stage?: number; group?: "resolved" };
export type Page = { lines: string[]; items: Item[] };

// Un bloque de código o una salida larga se cortan: el resto vive en la carpeta de la revisión.
const CODE_LINES = 400;
const SUITE_LINES = 12;

export const short = (sha: string): string => sha.slice(0, 7);
/** El modelo sin su proveedor. */
export const modelName = (id: string): string => id.slice(id.lastIndexOf("/") + 1);

/** Un enlace OSC 8: lo abre la terminal de quien mira, también por SSH. Sin color, texto llano. */
export const link = (p: Painter, url: string, text: string): string => (p.color ? `\x1b]8;;${url}\x07${text}\x1b]8;;\x07` : `${text} ${url}`);

const matches = (filter: string, ...texts: string[]): boolean => texts.some((text) => text.toLowerCase().includes(filter.toLowerCase()));

/** Añade líneas con un margen de dos columnas para el `▸` del cursor. */
class Builder {
  readonly page: Page = { lines: [], items: [] };
  constructor(readonly p: Painter, readonly width: number) {}

  add(text: string): void { this.page.lines.push(`  ${text}`); }
  blank(): void { this.page.lines.push(""); }

  wrapped(text: string, indent: string, color: string): void {
    for (const line of wrap(text, Math.max(10, this.width - indent.length))) this.add(indent + this.p.fg(color, line));
  }

  code(text: string, indent: string, more: (lines: number) => string): void {
    const lines = text.replace(/\n+$/, "").split("\n");
    const room = Math.max(10, this.width - indent.length - 2);
    for (const line of lines.slice(0, CODE_LINES)) this.add(indent + this.p.fg(C.structure, "│ ") + this.p.fg(C.muted, truncate(line, room)));
    if (lines.length > CODE_LINES) this.add(indent + this.p.fg(C.faint, more(lines.length - CODE_LINES)));
  }

  /** Lo que `write` añada es un elemento; si no añade nada, no existe. */
  item(item: Omit<Item, "line" | "height">, write: () => void): void {
    const line = this.page.lines.length, at = this.page.items.length;
    write();
    const height = this.page.lines.length - line;
    if (height > 0) this.page.items.splice(at, 0, { ...item, line, height });
  }

  noResults(filter: string, text: string, spaced = false): void {
    if (!filter || this.page.items.length > 0) return;
    if (spaced) this.blank();
    this.add(this.p.fg(C.faint, text));
  }
}

export function pageOf(m: Review, tab: Tab, width: number): Page {
  const b = new Builder(m.p, width);
  PAGES[tab](m, b);
  const { lines } = b.page;
  // Las líneas en blanco del final no son texto por leer: sin ellas el desplazamiento acaba en la última línea.
  while (lines.at(-1) === "") lines.pop();
  return b.page;
}

// -----------------------------------------------------------------------------
// QUÉ CAMBIA
// -----------------------------------------------------------------------------

function specLine(m: Review, b: Builder): void {
  const spec = m.view.run?.spec;
  if (!spec) return;
  if (spec.source === "none") b.wrapped(m.w.specNone(spec.note), "", C.yellow);
  else if (spec.source === "head") b.wrapped(m.w.specHead(spec.path), "", C.muted);
  else b.wrapped(m.w.specWorktree(spec.path, spec.modified ?? "?"), "", C.muted);
}

/** Cómo fue la suite y, si falló por la rama, el final de su salida: es lo que hay que arreglar. */
function suiteLines({ w, view: { run } }: Review, b: Builder): void {
  const suite = run?.suite;
  if (!suite) return;
  const { outcome, command, reason, seconds, head } = suite;
  b.wrapped([w.suite[outcome], command, outcome === "passed" ? `${seconds} s` : headline(reason)].filter(Boolean).join(" · "), "", outcome === "passed" ? C.muted : C.yellow);
  if (outcome === "regressed" || outcome === "failed") for (const line of (head?.output ?? "").split("\n").slice(-SUITE_LINES)) b.wrapped(line, "   ", C.faint);
}

function tourPage(m: Review, b: Builder): void {
  const { p, w, view: { run } } = m;
  if (!run) return b.add(p.fg(C.yellow, w.none));
  specLine(m, b);
  if (run.risk) b.wrapped(w.risk(run.risk), "", C.muted);
  suiteLines(m, b);
  if (run.summary) { b.blank(); b.wrapped(run.summary, "", C.concrete); }
  let divided = false;
  run.tour.forEach((step, index) => {
    if (!matches(m.filter, step.title, step.plain, step.why, step.files.join(" "))) return;
    b.blank();
    if (step.earlier && !divided) {
      divided = true;
      b.wrapped(w.earlier(short(run.since ?? "")), "", C.muted);
      b.blank();
    }
    b.item({ key: `step:${index}`, step: index }, () => {
      b.add(`${p.fg(C.structure, `${index + 1}.`)} ${p.bold(p.fg(C.concrete, step.title))}`);
      b.wrapped(`${step.plain} ${step.why}`.trim(), "   ", C.muted);
      if (step.files.length > 0) b.wrapped(step.files.join(" · "), "   ", C.faint);
    });
  });
  b.noResults(m.filter, w.noResults, true);
  if (run.screenshots.length === 0) return;
  b.blank();
  b.item({ key: "shots" }, () => {
    b.add(p.fg(C.muted, `${w.screenshots} · ${run.screenshots.length}`));
    for (const shot of run.screenshots) {
      b.wrapped(`${shot.caption} · ${shot.source}`, "   ", C.concrete);
      if (shot.command) b.wrapped(shot.command, "   ", C.faint);
      if (shot.exists) b.wrapped(shot.path, "   ", C.faint);
      else b.wrapped(w.shotMissing, "   ", C.yellow);
    }
  });
}

// -----------------------------------------------------------------------------
// HALLAZGOS
// -----------------------------------------------------------------------------

const VERDICTS = ["vale", "descartar", "investigar"] as const;

/** La valoración y si va a n_ein, en dos líneas para que quepan en un panel estrecho. */
function decisionLines(m: Review, f: FindingView): [string, string] {
  const { p, w } = m, chosen = f.rating?.verdict;
  let verdicts = p.fg(C.muted, w.valid);
  if (m.view.historical) verdicts += ` ${p.fg(C.concrete, chosen ? w.verdict[chosen] : "—")}`;
  else VERDICTS.forEach((verdict, index) => {
    const text = `${index + 1} ${w.verdict[verdict]}`;
    verdicts += `  ${verdict === chosen ? p.bold(p.fg(C.concrete, text)) : p.fg(C.faint, text)}`;
  });
  if (f.canPick) return [verdicts, f.selected ? p.bold(p.fg(C.concrete, `[✓] ${w.pick}`)) : p.fg(C.faint, `[ ] ${w.pick}`)];
  const sent = f.selected && f.status !== "resolved" && m.view.historical;
  return [verdicts, sent ? p.fg(C.muted, `✓ ${w.pick}`) : p.fg(C.faint, `— ${w.noPick}`)];
}

const eventName = (m: Review, event: HistoryView): string => (event.integration ? m.w.integration : event.stage);

function findingCard(m: Review, b: Builder, f: FindingView): void {
  const { p, w } = m;
  // Cada marca lleva su color: una que cierra el suyo dejaría sin tono a las que la siguen.
  const tags = [
    p.bold(p.fg(C.concrete, String(f.number).padStart(2, "0"))), p.fg(C.muted, w.severity[f.severity]),
    ...(f.security ? [p.bold(p.fg(C.yellow, w.security))] : []), p.fg(C.muted, w.kind[f.kind]),
    ...(f.preexisting ? [p.fg(C.concrete, w.preexisting)] : []), p.fg(C.muted, w.status[f.status]),
    ...(f.probe ? [p.fg(C.muted, `${w.probe}: ${f.probe.label}`)] : []),
  ];
  b.add(tags.join(p.fg(C.muted, " · ")));
  for (const line of wrap(f.title, Math.max(10, b.width - 3))) b.add(`   ${p.bold(p.fg(C.concrete, line))}`);
  b.wrapped(f.plain, "   ", C.concrete);
  if (f.evidenceNote !== null) b.wrapped(f.evidenceNote, "   ", C.muted);
  if (f.checkNote !== null) b.wrapped(f.checkNote, "   ", C.muted);
  const first = f.history[0], last = f.history.at(-1);
  if (first && last) b.wrapped(`${w.detected}: ${eventName(m, first)} · ${w.lastCheck}: ${eventName(m, last)} (${w.event[last.outcome]})`, "   ", C.muted);
  if (f.citations.length > 0 && f.status !== "resolved") b.wrapped(f.citations.map((citation) => citation.ref).join(" · "), "   ", C.faint);
  const reason = m.drafts.get(f.thread) || f.rating?.reason;
  for (const line of decisionLines(m, f)) b.add(`   ${line}`);
  if (reason) b.wrapped(`${w.reason}: ${reason}`, "   ", C.muted);
  if (m.expanded.has(f.thread)) findingDetail(m, b, f);
}

function findingDetail(m: Review, b: Builder, f: FindingView): void {
  const { p, w } = m;
  const label = (key: string, value: string): void => { if (value) b.wrapped(p.fg(C.muted, `${key}  `) + value, "   ", C.concrete); };
  b.add(`   ${p.fg(C.structure, `// ${w.detail}`)}`);
  label(w.condition, f.condition);
  label(w.consequence, f.consequence);
  label(w.unproven, f.verification);
  label(w.seenAt, short(f.headSha));
  if (f.citations.length > 0) b.add(`   ${p.fg(C.muted, w.cited)}`);
  for (const citation of f.citations) {
    b.add(`     ${p.fg(C.faint, citation.ref)}`);
    b.code(citation.text, "     ", w.moreCode);
  }
  if (f.probe) {
    const { command, label: result, exitCode, reason, file, source, output, baseline } = f.probe;
    b.wrapped(`${w.probe}  ${command} · ${result}${exitCode === null ? "" : ` · exit ${exitCode}`}`, "   ", C.muted);
    if (reason !== null) b.wrapped(reason, "     ", C.concrete);
    if (file !== null && source !== null) { b.add(`     ${p.fg(C.faint, file)}`); b.code(source, "     ", w.moreCode); }
    if (output) { b.add(`     ${p.fg(C.muted, w.output)}`); b.code(output, "     ", w.moreCode); }
    if (baseline) {
      b.wrapped(`${w.baseline} · ${short(baseline.sha)} · ${baseline.label}`, "     ", C.muted);
      b.wrapped(baseline.reason, "     ", C.concrete);
      if (baseline.output) b.code(baseline.output, "     ", w.moreCode);
    }
  }
  if (f.history.length > 0) b.add(`   ${p.fg(C.muted, w.history)}`);
  for (const event of f.history) {
    b.wrapped(`${eventName(m, event)} · ${w.event[event.outcome]} · ${w.snapshot} ${event.revision} · ${short(event.headSha)}`, "     ", C.concrete);
    if (event.note) b.wrapped(event.note, "       ", C.faint);
  }
}

function findingsPage(m: Review, b: Builder): void {
  const { p, w, view: { run, findings } } = m;
  if (!run) return b.add(p.fg(C.yellow, w.none));
  if (findings.length === 0) b.add(p.fg(C.concrete, w.noFindings));
  for (const group of ["current", "unchecked", "resolved"] as const) {
    const members = findings.map((f, index) => ({ f, index })).filter(({ f }) => f.group === group
      // Las marcas también se buscan: «seguridad» deja solo esos hallazgos.
      && matches(m.filter, f.title, f.plain, f.citations.map((citation) => ` ${citation.ref}`).join(""), `${f.security ? ` ${w.security}` : ""}${f.preexisting ? ` ${w.preexisting}` : ""}`));
    if (members.length === 0) continue;
    const resolved = group === "resolved", folded = resolved && !m.openResolved && !m.filter;
    const secure = members.filter(({ f }) => f.security).length;
    const label = `${w.groups[group]} · ${members.length}${secure > 0 && !resolved ? ` · ${w.security} ${secure}` : ""}${folded ? ` · ${w.folded}` : ""}`;
    if (resolved) b.item({ key: "g:resolved", group }, () => b.add(p.fg(C.muted, label)));
    else b.add(p.fg(C.muted, label));
    if (!folded) for (const { f, index } of members) {
      b.blank();
      b.item({ key: `f:${f.thread}`, finding: index }, () => findingCard(m, b, f));
    }
    b.blank();
  }
  b.noResults(m.filter, w.noResults);
  // Lo que sigue a los hallazgos es un elemento más: el cursor llega a él y la página se recorre entera.
  b.item({ key: "notes" }, () => {
    for (const gap of run.gaps) b.wrapped(`· ${w.gap}: ${gap}`, "", C.muted);
    for (const skipped of run.skipped) b.wrapped(`· ${w.skipped}: ${skipped}`, "", C.faint);
    if (run.rejected.length > 0) b.wrapped(`· ${w.rejected(run.rejected.length)}`, "", C.faint);
    for (const rejected of run.rejected) b.wrapped(rejected, "   ", C.faint);
  });
}

// -----------------------------------------------------------------------------
// CAMBIOS
// -----------------------------------------------------------------------------

const SIGNS = { same: [" ", C.muted], added: ["+", C.added], removed: ["−", C.removed] } as const;

/** Una fila del diff: las dos columnas de números, la marca de cita y los hallazgos que empiezan en ella. */
function diffLine(p: Painter, row: RowView, width: number): string {
  if (row.kind === "hunk") return p.fg(C.structure, truncate(`@@ ${row.text}`, width));
  const [sign, color] = SIGNS[row.kind];
  const tail = row.marks.length > 0 ? `  ${row.marks.map((mark) => `▸ ${String(mark).padStart(2, "0")}`).join(" ")}` : "";
  const gutter = `${String(row.before ?? "").padStart(5)} ${String(row.after ?? "").padStart(5)} `;
  const room = Math.max(10, width - 1 - gutter.length - 2 - cells(tail));
  const text = truncate(row.text, room);
  const line = (row.cited ? p.fg(C.yellow, "▏") : " ") + p.fg(C.structure, gutter) + p.fg(color, `${sign} ${text}`);
  return tail ? line + space(room - cells(text)) + p.bold(p.fg(C.concrete, tail)) : line;
}

function changesPage(m: Review, b: Builder): void {
  const { p, w, view } = m;
  if (!view.run) return b.add(p.fg(C.yellow, w.none));
  if (view.truncated) { b.add(p.fg(C.yellow, w.truncated)); b.blank(); }
  view.files.forEach((file, index) => {
    if (!matches(m.filter, file.path)) return;
    const open = m.fileOpen(index);
    b.item({ key: `file:${index}`, file: index }, () => {
      const count = `+${file.added} −${file.removed}${file.marks > 0 ? ` · ${file.marks} ▸` : ""}`;
      b.add(`${p.bold(p.fg(C.concrete, file.path))}  ${p.fg(C.muted, count)}${open ? "" : p.fg(C.faint, ` · ${w.folded}`)}`);
    });
    if (open && file.rows.length === 0) b.add(`  ${p.fg(C.faint, w.noLines)}`);
    if (open) file.rows.forEach((row, at) => b.item({ key: `row:${index}:${at}`, file: index, row: at }, () => b.add(diffLine(p, row, b.width - 2))));
    b.blank();
  });
  b.noResults(m.filter, w.noResults);
}

// -----------------------------------------------------------------------------
// CADENA
// -----------------------------------------------------------------------------

function chainPage(m: Review, b: Builder): void {
  const { p, w, view: { chain } } = m;
  if (!chain) return;
  b.add(p.bold(p.fg(C.concrete, chain.name)) + p.fg(C.muted, ` · ${w.snapshot} ${chain.revision}`));
  if (chain.complete) b.add(p.fg(C.concrete, w.integrated));
  else {
    b.add(p.fg(C.yellow, w.partial));
    const last = chain.lastReviewed;
    if (last) b.wrapped(`${w.lastCheck}: ${last.stage} · ${w.snapshot} ${last.revision} · ${short(last.headSha)}`, "", C.muted);
  }
  if (chain.drift.length > 0) b.wrapped(`${w.drift} ${chain.drift.join(", ")}`, "", C.yellow);
  chain.stages.forEach((stage, index) => {
    b.blank();
    b.item({ key: `stage:${index}`, stage: index }, () => {
      const name = stage.kind === "integration" ? w.integration : stage.name;
      b.add(`${p.fg(C.structure, `${index + 1}.`)} ${p.bold(p.fg(C.concrete, name))}${p.fg(C.muted, ` · ${w.stageStatus[stage.status]} · ${short(stage.baseSha)} → ${short(stage.headSha)}`)}`);
      if (stage.prUrl !== null) b.add(`   ${p.fg(C.faint, link(p, stage.prUrl, "PR"))}`);
      if (stage.error !== null) b.wrapped(stage.error, "   ", C.yellow);
    });
  });
}

const PAGES: Record<Tab, (m: Review, b: Builder) => void> = { tour: tourPage, findings: findingsPage, changes: changesPage, chain: chainPage };
