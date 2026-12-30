// =============================================================================
// [UI] EL REVISOR EN LA LÍNEA DE ESTADO
// Una revisión en segundo plano no tiene pantalla: aquí se ve cuánto lleva y,
// al acabar, cuántos hallazgos esperan. Pregunta por la revisión de la rama, o
// por la del worktree donde se lanzó, y solo repite mientras está en marcha.
// =============================================================================

import { execFile } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

/** Lo que se usa de `n-ein-previewer status`. */
export type ReviewerState = { branch: string; running: { started: string } | null; queued: { head: string } | null; last: { status: string } | null; unrated: number };

const STATUS = "nein-reviewer";
const BIN = resolve(dirname(fileURLToPath(import.meta.url)), "../../bin/n-ein-previewer");
const EVERY_MS = 15_000;
const TIMEOUT_MS = 10_000;
/** Consultas fallidas seguidas antes de dejar de seguir una revisión. */
const GIVE_UP = 4;
/** La línea con la que la orden dice de qué rama es la revisión que lanzó. */
const LAUNCHED = /^\/\/ 003 REVISOR · .+ · (\S+)$/m;
const run = promisify(execFile);

/** `witnessed`: se vio en marcha en esta sesión, así que su final interesa aunque no haya nada que valorar. */
export function reviewerText({ running, queued, last, unrated }: ReviewerState, now: number, witnessed: boolean): string | undefined {
  if (running) {
    const minutes = Math.floor((now - Date.parse(running.started)) / 60_000);
    return `revisor · ${minutes > 0 ? `${minutes} min` : "empezando"}${queued ? " · otra en cola" : ""}`;
  }
  if (queued && !witnessed) return "revisor · en cola";
  if (witnessed && last?.status === "failed") return "revisor · no terminó";
  // Cabe en el carril más estrecho de `nein tui`, 32 columnas, también con dos cifras.
  if (unrated > 0) return `revisor · ${unrated} por valorar`;
  return witnessed && last?.status === "done" ? "revisor · sin hallazgos" : undefined;
}

export default function (pi: ExtensionAPI, { bin = BIN, everyMs = EVERY_MS }: { bin?: string; everyMs?: number } = {}) {
  // La revisión que se sigue es la de una rama en una carpeta: cambiar de rama no cambia cuál es.
  let project = "", branch = "", witnessed = false, turn = 0, failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const rest = (): void => { clearTimeout(timer); turn++; };

  const refresh = async (ctx: ExtensionContext): Promise<void> => {
    if (!ctx.hasUI) return;
    rest();
    const mine = turn;
    const state = await run(bin, ["status", "--project", project || ctx.cwd, ...(branch ? ["--branch", branch] : [])], { timeout: TIMEOUT_MS })
      .then(({ stdout }) => JSON.parse(stdout) as ReviewerState).catch(() => undefined);
    // RUIDO -> Entre tanto se preguntó otra vez, o la sesión se cerró: vale la respuesta más nueva.
    if (mine !== turn) return;
    failures = state ? 0 : failures + 1;
    const again = (): void => { timer = setTimeout(() => void refresh(ctx), everyMs); timer.unref(); };
    // BLINDAJE -> Un fallo suelto no termina la revisión: se deja lo que se veía y se vuelve a preguntar.
    if (!state && witnessed && failures < GIVE_UP) return again();
    // Un worktree que ya no está deja paso a la carpeta de la sesión.
    if (!state) { project = branch = ""; witnessed = false; }
    const text = state && reviewerText(state, Date.now(), witnessed || state.running !== null);
    ctx.ui.setStatus(STATUS, text);
    if (state?.running) {
      witnessed = true;
      branch = state.branch;
      again();
      return;
    }
    if (state && witnessed) {
      witnessed = false;
      if (text) ctx.ui.notify(`${text} · nein previewer`, state.last?.status === "failed" ? "warning" : "info");
    }
    // La que esperaba empieza en un momento: se sigue con ella. Si no hay, vuelve a contar la rama de la carpeta.
    if (state?.queued) again();
    else project = branch = "";
  };

  /** La carpeta donde está sacada esa rama: el agente pudo lanzarla en otro worktree. */
  const placeOf = async (cwd: string, branch: string): Promise<string> => {
    const { stdout } = await run("git", ["-C", cwd, "worktree", "list", "--porcelain"], { timeout: TIMEOUT_MS }).catch(() => ({ stdout: "" }));
    const held = stdout.split("\n\n").find((entry) => entry.split("\n").includes(`branch refs/heads/${branch}`));
    return /^worktree (.+)$/m.exec(held ?? "")?.[1] ?? "";
  };

  pi.on("session_start", (_event, ctx) => { project = branch = ""; witnessed = false; return refresh(ctx); });
  pi.on("tool_execution_end", async (event, ctx) => {
    if (event.toolName !== "bash" || !ctx.hasUI) return;
    const content: unknown = event.result?.content;
    const said = Array.isArray(content) ? content.map((part: { text?: unknown }) => (typeof part?.text === "string" ? part.text : "")).join("\n") : "";
    const launched = LAUNCHED.exec(said)?.[1];
    if (!launched) return;
    project = await placeOf(ctx.cwd, launched);
    branch = launched;
    await refresh(ctx);
  });
  pi.on("agent_end", (_event, ctx) => refresh(ctx));
  pi.on("session_shutdown", rest);
}
