// =============================================================================
// [LAYOUT] LA PANTALLA DEL REVISOR
// Cabecera con la revisión y las vistas, la ventana de la página con la banda
// cálida y `▸` sobre el elemento enfocado, y el pie: lo que queda por ver, el
// estado y las teclas.
// =============================================================================
import { C, heading, painter, wordmark } from "../../../session/src/paint.ts";
import type { Screen } from "../../../session/src/screen.ts";
import { space, truncate, width as cells, wrap } from "../../../session/src/text.ts";
import type { ViewModel } from "../view-model.ts";
import { link, modelName, short, type Tab } from "./page.ts";
import { Review, TEXT_WIDTH, type World } from "./review.ts";

export const TAB_GAP = "   ";
/** La tira de vistas es la cuarta línea de la cabecera contando desde abajo; el clic la busca ahí. */
export const STRIP_FROM_END = 4;
/** Las líneas del pie. */
export const FOOT = 3;

export function tabLabel(m: Review, tab: Tab): string {
  const label = m.w.tabs[tab];
  if (tab === "findings") return `${label} ${m.view.findings.length}`;
  return tab === "changes" ? `${label} ${m.view.files.length}` : label;
}

const NUMBERS: Record<Tab, number> = { tour: 1, findings: 2, changes: 3, chain: 4 };

/** El tiempo desde que empezó la revisión: «3 min 12 s». */
function elapsed(started: string, now: number): string {
  const seconds = Math.trunc((now - Date.parse(started)) / 1000);
  if (Number.isNaN(seconds)) return "";
  const minutes = Math.trunc(seconds / 60);
  return minutes === 0 ? `${seconds} s` : `${minutes} min ${seconds % 60} s`;
}

/** Lo que pasó con la última revisión cuando no es la que se ve. */
function latestLine(m: Review, total: number): string[] {
  const { p, w, progress, view: { latest } } = m;
  if (!latest || latest.status === "done") return [];
  if (latest.status === "running") {
    const line = progress?.status === "running" ? w.reviewing(elapsed(progress.started, m.now), progress.activity ?? "") : w.running;
    return [`  ${p.fg(C.yellow, truncate(`▸ ${line}`, total - 2))}`];
  }
  return [`  ${p.fg(C.yellow, truncate(w.failed(latest.error ?? w.stageStatus[latest.status]), total - 2))}`];
}

export function headerLines(m: Review, total: number): string[] {
  const { p, w, view } = m, { run, session } = view;
  const name = view.chain ? `${w.titles.chain} · ${view.chain.name}` : session.branch;
  const left = `  ${wordmark(p)}   ${p.fg(C.muted, "revisor")}`;
  const right = truncate(`${session.name} · ${name}`, Math.max(0, total - cells(left) - 4));
  const meta = [
    ...(run ? [`head ${short(run.headSha)}`, `base ${short(run.baseSha)}`, ...(run.since ? [w.since(short(run.since))] : [])] : []),
    ...(run?.model ? [`${modelName(run.model)} ${run.thinking}`.trim()] : []),
    w.reviews(view.runs.count), view.runs.usage,
    ...(session.prUrl !== null ? [link(p, session.prUrl, "PR")] : []),
  ];
  const lines = [
    left + space(Math.max(1, total - cells(left) - cells(right) - 2)) + p.fg(C.faint, right), "",
    `  ${heading(p, 0, `${w.title} · ${name}`)}`,
    `  ${p.fg(C.muted, meta.join(" · "))}`,
  ];
  if (run?.fallback) {
    // Entera aunque ocupe dos líneas: el motivo es lo que dice cómo recuperar el modelo elegido.
    const note = w.modelFallback(modelName(run.model), run.fallback.requested, run.fallback.reason, run.selfReviewed);
    for (const line of wrap(note, Math.max(10, Math.min(total - 2, TEXT_WIDTH)))) lines.push(`  ${p.fg(C.yellow, line)}`);
  }
  if (view.historical) {
    const seen = view.reviewLabel?.name ?? (run ? short(run.headSha) : "");
    lines.push(`  ${p.fg(C.yellow, w.historical + (seen && ` · ${seen}`))}`);
  }
  lines.push(...latestLine(m, total));
  const strip = m.tabs.map((tab) => (tab === m.tab ? p.bold(p.fg(C.concrete, tabLabel(m, tab))) : p.fg(C.faint, tabLabel(m, tab))));
  return [...lines, "", `  ${strip.join(TAB_GAP)}`, "", `  ${heading(p, NUMBERS[m.tab], w.titles[m.tab])}`, ""];
}

function statusLine(m: Review): string {
  const { p, w } = m;
  const typing = (what: string, text: string): string => p.fg(C.muted, `${what}: `) + p.fg(C.concrete, text) + p.fg(C.yellow, "█");
  if (m.asking) return p.bold(p.fg(C.yellow, w.confirmReview));
  if (m.confirm) return p.bold(p.fg(C.yellow, w.confirm(m.phrase, m.confirm)));
  if (m.input) return typing(w.reason, m.input.text);
  if (m.searching) return typing(w.filter, m.filter);
  if (m.message) return p.fg(m.messageError ? C.removed : C.concrete, m.message);
  if (m.view.historical) return p.fg(C.muted, w.historical);
  return p.fg(m.view.picked > 0 ? C.concrete : C.muted, w.picked(m.view.picked)) + (m.filter ? p.fg(C.faint, ` · ${w.filter}: ${m.filter}`) : "");
}

/** Cuántas líneas de la página quedan por encima y por debajo de la ventana. */
function hiddenLine(m: Review): string {
  if (m.help) return "";
  const up = m.scroll[m.tab], down = m.page().lines.length - up - m.room;
  const parts = [...(up > 0 ? [`↑ ${up}`] : []), ...(down > 0 ? [`↓ ${down}`] : [])];
  return parts.length > 0 ? `  ${m.p.fg(C.faint, `${parts.join(" · ")} ${m.w.moreLines}`)}` : "";
}

function keysOf(m: Review): string {
  if (m.confirm || m.asking) return m.w.keysConfirm;
  if (m.input || m.searching) return m.w.keysInput;
  return m.help ? m.w.keysHelp : m.w.keys[m.tab];
}

function bodyLines(m: Review, total: number): string[] {
  const { p, room } = m;
  if (m.help) return m.w.help.map((line) => `  ${p.fg(C.concrete, line)}`);
  const page = m.page(), top = m.scroll[m.tab], focus = m.current?.line;
  return page.lines.slice(top, top + room).map((text, index) => {
    const line = truncate(text, total);
    if (top + index !== focus) return line;
    const marked = p.fg(C.yellow, "▸") + line.replace(/^ /, "");
    return p.color ? p.bg(C.focusBand, marked + space(total - cells(marked))) : marked;
  });
}

export function screen(m: Review): Screen {
  const { p, w, total } = m;
  if (!m.loaded) return { lines: ["", `  ${wordmark(p)}   ${p.fg(C.muted, m.loadError || w.loading)}`, ""], cursor: undefined };
  const header = headerLines(m, total).map((line) => truncate(line, total));
  const body = bodyLines(m, total);
  return {
    lines: [
      ...header, ...body, ...Array.from({ length: Math.max(0, m.room - body.length) }, () => ""),
      hiddenLine(m), `  ${truncate(statusLine(m), total - 2)}`, `  ${p.fg(C.faint, truncate(keysOf(m), total - 2))}`,
    ],
    cursor: undefined,
  };
}

const nowhere = (): Promise<never> => Promise.reject(new Error("sin terminal"));
const STILL: World = {
  lang: "es", session: "", now: Date.now, view: nowhere, version: nowhere, progress: nowhere, rate: nowhere, select: nowhere, find: nowhere,
  edit: nowhere, copy() {}, leave() {},
};

/**
 * La revisión una vez, sin color ni cursor: qué cambia, los hallazgos y la cadena. El diff se queda en
 * la TUI: entero no cabe en la salida de un script.
 */
export function printed(view: ViewModel, width: number): string {
  const m = new Review(STILL, painter(false));
  m.width = width;
  m.show(view, false);
  // Sin pestañas: fuera la tira de vistas y el título de la vista activa.
  const lines = headerLines(m, m.total).slice(0, -5);
  for (const tab of m.tabs) {
    if (tab === "changes") continue;
    lines.push("", `  ${heading(m.p, NUMBERS[tab], m.w.titles[tab])}`, "", ...m.page(tab).lines.map((line) => line.replace(/ +$/, "")));
  }
  return `${lines.join("\n")}\n`;
}
