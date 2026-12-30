// =============================================================================
// [DATA] VISTA DE UNA SESIÓN
// Lo que la TUI pinta, preparado aquí para que no repita reglas: hallazgos
// ordenados y numerados, el diff partido en el orden del recorrido, dónde cae
// cada cita, las marcas que aún piden atención y las etiquetas de sonda y de
// consumo. Todo sale de una única lectura de SQLite.
// =============================================================================

import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { ChainStore, type ChainEvent } from "./chains.ts";
import { marksFor, rowMarks, splitDiff, type Row } from "./diff.ts";
import type { Kind, Probe, ProbeOutcome, Severity, TourStep } from "./finding.ts";
import { git } from "./git.ts";
import { probeLabel, probeState } from "./probe-result.ts";
import type { Spec } from "./spec.ts";
import { selfReviewed } from "./reviewer.ts";
import type { Suite } from "./suite.ts";
import { runDirOf, type ReviewStore, type RunStatus, type Status, type StoredFinding, type Verdict } from "./store.ts";
import { usageLabel, usageSummary } from "./usage.ts";

/** Sube cuando cambia el significado de un campo; añadir uno lo vigila la muestra de tests/fixtures. */
export const VIEW_SCHEMA = 1;
const PATCH_LIMIT = 4 << 20;
const PATCH_CACHE = 8;
/** Un archivo largo sin marcas empieza plegado: el recorrido y las marcas lo abren. */
const OPEN_ROWS = 60;

export type Lang = "es" | "en";

export type ProbeView = {
  command: string; state: ProbeOutcome; label: string; exitCode: number | null; reason: string | null;
  file: string | null; source: string | null; output: string;
  baseline: { sha: string; label: string; reason: string; output: string } | null;
};
/** `file` y `row` señalan la línea del diff donde empieza la cita; null si cae fuera de él. */
export type CitationView = { ref: string; path: string; sha: string; start: number; end: number; text: string; file: number | null; row: number | null };
export type HistoryView = { runId: string; stage: string; integration: boolean; outcome: ChainEvent["outcome"]; revision: number; headSha: string; note: string };
export type FindingView = {
  id: string; thread: string; number: number; group: "current" | "unchecked" | "resolved"; status: Status;
  kind: Kind; severity: Severity; title: string; plain: string; condition: string; consequence: string; verification: string; headSha: string;
  /** De seguridad, y si ya estaba antes de la rama. */
  security: boolean; preexisting: boolean;
  rating: { verdict: Verdict; reason: string | null } | null; selected: boolean; canPick: boolean;
  citations: CitationView[]; probe: ProbeView | null;
  /** Por qué la sonda no demuestra nada todavía; null cuando reproduce o pasa. */
  evidenceNote: string | null;
  checkNote: string | null;
  history: HistoryView[];
};
/** `marks`: números de los hallazgos cuya cita empieza en esta fila. */
export type RowView = { kind: Row["kind"]; text: string; before: number | null; after: number | null; cited: boolean; marks: number[] };
export type FileView = { path: string; added: number; removed: number; marks: number; open: boolean; rows: RowView[] };
export type ShotView = { name: string; caption: string; command: string; source: string; path: string; exists: boolean };
export type RunView = {
  id: string; baseSha: string; headSha: string; /** El último commit ya revisado del que parte; null si miró la rama entera. */ since: string | null; summary: string; spec: Spec | null; risk: string | null; suite: Suite | null; tour: TourStep[];
  /** El modelo que revisó; `fallback`, el que se pidió y por qué no pudo. */
  model: string; thinking: string; fallback: { requested: string; reason: string } | null; selfReviewed: boolean;
  gaps: string[]; skipped: string[]; rejected: string[]; screenshots: ShotView[];
};
export type ChainPart = {
  name: string; revision: number; complete: boolean; busy: boolean; drift: string[];
  lastReviewed: { stage: string; revision: number; headSha: string } | null;
  stages: { name: string; kind: "change" | "integration"; status: RunStatus | "pending"; runId: string | null; baseSha: string; headSha: string; prUrl: string | null; error: string | null }[];
};
export type ViewModel = {
  schema: typeof VIEW_SCHEMA; lang: Lang; version: string;
  session: { id: string; repo: string; name: string; branch: string; prUrl: string | null };
  /** La revisión que se enseña: la última terminada o, en una vista histórica, la pedida. */
  run: RunView | null;
  /** La última en empezar cuando es otra: en curso, fallida o cancelada. */
  latest: { id: string; status: RunStatus; error: string | null; started: string } | null;
  runs: { count: number; usage: string };
  historical: boolean;
  reviewLabel: { name: string; revision: number } | null;
  chain: ChainPart | null;
  findings: FindingView[];
  files: FileView[];
  /** El diff no cupo entero y se cortó en el último archivo completo. */
  truncated: boolean;
  picked: number;
};

export type PatchCache = Map<string, { patch: string; truncated: boolean }>;
export type ViewOptions = { packageRoot: string; lang: Lang; run?: string | null; patches?: PatchCache };

/** Cambia con cada revisión, decisión o cambio de la cadena: quien tenga la vista abierta sabe cuándo releer. */
export function versionOf(store: ReviewStore, sessionId: string): string | null {
  if (!store.session(sessionId)) return null;
  const runs = store.runs(sessionId);
  const chain = new ChainStore(store).view(sessionId);
  return `${runs.map((item) => `${item.id}:${item.status}`).join(",")}|${store.decisions(sessionId)}|${chain ? JSON.stringify([chain.revisionId, chain.busy, chain.drift]) : ""}`;
}

function readPatch(repo: string, baseSha: string, headSha: string, cache?: PatchCache): { patch: string; truncated: boolean } {
  const key = `${repo}\0${baseSha}\0${headSha}`;
  const known = cache?.get(key);
  if (known) return known;
  try {
    let patch = git(repo, "diff", "--no-color", "--no-ext-diff", "-M", baseSha, headSha);
    let truncated = false;
    // Un diff enorme se corta en el último archivo entero que cabe.
    if (patch.length > PATCH_LIMIT) {
      const cut = patch.lastIndexOf("\ndiff --git ", PATCH_LIMIT);
      patch = patch.slice(0, cut > 0 ? cut : PATCH_LIMIT);
      truncated = true;
    }
    const result = { patch, truncated };
    // El canal vive lo que la TUI: unos pocos diffs bastan para ir y volver del histórico.
    if (cache && cache.size >= PATCH_CACHE) cache.delete(cache.keys().next().value!);
    cache?.set(key, result);
    return result;
  } catch {
    // Repositorio movido o SHA perdido: la sesión se ve igual, sin diff.
    return { patch: "", truncated: false };
  }
}

function probeView(probe: Probe, lang: Lang): ProbeView {
  return {
    command: probe.command, state: probeState(probe), label: probeLabel(probe, lang), exitCode: probe.exitCode,
    reason: probe.reason?.trim() || null, file: probe.file, source: probe.source, output: probe.output,
    baseline: probe.baseline ? { sha: probe.baseline.sha, label: probeLabel({ outcome: probe.baseline.outcome }, lang), reason: probe.baseline.reason, output: probe.baseline.output } : null,
  };
}

const LEGACY = {
  es: "La sonda antigua no identifica la condición comprobada. Hay que verificarla antes de concluir.",
  en: "The legacy probe does not identify the checked condition. Verify it before drawing a conclusion.",
} as const;

/** La vista de una sesión, o null si la sesión o la revisión histórica pedida no existen. */
export function buildView(store: ReviewStore, sessionId: string, options: ViewOptions): ViewModel | null {
  // El escritor puede terminar otro tramo entre consultas: la vista lee un único estado de SQLite.
  return store.db.transaction((): ViewModel | null => {
    const session = store.session(sessionId);
    if (!session) return null;
    const inspect = options.run ?? null;
    const runs = store.runs(sessionId);
    const run = inspect ? runs.find((item) => item.id === inspect && item.status === "done") ?? null
      : runs.filter((item) => item.status === "done").at(-1) ?? null;
    if (inspect && !run) return null;
    const last = runs.at(-1) ?? null;
    const chains = new ChainStore(store);
    const chain = chains.view(sessionId);
    const historical = !!inspect;
    const stored = store.findings(sessionId, inspect ?? undefined);
    const listed: StoredFinding[] = [
      ...stored.filter((item) => item.current),
      ...stored.filter((item) => item.status === "unchecked"),
      ...stored.filter((item) => item.status === "resolved"),
    ];
    const numbers = new Map(listed.map((item, index) => [item.id, index + 1]));

    const { patch, truncated } = run ? readPatch(session.repo, run.baseSha, run.headSha, options.patches) : { patch: "", truncated: false };
    const order = new Map<string, number>();
    for (const step of run?.tour ?? []) for (const path of step.files) if (!order.has(path)) order.set(path, order.size);
    const split = splitDiff(patch);
    const files = [...split].sort((a, b) => (order.get(a.path) ?? order.size + split.indexOf(a)) - (order.get(b.path) ?? order.size + split.indexOf(b)));
    // Lo resuelto y lo descartado ya no piden atención en el diff.
    const marks = run ? marksFor(listed.filter((item) => item.status !== "resolved" && item.rating?.verdict !== "descartar"), run) : [];
    const fileViews: FileView[] = files.map((file) => {
      const own = marks.filter((mark) => mark.path === file.path);
      const rows = file.rows.map((row): RowView => {
        if (row.kind === "hunk") return { kind: "hunk", text: row.text, before: null, after: null, cited: false, marks: [] };
        const here = rowMarks(row, own);
        const starts = here.filter((mark) => (mark.side === "after" ? row.after : row.before) === mark.start);
        return { kind: row.kind, text: row.text, before: row.before, after: row.after, cited: here.length > 0,
          marks: [...new Set(starts.map((mark) => numbers.get(mark.finding) ?? 0))].sort((a, b) => a - b) };
      });
      return {
        path: file.path, added: rows.filter((row) => row.kind === "added").length, removed: rows.filter((row) => row.kind === "removed").length,
        marks: own.length, open: own.length > 0 || rows.length <= OPEN_ROWS, rows,
      };
    });
    const fileIndex = new Map(fileViews.map((file, index) => [file.path, index]));
    const place = (path: string, sha: string, start: number): { file: number | null; row: number | null } => {
      const file = fileIndex.get(path);
      const side = run && sha === run.headSha ? "after" : run && sha === run.baseSha ? "before" : null;
      if (file === undefined || !side) return { file: null, row: null };
      const row = fileViews[file]!.rows.findIndex((item) => (side === "after" ? item.after : item.before) === start);
      return row < 0 ? { file: null, row: null } : { file, row };
    };

    const findings = listed.map((item): FindingView => {
      const verdict = item.rating?.verdict ?? null;
      const probe = item.check?.probe ?? item.probe;
      const state = probe ? probeState(probe) : null;
      return {
        id: item.id, thread: item.thread, number: numbers.get(item.id) ?? 0,
        group: item.current ? "current" : item.status === "unchecked" ? "unchecked" : "resolved", status: item.status,
        kind: item.kind, severity: item.severity, title: item.title, plain: item.plain, condition: item.condition, consequence: item.consequence,
        verification: item.verification, headSha: item.headSha, security: item.security === true, preexisting: item.preexisting === true,
        rating: item.rating ? { verdict: item.rating.verdict, reason: item.rating.reason } : null,
        selected: item.selected, canPick: !historical && item.status !== "resolved" && verdict !== "descartar",
        citations: item.citations.map((citation) => ({ ...citation, ...place(citation.path, citation.sha, citation.start) })),
        probe: probe ? probeView(probe, options.lang) : null,
        evidenceNote: probe && state !== "reproduced" && state !== "passed" ? probe.reason?.trim() || LEGACY[options.lang] : null,
        checkNote: item.check?.note || null,
        history: (chain?.history[item.thread] ?? []).map((event) => ({ runId: event.runId, stage: event.stage, integration: event.kind === "integration",
          outcome: event.outcome, revision: event.revision, headSha: event.headSha, note: event.note })),
      };
    });

    return {
      schema: VIEW_SCHEMA, lang: options.lang, version: versionOf(store, sessionId) ?? "",
      session: { id: session.id, repo: session.repo, name: basename(session.repo), branch: session.branch, prUrl: session.prUrl },
      run: run ? {
        id: run.id, baseSha: run.baseSha, headSha: run.headSha, since: run.since, summary: run.summary, spec: run.spec, risk: run.risk, suite: run.suite, tour: run.tour,
        model: run.model, thinking: run.thinking, fallback: run.fallback, selfReviewed: selfReviewed(run.author, run.model),
        gaps: run.gaps, skipped: run.skipped, rejected: run.rejected,
        screenshots: run.screenshots.map((shot) => {
          const path = join(runDirOf(options.packageRoot, run.id), "screenshots", shot.name);
          return { name: shot.name, caption: shot.caption, command: shot.command, source: shot.source, path, exists: existsSync(path) };
        }),
      } : null,
      latest: !historical && last && last.id !== run?.id ? { id: last.id, status: last.status, error: last.error, started: last.started } : null,
      runs: { count: runs.length, usage: usageLabel(usageSummary(runs.map((item) => item.usage)), options.lang) },
      historical, reviewLabel: run && historical ? chains.location(run.id) : null,
      chain: chain ? {
        name: chain.name, revision: chain.revision, complete: chain.complete, busy: chain.busy, drift: chain.drift, lastReviewed: chain.lastReviewed,
        stages: chain.stages.map((stage) => ({ name: stage.name, kind: stage.kind, status: stage.status, runId: stage.runId,
          baseSha: stage.baseSha, headSha: stage.headSha, prUrl: stage.prUrl, error: stage.error })),
      } : null,
      findings, files: fileViews, truncated,
      picked: findings.filter((item) => item.selected && item.status !== "resolved").length,
    };
  })();
}
