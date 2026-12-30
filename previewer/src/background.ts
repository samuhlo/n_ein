// =============================================================================
// [FLOW] REVISAR SIN ESPERAR
// La lanza el agente al cerrar un encargo de riesgo alto. La orden vuelve en
// cuanto la revisión está en marcha; ella sigue en un proceso propio, aunque se
// cierre la sesión que la pidió, y al acabar avisa por Herdr. Si la rama ya tiene
// una en marcha sobre otros commits, espera su turno: ningún encargo de riesgo
// se queda sin revisar. No abre nada ni envía hallazgos: eso lo decide el usuario.
// =============================================================================

import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { channelDir } from "../../pi-package/models.ts";
import { review, type ReviewOptions, type ReviewOutcome } from "./engine.ts";
import { resolveRange, tryGit, type Range } from "./git.ts";
import { sameCommits } from "./scope.ts";
import { BusyError, ReviewStore, type Queued, type Run } from "./store.ts";
import { Herdr } from "./tui/herdr.ts";
import { originsPath, rememberOrigin } from "./tui/origin.ts";

export type Launch = { packageRoot: string; project: string; base?: string; head?: string; pr?: string; risk?: string; full?: boolean };

const START_MS = 20_000;
/** Cada cuánto mira si le toca. */
const TURN_MS = 1_000;
const LOG_BYTES = 1 << 20;
const RISK_LIMIT = 300;

/** El riesgo declarado, en una línea: se guarda, se enseña y viaja en el prompt del revisor. */
export const riskLine = (text: string): string => text.replace(/[\s\p{Cc}]+/gu, " ").trim().slice(0, RISK_LIMIT);

const logPath = (packageRoot: string): string => join(channelDir(packageRoot), "previewer", "background.log");

/** Si `run` ya mira lo que se pide. Una de solo lo nuevo no vale por la rama entera. */
const covers = (run: Run | null, range: Range, full = false): boolean => sameCommits(run, range) && (!full || run!.since === null);

/** Lanza la revisión y dice en qué quedó; falla si no llegó a empezar. */
export async function launch({ packageRoot, project, base, head, pr, risk, full }: Launch): Promise<string> {
  const range = resolveRange(project, { base, head }), name = range.branch || `detached@${range.headSha.slice(0, 12)}`;
  const said = (what: string, ...more: string[]): string => [`// 003 REVISOR · ${what} · ${name}`, ...more.map((line) => `▏ ${line}`)].join("\n");
  const store = ReviewStore.forPackage(packageRoot);
  try {
    // RUIDO -> Cerrar otra vez el mismo encargo no paga otra revisión de lo mismo; `review` a secas sí la repite.
    const already = (): string | null => {
      const session = store.findSession(range.repo, name), sha = range.headSha.slice(0, 12);
      if (!session) return null;
      if (covers(store.running(session.id), range, full)) return said(`${sha} ya se está revisando`);
      const queued = store.queued(session.id);
      if (sameCommits(queued, range) && (!full || queued!.full)) return said(`${sha} ya está en cola`);
      return store.runs(session.id).some((run) => run.status === "done" && covers(run, range, full)) ? said(`${sha} ya está revisado`, "nein previewer la abre") : null;
    };
    const before = already();
    if (before) return before;

    const path = logPath(packageRoot);
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const log = openSync(path, existsSync(path) && statSync(path).size > LOG_BYTES ? "w" : "a", 0o600), from = statSync(path).size;
    const { N_EIN_SYSTEM_TMPDIR: system } = process.env;
    const child = spawn(process.execPath, [join(packageRoot, "previewer/src/cli.ts"), "review", "--no-open", "--project", range.repo,
      `--detached=${JSON.stringify(range)}`,
      ...Object.entries({ pr, risk }).flatMap(([key, value]) => (value ? [`--${key}=${value}`] : [])), ...(full ? ["--full"] : [])], {
      // BLINDAJE -> Grupo propio: quien mate los comandos del agente no la alcanza. Y el temporal del sistema, porque
      // el de la sesión se borra cuando ella termina.
      cwd: range.repo, detached: true, stdio: ["ignore", log, log], env: { ...process.env, ...(system ? { TMPDIR: system } : {}) },
    });
    closeSync(log);
    let ended = false, code: number | null = null;
    child.once("error", () => { ended = true; });
    child.once("exit", (status) => { ended = true; code = status; });
    const mine = () => {
      const opened = store.findSession(range.repo, name);
      return opened ? store.runs(opened.id).find((run) => run.owner?.pid === child.pid && run.status !== "failed") : undefined;
    };
    const waiting = (): boolean => { const opened = store.findSession(range.repo, name); return !!opened && store.queued(opened.id)?.owner.pid === child.pid; };
    for (const limit = Date.now() + START_MS; !ended && !mine() && !waiting() && Date.now() < limit;) await Bun.sleep(100);
    if (ended && !mine()) {
      // Otra sesión pidió lo mismo, o algo más nuevo, entre la consulta y el arranque: la suya vale por las dos.
      const now = already() ?? (code === 0 ? said("la lleva otra revisión más nueva de la rama") : null);
      if (now) return now;
      const lines = readFileSync(path).subarray(from).toString("utf8").trim().split("\n");
      throw new Error(lines.findLast((line) => line.startsWith("[ERR]"))?.replace(/^.*? reason: /, "") || `la revisión terminó sin empezar (${path})`);
    }
    child.unref();
    const herdr = Herdr.detect();
    // Sin poder apuntar a quién la pidió, la revisión sigue: `a` dirá que no lo sabe.
    if (herdr?.pane) try { rememberOrigin(herdr, { session: null, name, repo: range.repo }, originsPath(packageRoot)); } catch { /* queda la frase */ }
    const loose = (tryGit(range.repo, "status", "--porcelain") ?? "").split("\n").filter(Boolean).length;
    const unseen = loose > 0 && !head ? [`${loose} ${loose === 1 ? "archivo" : "archivos"} sin commit que esta revisión no ve`] : [];
    const opened = store.findSession(range.repo, name), running = opened && store.running(opened.id);
    if (running && waiting()) return said("en cola", `ahora se revisa ${running.headSha.slice(0, 12)}; al acabar empieza sola con ${range.headSha.slice(0, 12)}`, ...unseen);
    const since = mine()?.since;
    return said("revisando en segundo plano", since ? `mira lo nuevo desde ${since.slice(0, 12)}, ya revisado, y lo que quedó abierto; con --full, la rama entera` : "mira la rama entera", "tarda unos minutos y sigue aunque cierres la sesión; nein previewer la abre y nein previewer stop la para", ...unseen);
  } finally {
    store.close();
  }
}

/** Revisa los commits fijados cuando le toque; null si otra ya los lleva, una más nueva ocupó su sitio en la cola o la vaciaron. */
export async function reviewInTurn(options: ReviewOptions & { range: Range; signal: AbortSignal; risk: string }): Promise<ReviewOutcome | null> {
  const { range, signal, risk, full } = options, name = range.branch || `detached@${range.headSha.slice(0, 12)}`;
  const store = ReviewStore.forPackage(options.packageRoot);
  try {
    const { id } = store.openSession({ repo: range.repo, branch: name, prUrl: options.prUrl });
    // Casi siempre no hay a quién esperar: se intenta y solo se hace cola si la rama está ocupada.
    let waiting: Queued | null = null;
    while (true) {
      store.reap();
      // RUIDO -> Dos sesiones pueden pedir lo mismo a la vez: la segunda lo descubre aquí, ya con la primera apuntada.
      if (store.runs(id).some((run) => (run.status === "running" || run.status === "done") && covers(run, range, waiting?.full ?? full))) {
        if (waiting) store.dequeue(id, waiting);
        return null;
      }
      try {
        return await review({ ...options, risk: riskLine(waiting?.risk ?? risk), full: waiting?.full ?? full, store, turn: waiting ?? undefined });
      } catch (error) {
        if (!(error instanceof BusyError)) throw error;
        if (covers(store.running(id), range, full)) continue;
      }
      waiting ??= store.enqueue(id, range, risk, full);
      while (store.running(id)) {
        await Bun.sleep(TURN_MS);
        if (signal.aborted || !store.holds(id, waiting)) { store.dequeue(id, waiting); return null; }
        store.reap();
      }
      if (!store.holds(id, waiting)) return null;
    }
  } finally {
    store.close();
  }
}

/** Avisa de que terminó. Una parada a propósito no se anuncia, y sin Herdr lo dice el carril. */
export async function announce({ session, run, findings }: ReviewOutcome): Promise<void> {
  if (run.status === "cancelled") return;
  const count = findings.filter((item) => item.current).length;
  const body = run.status !== "done" ? `no terminó: ${run.error ?? "sin motivo"}` : [run.suite?.outcome === "regressed" ? "la suite falla por la rama" : "", count === 0 ? "sin hallazgos" : `${count} ${count === 1 ? "hallazgo" : "hallazgos"}`, "nein previewer"].filter(Boolean).join(" · ");
  await Herdr.detect()?.notify(`revisor · ${basename(session.repo)}/${session.branch}`, body).catch(() => {});
}
