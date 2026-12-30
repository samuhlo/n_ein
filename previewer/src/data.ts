// =============================================================================
// [API] LO QUE LA TUI PIDE AL ALMACÉN
// La vista de una sesión y las decisiones de quien revisa. Cada decisión
// devuelve la vista entera, ya con sus marcas y contadores.
// =============================================================================

import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import { ChainStore } from "./chains.ts";
import { current } from "./git.ts";
import { runDirOf, type ReviewStore, type RunStatus, type StoredFinding, type Verdict } from "./store.ts";
import { buildView, versionOf, type Lang, type PatchCache, type ViewModel } from "./view-model.ts";

/** La sesión de la rama (o de la cadena) del proyecto; null si no hay revisiones. */
export type Found = { session: string | null; name: string; repo: string };
/** Lo que el revisor está haciendo en una revisión en curso. */
export type Progress = { status: RunStatus; started: string; activity: string | null };

const REASON_LIMIT = 500;
/** Basta el final del registro para saber qué hace el revisor; puede pesar varios MB. */
const TAIL_BYTES = 512 * 1024;

/** La última herramienta que empezó el revisor, con su argumento principal: «bash · bun test». */
export function lastActivity(eventsPath: string): string | null {
  let tail = "";
  try {
    const fd = openSync(eventsPath, "r");
    try {
      const size = fstatSync(fd).size;
      const length = Math.min(size, TAIL_BYTES);
      const buffer = Buffer.alloc(length);
      readSync(fd, buffer, 0, length, size - length);
      tail = buffer.toString("utf8");
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
  const lines = tail.split("\n");
  for (let index = lines.length - 1; index >= 0; index--) {
    let event: unknown;
    try {
      event = JSON.parse(lines[index]!);
    } catch {
      continue;
    }
    if (typeof event !== "object" || event === null || !("type" in event) || event.type !== "tool_execution_start") continue;
    const { toolName, args } = event as { toolName?: unknown; args?: Record<string, unknown> };
    const main = [args?.path, args?.command, args?.query, args?.pattern].find((value) => typeof value === "string") as string | undefined;
    const name = typeof toolName === "string" ? toolName : "herramienta";
    return main ? `${name} · ${main.replace(/\s+/g, " ").slice(0, 160)}` : name;
  }
  return null;
}

export class ReviewData {
  private readonly patches: PatchCache = new Map();
  constructor(private readonly store: ReviewStore, private readonly packageRoot: string, private readonly lang: Lang) {}

  /** Leer no crea la sesión. */
  find(project: string, chain = ""): Found {
    const { repo, branch } = current(project);
    const session = chain ? new ChainStore(this.store).find(repo, chain) : this.store.findSession(repo, branch);
    return { session: session?.id ?? null, name: chain ? `cadena ${chain}` : branch, repo };
  }

  /** La última revisión terminada de la sesión o, con `run`, esa como evidencia histórica. */
  view(session: string, run = ""): ViewModel {
    const data = buildView(this.store, session, { packageRoot: this.packageRoot, lang: this.lang, run: run || null, patches: this.patches });
    if (data) return data;
    throw new Error(this.store.session(session) ? "revisión desconocida o sin terminar" : "sesión desconocida");
  }

  version(session: string): string {
    const version = versionOf(this.store, session);
    if (version === null) throw new Error("sesión desconocida");
    return version;
  }

  progress(id: string): Progress {
    // Con la TUI abierta nadie más relee el almacén: si quien revisaba murió, se sabe aquí.
    this.store.reap();
    const run = this.store.run(id);
    if (!run) throw new Error("revisión desconocida");
    return { status: run.status, started: run.started, activity: lastActivity(join(runDirOf(this.packageRoot, run.id), "events.jsonl")) };
  }

  rate(finding: string, verdict: Verdict, reason: string): ViewModel {
    const { id, sessionId } = this.finding(finding);
    this.store.rate(id, verdict, reason.slice(0, REASON_LIMIT));
    return this.view(sessionId);
  }

  select(finding: string, selected: boolean): ViewModel {
    const { id, sessionId, status } = this.finding(finding);
    // GUARD -> Lo resuelto ya no vuelve a n_ein: el traspaso tampoco lo enviaría.
    if (selected && status === "resolved") throw new Error("un hallazgo resuelto ya no se envía a corregir");
    this.store.select(id, selected);
    return this.view(sessionId);
  }

  private finding(id: string): StoredFinding {
    const item = this.store.finding(id);
    if (!item) throw new Error("hallazgo desconocido");
    return item;
  }
}
