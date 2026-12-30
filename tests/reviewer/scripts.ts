// [DATA] Guiones del revisor: la vista que se enseña, lo que se teclea y los tamaños por los que pasa.
import type { ChainPart, FindingView, HistoryView, RowView, ViewModel } from "../../previewer/src/view-model.ts";

export type Step =
  | { resize: [number, number] } | { key: string } | { text: string } | { paste: string } | { wheel: number } | { click: [number, number] }
  | { wait: number } | { tick: true }
  /** Otra revisión u otra ventana cambió la sesión; el almacén falla; quién hay en el panel de origen; cómo acaba la próxima revisión; la rama activa. */
  | { view: ViewModel } | { fail: string } | { apply: { target?: string; code?: string; detail?: string } } | { review: string } | { found: { session: string | null; name: string } };
export type Script = { name: string; color: boolean; view: ViewModel; runs: Record<string, ViewModel>; herdr: boolean; activity: string; /** El almacén falla ya al abrir. */ fail: string; steps: Step[] };

const HEAD = "b".repeat(40), BASE = "a".repeat(40), OLD = "c".repeat(40);
const row = (kind: RowView["kind"], text: string, before: number | null, after: number | null, marks: number[] = []): RowView => ({ kind, text, before, after, cited: marks.length > 0, marks });
const lines = (count: number, text = "línea"): string => Array.from({ length: count }, (_, index) => `${text} ${index + 1}`).join("\n");

const history: HistoryView[] = [
  { runId: "r0", stage: "PR 1", integration: false, outcome: "detected", revision: 1, headSha: OLD, note: "Aparece al recortar." },
  { runId: "r2", stage: "integration", integration: true, outcome: "persists", revision: 2, headSha: HEAD, note: "" },
];
const finding = (number: number, more: Partial<FindingView>): FindingView => ({
  id: `f${number}`, thread: `t${number}`, number, group: "current", status: "new", kind: "bug", severity: "high", title: `Hallazgo ${number}`, plain: "Un nombre largo se ve cortado.",
  condition: "si el texto es largo", consequence: "se corta", verification: "", headSha: HEAD, security: false, preexisting: false, rating: null, selected: false, canPick: true,
  citations: [], probe: null, evidenceNote: null, checkNote: null, history: [], ...more,
});
const FINDINGS: FindingView[] = [
  finding(1, {
    title: "Corta nombres largos sin avisar de que falta texto, y quien lee no sabe que el nombre seguía", rating: { verdict: "vale", reason: "lo veo" }, selected: true, security: true, preexisting: true, verification: "con nombres en japonés",
    citations: [
      { ref: "text.ts@bbbbbbb:L2", path: "text.ts", sha: HEAD, start: 2, end: 2, text: "  return text.slice(0, 3);", file: 0, row: 3 },
      { ref: "long.ts@bbbbbbb:L40-L42", path: "long.ts", sha: HEAD, start: 40, end: 42, text: lines(3), file: 1, row: 40 },
      { ref: "fuera.ts@ccccccc:L9", path: "fuera.ts", sha: OLD, start: 9, end: 9, text: "", file: null, row: null },
    ],
    probe: { command: "bash p.sh", state: "reproduced", label: "fallo reproducido", exitCode: 1, reason: "El nombre sale cortado.", file: "p.sh", source: `#!/bin/sh\n${lines(410, "echo")}\n`, output: "falló\n\x1b[31mrojo\x1b[0m",
      baseline: { sha: BASE, label: "comprobación superada", reason: "la base no corta", output: "ok" } },
    history,
  }),
  finding(2, { group: "unchecked", status: "unchecked", kind: "smell", severity: "low", title: "Sin elegir", plain: "Algo menor.", rating: { verdict: "descartar", reason: null }, canPick: false,
    probe: { command: "bash q.sh", state: "inconclusive", label: "resultado inconcluso", exitCode: null, reason: null, file: null, source: null, output: "", baseline: null }, evidenceNote: "Sonda histórica sin resultado explícito de la condición comprobada." }),
  finding(3, { kind: "question", severity: "medium", title: "¿Y con emoji? 👩‍💻 日本語", citations: [{ ref: "text.ts@ccccccc:L1", path: "text.ts", sha: OLD, start: 1, end: 1, text: "x", file: null, row: null }] }),
  finding(4, { group: "resolved", status: "resolved", kind: "risk", title: "Arreglado", plain: "Ya no corta.", checkNote: "ya no corta", canPick: false, selected: true, security: true,
    citations: [{ ref: "text.ts@bbbbbbb:L1", path: "text.ts", sha: HEAD, start: 1, end: 1, text: "x", file: 0, row: 1 }] }),
];

const VIEW: ViewModel = {
  schema: 1, lang: "es", version: "v1",
  // La de Go lanza aquí su revisión: tiene que ser una carpeta que exista, sin repositorio.
  session: { id: "s1", repo: "/usr", name: "demo", branch: "feat/clip", prUrl: "https://example.test/pr/1" },
  run: {
    id: "r2", baseSha: BASE, headSha: HEAD, since: null, summary: "Recorta el texto que no cabe en la columna de nombres y lo dice con tres puntos, para que la tabla no se descoloque en pantallas estrechas ni en las anchas.",
    model: "openai-codex/gpt-6.2-sol", thinking: "high", fallback: null, selfReviewed: false, risk: null, suite: null, spec: { source: "head", path: "docs/work/x.md", modified: null, note: "", text: "" } as unknown as NonNullable<ViewModel["run"]>["spec"],
    tour: [
      { title: "El recorte", plain: "Ahora corta a tres.", why: "Los nombres se ven cortados.", files: ["text.ts"] },
      { title: "La tabla larga", plain: "Ochenta filas nuevas.", why: "", files: ["no-está.ts", "long.ts"] },
      { title: "Sin ficheros", plain: "", why: "Solo se explica.", files: [] },
    ],
    gaps: ["no hay tests", "falta mirar el modo claro en una pantalla real, que aquí no se puede abrir por falta de permisos del sistema"], skipped: ["e2e de Windows"], rejected: ["sin citas: el título decía otra cosa"],
    screenshots: [
      { name: "a.png", caption: "Menú a 240 px", command: "bun e2e", source: ".test-artifacts/menu.png", path: "/runs/r2/screenshots/a.png", exists: true },
      { name: "b.png", caption: "Borrada", command: "", source: "x.png", path: "/runs/r2/screenshots/b.png", exists: false },
    ],
  },
  latest: null, runs: { count: 2, usage: "0,40 $ · estimado parcial" }, historical: false, reviewLabel: null, chain: null, findings: FINDINGS,
  files: [
    { path: "text.ts", added: 1, removed: 1, marks: 1, open: true, rows: [
      row("hunk", "export function clip", null, null), row("same", "export function clip(text: string): string {", 1, 1),
      row("removed", "  return text;", 2, null), row("added", "  return text.slice(0, 3); // 日本語 con una línea que sigue hasta que ya no cabe en una terminal de ochenta columnas ni en ciento veinte", null, 2, [1]),
      row("same", "}\t// tab", 3, 3),
    ] },
    { path: "long.ts", added: 80, removed: 0, marks: 0, open: false, rows: Array.from({ length: 80 }, (_, index) => row("added", `línea ${index + 1}`, null, index + 1, index === 39 ? [1, 3] : [])) },
    { path: "imagen.png", added: 0, removed: 0, marks: 0, open: true, rows: [] },
  ],
  truncated: false, picked: 1,
};

const CHAIN: ChainPart = {
  name: "serie", revision: 2, complete: false, busy: false, drift: ["main", "pr/2"], lastReviewed: { stage: "PR 1", revision: 1, headSha: OLD },
  stages: [
    { name: "PR 1", kind: "change", status: "done", runId: "r1", baseSha: BASE, headSha: OLD, prUrl: "https://example.test/pr/1", error: null },
    { name: "PR 2", kind: "change", status: "failed", runId: null, baseSha: OLD, headSha: HEAD, prUrl: null, error: "cuota agotada: vuelve a intentarlo cuando se reinicie la ventana de cinco horas, o cambia el modelo de riesgo" },
    { name: "integration", kind: "integration", status: "pending", runId: null, baseSha: BASE, headSha: HEAD, prUrl: null, error: null },
  ],
};
const OLD_RUN: ViewModel = { ...VIEW, version: "v1", historical: true, reviewLabel: { name: "PR 1", revision: 1 }, chain: CHAIN, findings: FINDINGS.map((f) => ({ ...f, canPick: false })), run: { ...VIEW.run!, id: "r1", headSha: OLD } };
const NONE: ViewModel = { ...VIEW, run: null, findings: [], files: [], picked: 0, runs: { count: 1, usage: "consumo desconocido" } };
const CLEAN: ViewModel = { ...VIEW, findings: [], picked: 0, session: { ...VIEW.session, prUrl: null }, run: { ...VIEW.run!, gaps: [], skipped: [], rejected: [], screenshots: [], spec: null, summary: "", thinking: "", tour: [] } };

const base: Omit<Script, "name" | "steps"> = { color: true, view: VIEW, runs: { r1: OLD_RUN }, herdr: false, activity: "bash · bun test tests/clip.test.ts", fail: "" };
const keys = (...names: string[]): Step[] => names.map((key) => ({ key }));
const SIZES: Step[] = ([[200, 50], [120, 34], [80, 24], [60, 20], [38, 14], [100, 30]] as const).map(([w, h]) => ({ resize: [w, h] }));
const ran = (times: number, ...names: string[]): Step[] => Array.from({ length: times }, () => keys(...names)).flat();
const spec = (value: object): ViewModel => ({ ...VIEW, run: { ...VIEW.run!, spec: value as NonNullable<ViewModel["run"]>["spec"] } });

const CURATED: Script[] = [
  { ...base, name: "vistas", steps: [...SIZES, ...keys("tab"), ...SIZES, ...keys("shift+tab", "shift+tab"), ...SIZES, ...keys("?"), ...SIZES, ...keys("j", "esc", "?", "q")] },
  { ...base, name: "sin color y en inglés", color: false, view: { ...VIEW, lang: "en", chain: { ...CHAIN, complete: true, drift: [] } }, steps: [...SIZES, ...keys("enter"), ...SIZES, ...keys("tab"), ...SIZES, ...keys("tab"), ...SIZES, ...keys("tab"), ...SIZES, ...keys("?")] },
  { ...base, name: "hallazgos", steps: [{ resize: [100, 24] }, ...keys("enter"), ...SIZES, { resize: [100, 24] }, ...ran(14, "j"), ...ran(8, "k"), ...keys("G", "g", "ctrl+d", "ctrl+d", "ctrl+u", "end", "enter", "home", "enter"), ...ran(5, "j"), ...keys("enter"), ...ran(12, "j"), ...ran(12, "k"), ...ran(6, "pgdown"), ...ran(6, "pgup")] },
  {
    ...base, name: "decisiones",
    steps: [{ resize: [100, 40] }, ...keys("2", "space", "1", "x", "space", "m"), { text: " y más" }, { paste: "una\nlínea \x1b[31mroja" }, ...keys("backspace"), ...keys("enter"), ...keys("m", "ctrl+u"), { text: "otro motivo" }, ...keys("esc"),
      ...keys("j", "3", "m"), { text: "sin valorar ñ 日" }, ...keys("enter", "1"), ...keys("G", "k", "enter", "j"), ...keys("1", "space", "c"), { fail: "la base está bloqueada" }, ...keys("g", "2", "r"), { fail: "" }, ...keys("r")],
  },
  { ...base, name: "motivo sin valorar", view: { ...VIEW, findings: VIEW.findings.map((f) => ({ ...f, rating: null })) }, steps: [{ resize: [100, 40] }, ...keys("m"), { text: "luego lo miro" }, ...keys("enter", "m", "esc", "2")] },
  {
    ...base, name: "saltos y diff",
    steps: [{ resize: [110, 26] }, ...keys("c", "ctrl+o", "c", "o", "y", "enter", "ctrl+o", "ctrl+o", "ctrl+o"), ...keys("tab"), ...keys("n", "n", "n", "N", "N", "N", "]", "]", "]", "[", "enter", "o", "enter", "y", "G", "g"), ...ran(9, "j"), ...keys("o", "y"), ...ran(4, "ctrl+d"), ...ran(5, "ctrl+u"),
      ...keys("shift+tab", "shift+tab", "enter", "ctrl+o", "j", "enter", "ctrl+o", "j", "enter", "y", "j", "y", "o")],
  },
  { ...base, name: "filtro", steps: [{ resize: [100, 30] }, ...keys("/"), { text: "segur" }, ...keys("backspace", "enter"), ...ran(3, "j"), ...keys("esc", "f"), { text: "zzz" }, ...keys("enter", "tab", "/"), { text: "long" }, ...keys("enter", "enter", "n", "esc", "/"), { text: "nada de nada" }, ...keys("esc", "tab", "/"), { text: "tabla" }, ...keys("enter", "enter", "esc", "shift+tab", "/"), { text: "ZZ" }, ...keys("enter")] },
  {
    ...base, name: "ratón",
    steps: [{ resize: [100, 24] }, ...Array.from({ length: 12 }, () => ({ wheel: 1 })), ...Array.from({ length: 14 }, () => ({ wheel: -1 })), ...[9, 12, 15, 18, 20, 22].map((y): Step => ({ click: [10, y] })), ...[2, 5, 14, 18, 24, 30, 36, 40, 60].flatMap((x): Step[] => [{ click: [x, 5] }, { click: [x, 6] }]),
      { click: [30, 5] }, ...Array.from({ length: 4 }, () => ({ wheel: 1 })), ...keys("shift+down", "alt+down", "shift+up", "alt+up"), ...keys("?"), { wheel: 1 }, { click: [3, 5] }, ...keys("esc", "m"), { wheel: 1 }],
  },
  {
    ...base, name: "cadena", view: { ...VIEW, chain: CHAIN },
    steps: [{ resize: [100, 30] }, ...keys("shift+tab", "shift+tab"), ...SIZES, ...keys("enter", "y", "1", "space", "m", "a", "R", "tab", "ctrl+o", "j", "enter", "y", "j", "enter", "k", "k", "enter", "c", "ctrl+o", "ctrl+o", "k", "k", "enter", "esc", "a", "R"), { fail: "revisión desconocida o sin terminar" }, ...keys("shift+tab", "shift+tab", "enter", "esc"), { fail: "" }, ...keys("esc")],
  },
  {
    ...base, name: "entregar", herdr: true,
    steps: [{ resize: [120, 30] }, { apply: { target: "claude · w1:p1" } }, ...keys("a", "j", "n", "a", "s"), ...["busy:working", "draft", "session", "no-origin", "no-agent", "elsewhere:/otra/carpeta", "branch:main", "gone:pane w1:p1 not found", "raro:x"].flatMap((refusal): Step[] => {
      const [code = "", detail = ""] = refusal.split(":");
      return [{ apply: { code, detail } }, { key: "a" }];
    }), { apply: { target: "n_ein · w1:p1" } }, { key: "a" }, { apply: { code: "no-agent" } }, ...keys("y", "space", "a")],
  },
  { ...base, name: "entregar sin Herdr", steps: [{ resize: [120, 30] }, ...keys("a", "space", "a")] },
  {
    ...base, name: "revisar de nuevo", herdr: true,
    steps: [{ resize: [120, 30] }, ...keys("R", "n", "R", "s", "R"), { review: "[ERR] :: REVIEW_FAIL :: reason: cuota agotada" }, ...keys("enter", "R", "y"), { found: { session: "otra", name: "main" } }, ...keys("R"), { found: { session: null, name: "nueva" } }, ...keys("R")],
  },
  {
    ...base, name: "en curso y novedades",
    steps: [{ resize: [100, 30] }, { view: { ...VIEW, version: "v2", latest: { id: "r3", status: "running", error: null, started: "2026-12-11T08:56:48Z" } } }, { tick: true }, ...SIZES, { tick: true }, { wait: 61_000 }, { tick: true }, ...keys("R", "j"),
      { view: { ...VIEW, version: "v3", latest: { id: "r3", status: "failed", error: "el modelo no contestó", started: "" }, findings: VIEW.findings.slice(1), picked: 0 } }, { tick: true }, { view: { ...VIEW, version: "v4", latest: { id: "r3", status: "cancelled", error: null, started: "" } } }, { tick: true }, { fail: "disco lleno" }, { tick: true }, { view: { ...NONE, version: "v5" } }, { fail: "" }, { tick: true }, ...keys("tab", "tab", "o", "y", "G", "c")],
  },
  { ...base, name: "sin revisión", view: NONE, steps: [...SIZES, ...keys("j", "k", "G", "tab", "j", "o", "tab", "enter", "/", "enter", "ctrl+d")] },
  { ...base, name: "sin hallazgos", view: CLEAN, steps: [...SIZES, ...keys("j", "tab", "j", "enter", "1", "o", "a", "tab", "n", "]", "q")] },
  { ...base, name: "no abre", fail: "previewer.db usa el esquema 9", steps: [{ resize: [80, 24] }, ...keys("j"), { tick: true }, { wheel: 1 }, { click: [3, 5] }, { paste: "x" }, ...keys("q")] },
  { ...base, name: "modelo de respaldo", view: { ...VIEW, truncated: true, run: { ...VIEW.run!, fallback: { requested: "claude-bridge/claude-opus-5-5", reason: "Claude no tiene sesión iniciada: entra con `nein claude`" }, selfReviewed: true } }, steps: [...SIZES, ...keys("tab"), ...SIZES] },
  { ...base, name: "sin especificación", view: spec({ source: "none", path: "", modified: null, note: "la rama no tiene documento de trabajo" }), steps: [{ resize: [90, 24] }, ...keys("shift+tab")] },
  { ...base, name: "solo lo nuevo", view: { ...VIEW, run: { ...VIEW.run!, since: "dddddddddddddddddddddddddddddddddddddddd", tour: VIEW.run!.tour.map((step, index) => (index === 0 ? step : { ...step, earlier: true })) } }, steps: [{ resize: [90, 40] }, ...keys("shift+tab", "/"), { text: "larga" }, ...keys("enter"), { resize: [60, 24] }] },
  { ...base, name: "riesgo declarado", view: { ...VIEW, run: { ...VIEW.run!, risk: "contratos — cambia la salida de `status`, que leen el launcher y la extensión de Pi" } }, steps: [{ resize: [60, 24] }, ...keys("shift+tab")] },
  ...([["pasa", { outcome: "passed", reason: "", head: { exitCode: 0, output: "12 pass" } }], ["regresión", { outcome: "regressed", reason: "", head: { exitCode: 1, output: Array.from({ length: 20 }, (_, index) => `línea ${index + 1} de una salida que puede ser bastante más ancha que la terminal`).join("\n") } }],
    ["sin ejecutar", { outcome: "not_run", reason: "no se pudieron instalar las dependencias con `npm ci`:\nENOENT", head: null }]] as const).map(([name, suite]): Script => (
    { ...base, name: `suite ${name}`, view: { ...VIEW, run: { ...VIEW.run!, suite: { command: "bun test", from: "Tests:", seconds: 42, base: null, ...suite } } }, steps: [{ resize: [90, 40] }, ...keys("shift+tab")] })),
  { ...base, name: "especificación del árbol", view: spec({ source: "worktree", path: "WORK.md", modified: "2026-12-11 08:00", note: "" }), steps: [{ resize: [90, 24] }, ...keys("shift+tab")] },
];

// -----------------------------------------------------------------------------
// ALEATORIOS
// -----------------------------------------------------------------------------

const KEYS = ["j", "j", "j", "k", "k", "g", "G", "tab", "shift+tab", "enter", "enter", "ctrl+d", "ctrl+u", "pgdown", "shift+down", "shift+up", "ctrl+o", "esc", "c", "n", "N", "]", "[", "1", "2", "3", "space", "x", "m", "o", "y", "r", "a", "R", "s", "/", "?", "down", "up", "home", "end", "backspace"];
const TEXTS = ["tabla", "se", "z", "línea ñ", "text"];

export function randomScript(seed: number, count: number): Script {
  let state = seed * 2_654_435_761;
  // mulberry32: la misma semilla da siempre el mismo guion.
  const random = (): number => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296; };
  const under = (limit: number): number => Math.floor(random() * limit);
  const pick = <T>(list: readonly T[]): T => list[under(list.length)]!;
  const more = [...FINDINGS, ...FINDINGS.slice(0, 3).map((f, index) => ({ ...f, id: `g${index}`, thread: `u${index}`, number: 5 + index, plain: lines(1 + under(30), "palabra suelta") }))];
  // Una sesión es de una rama o de una cadena toda su vida.
  const chain = random() < 0.4 ? CHAIN : null;
  const views: ViewModel[] = [{ ...VIEW, chain }, { ...VIEW, chain, lang: "en" }, { ...VIEW, chain, findings: more }];
  const size = (): Step => ({ resize: [pick([39, 60, 80, 100, 130, 200]), pick([12, 18, 24, 34, 50])] });
  const steps: Step[] = [size()];
  let version = 1;
  while (steps.length < count) {
    const dice = random();
    if (dice < 0.74) steps.push({ key: pick(KEYS) });
    else if (dice < 0.79) steps.push({ text: pick(TEXTS) });
    else if (dice < 0.86) steps.push({ wheel: pick([-1, 1]) });
    else if (dice < 0.92) steps.push({ click: [under(80), under(34)] });
    else if (dice < 0.95) steps.push(size());
    else if (dice < 0.97) steps.push({ view: { ...pick(views), version: `w${++version}` } }, { tick: true });
    else steps.push({ apply: pick([{ target: "claude · w1:p1" }, { code: "busy", detail: "working" }]) });
  }
  return { ...base, name: `aleatorio ${seed}`, color: random() < 0.7, herdr: random() < 0.5, view: pick(views), steps };
}

export const scripts = (random: number): Script[] => [...CURATED, ...Array.from({ length: random }, (_, seed) => randomScript(seed + 1, 110))];
/** Vistas para la salida de una vez. */
export const PRINTED: Record<string, ViewModel> = { completa: VIEW, cadena: { ...VIEW, lang: "en", chain: CHAIN }, histórica: OLD_RUN, vacía: NONE, limpia: CLEAN };
