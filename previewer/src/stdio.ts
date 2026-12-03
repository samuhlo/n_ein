// =============================================================================
// [FLOW] CANAL STDIO DEL REVISOR
// La TUI de Go arranca `n-ein-previewer serve --stdio` y le habla en líneas de
// JSON: una petición, una respuesta con el mismo id, en orden. Sin puerto ni
// token: el canal es la tubería privada entre los dos procesos. stdout lleva
// solo protocolo; el proceso termina cuando la TUI cierra su entrada.
// =============================================================================

import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { loadLang } from "../../pi-package/lang.ts";
import { ChainStore } from "./chains.ts";
import { current } from "./git.ts";
import { ReviewStore, runDirOf, VERDICTS, type Verdict } from "./store.ts";
import { buildView, versionOf, type Lang, type PatchCache, type ViewModel } from "./view-model.ts";

export type Response = { id: unknown; ok: true; result: unknown } | { id: unknown; ok: false; error: string };
export type Dispatch = (request: Record<string, unknown>) => Promise<Response>;

const REASON_LIMIT = 500;
/** Basta el final del registro para saber qué hace el revisor; puede pesar varios MB. */
const TAIL_BYTES = 512 * 1024;
const text = (value: unknown): string | null => (typeof value === "string" ? value : null);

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

export function createDispatcher(options: { packageRoot: string; store: ReviewStore; lang: Lang }): Dispatch {
  const { store } = options;
  const patches: PatchCache = new Map();
  const view = (sessionId: string, run?: string | null): ViewModel => {
    const data = buildView(store, sessionId, { packageRoot: options.packageRoot, lang: options.lang, run, patches });
    if (data) return data;
    throw new Error(store.session(sessionId) ? "revisión desconocida o sin terminar" : "sesión desconocida");
  };
  const finding = (value: unknown) => {
    const item = store.finding(text(value) ?? "");
    if (!item) throw new Error("hallazgo desconocido");
    return item;
  };

  const operations: Record<string, (request: Record<string, unknown>) => unknown> = {
    view: (request) => view(text(request.session) ?? "", text(request.run)),
    version: (request) => {
      const version = versionOf(store, text(request.session) ?? "");
      if (version === null) throw new Error("sesión desconocida");
      return { version };
    },
    progress: (request) => {
      const run = store.run(text(request.run) ?? "");
      if (!run) throw new Error("revisión desconocida");
      return { status: run.status, started: run.started, activity: lastActivity(join(runDirOf(options.packageRoot, run.id), "events.jsonl")) };
    },
    // La sesión de la rama actual, o de una cadena por su nombre; leer no la crea.
    find: (request) => {
      const { repo, branch } = current(text(request.project) ?? process.cwd());
      const chain = text(request.chain);
      const session = chain ? new ChainStore(store).find(repo, chain) : store.findSession(repo, branch);
      return { session: session?.id ?? null, name: chain ? `cadena ${chain}` : branch, repo };
    },
    rate: (request) => {
      const verdict = VERDICTS.find((item): item is Verdict => item === request.verdict);
      if (!verdict) throw new Error("valoración desconocida");
      const item = finding(request.finding);
      const reason = text(request.reason);
      store.rate(item.id, verdict, reason === null ? null : reason.slice(0, REASON_LIMIT));
      return view(item.sessionId);
    },
    select: (request) => {
      if (typeof request.selected !== "boolean") throw new Error("selected debe ser true o false");
      const item = finding(request.finding);
      // BLINDAJE -> Lo resuelto ya no vuelve a n_ein: el traspaso tampoco lo enviaría.
      if (request.selected && item.status === "resolved") throw new Error("un hallazgo resuelto ya no se envía a corregir");
      store.select(item.id, request.selected);
      return view(item.sessionId);
    },
  };

  return async (request) => {
    const id = request.id ?? null;
    const operation = operations[text(request.op) ?? ""];
    if (!operation) return { id, ok: false, error: "operación desconocida" };
    try {
      return { id, ok: true, result: await operation(request) };
    } catch (error) {
      return { id, ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

/** Una línea de la TUI: se responde siempre, también si no se entiende. */
export async function respond(dispatch: Dispatch, line: string): Promise<Response> {
  let request: unknown;
  try {
    request = JSON.parse(line);
  } catch {
    return { id: null, ok: false, error: "petición ilegible" };
  }
  if (typeof request !== "object" || request === null || Array.isArray(request)) return { id: null, ok: false, error: "petición ilegible" };
  return dispatch({ ...request });
}

export async function serveStdio(packageRoot: string): Promise<void> {
  const store = ReviewStore.forPackage(packageRoot);
  const dispatch = createDispatcher({ packageRoot, store, lang: loadLang(packageRoot).chat });
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      if (!line.trim()) continue;
      process.stdout.write(`${JSON.stringify(await respond(dispatch, line))}\n`);
    }
  } finally {
    store.close();
  }
}
