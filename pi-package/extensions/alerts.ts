// =============================================================================
// [FLOW] AVISOS DE LA SESIÓN INTERACTIVA
// Pi emite los mismos eventos en su terminal y detrás de nein tui. Los procesos
// sin interfaz y los Pi hijos no son dueños del panel de Herdr.
// =============================================================================
import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

type State = "idle" | "working" | "blocked";
type Hook = "UserPromptSubmit" | "PermissionRequest" | "PermissionResolved" | "AgentEnd" | "SessionEnd";
const finished = "n_ein · Turno terminado";
const waiting = "n_ein · Esperando respuesta";

function request(path: string, method: string, params: object): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const id = `herdr:pi:${crypto.randomUUID()}`;
    const socket = createConnection(path);
    const finish = (result?: unknown): void => {
      clearTimeout(timer);
      socket.destroy();
      if (result === undefined) reject(new Error("Herdr no confirmó la petición"));
      else resolve(result);
    };
    const timer = setTimeout(finish, 450);
    let buffer = "";
    socket.setEncoding("utf8");
    socket.once("error", () => finish());
    socket.once("end", () => finish());
    socket.once("connect", () => socket.write(JSON.stringify({ id, method, params }) + "\n"));
    socket.on("data", (part) => {
      buffer += part;
      if (buffer.length > 65536) return finish();
      const end = buffer.indexOf("\n");
      if (end < 0) return;
      try {
        const reply: unknown = JSON.parse(buffer.slice(0, end));
        if (record(reply) && reply.id === id) return finish(reply.result);
      } catch {
        // Una respuesta inválida no confirma que el panel esté en segundo plano.
      }
      finish();
    });
  });
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

type Panel = { report: (state: State, notify: boolean) => Promise<void>; release?: () => Promise<void> };

function herdr(ctx: ExtensionContext, reason: string): Panel | undefined {
  const { HERDR_ENV, HERDR_SOCKET_PATH: path, HERDR_PANE_ID: pane } = process.env;
  if (HERDR_ENV !== "1" || !path || !pane) return;
  let seq = Date.now() * 1000;
  const notice = async (state: State): Promise<void> => {
    const result = await request(path, "pane.get", { pane_id: pane });
    if (!record(result) || !record(result.pane) || result.pane.focused !== false) return;
    // Por SSH la notificación del sistema puede aparecer en el servidor, no en la terminal.
    await request(path, "notification.show", { title: state === "blocked" ? waiting : finished, sound: "none" });
  };
  if (ctx.mode === "rpc") {
    // BLINDAJE -> Detrás de nein tui Pi corre fuera del grupo en primer plano del panel: Herdr no
    // ve su proceso y descarta el origen oficial herdr:pi. Un origen propio no depende del proceso,
    // así que tampoco se borra solo: se suelta al cerrar.
    const identity = { pane_id: pane, source: "custom:n_ein", agent: "n_ein-tui" };
    return {
      report: async (state, notify) => {
        await request(path, "pane.report_agent", { ...identity, seq: ++seq, state });
        if (notify) await notice(state);
      },
      release: async () => { await request(path, "pane.release_agent", { ...identity, seq: ++seq }); },
    };
  }
  const file = ctx.sessionManager.getSessionFile();
  const identity = {
    pane_id: pane, source: "herdr:pi", agent: "pi",
    ...(file ? { agent_session_path: file } : { agent_session_id: ctx.sessionManager.getSessionId() }),
  };
  let first = true;
  return {
    report: async (state, notify) => {
      if (first) {
        first = false;
        await request(path, "pane.report_agent_session", { ...identity, seq: ++seq, session_start_source: reason });
      }
      await request(path, "pane.report_agent", { ...identity, seq: ++seq, state });
      if (notify) await notice(state);
    },
  };
}

function moshi(session: string, cwd: string, event: Hook): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("moshi-hook", ["pi-hook"], { cwd, stdio: ["pipe", "ignore", "ignore"], timeout: 1500, killSignal: "SIGKILL" });
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error("Falló moshi-hook"));
    });
    child.stdin.on("error", () => {});
    // No entregar a Moshi la transcripción, la pregunta ni el comando pendiente.
    child.stdin.end(JSON.stringify({
      hook_event_name: event, session_id: session, cwd,
      ...(event === "AgentEnd" ? { last_assistant_message: finished } : {}),
    }) + "\n");
  });
}

export default function alerts(pi: ExtensionAPI): void {
  let send: ((state: State | undefined, hook?: Hook) => void) | undefined;
  let release: (() => Promise<void>) | undefined;
  let panel = Promise.resolve();
  let phone = Promise.resolve();
  let active = false;
  let blocked = false;
  let aborted = false;

  pi.on("session_start", (event, ctx) => {
    if (process.env.N_EIN_RESUME_OWNER !== String(process.ppid) || ctx.mode !== process.env.N_EIN_SESSION_UI) return;
    if (ctx.mode !== "tui" && ctx.mode !== "rpc") return;
    const target = herdr(ctx, event.reason);
    const report = target?.report;
    release = target?.release;
    const mobile = process.env.N_EIN_MOSHI === "1";
    if (!report && !mobile) return;
    const session = ctx.sessionManager.getSessionId();
    const cwd = ctx.cwd;
    const warned = new Set<string>();
    const ui = ctx.ui;
    const warn = (message: string): void => {
      if (!send || warned.has(message)) return;
      warned.add(message);
      ui.notify(message, "warning");
    };
    // Mantener el orden de cada destino sin que un receptor lento retrase el otro ni a Pi.
    send = (state, hook) => {
      if (report && state) {
        const notify = hook === "PermissionRequest" || hook === "AgentEnd";
        panel = panel.then(() => report(state, notify))
          .catch(() => warn("Herdr no confirmó los avisos. Comprueba el panel y el socket de esta sesión."));
      }
      if (mobile && hook) {
        phone = phone.then(() => moshi(session, cwd, hook))
          .catch(() => warn("Moshi no confirmó los avisos. Comprueba moshi-hook y su servicio en este equipo."));
      }
    };
    active = !ctx.isIdle();
    send(active ? "working" : "idle");
  });
  pi.on("agent_start", () => {
    if (active) return;
    active = true;
    aborted = false;
    send?.("working", "UserPromptSubmit");
  });
  pi.on("ui_prompt_start", () => {
    if (!active || blocked) return;
    blocked = true;
    send?.("blocked", "PermissionRequest");
  });
  pi.on("ui_prompt_end", () => {
    if (!blocked) return;
    blocked = false;
    send?.("working", "PermissionResolved");
  });
  pi.on("agent_end", (event) => {
    const last = event.messages.at(-1);
    aborted = last?.role === "assistant" && last.stopReason === "aborted";
  });
  pi.on("agent_settled", (_event, ctx) => {
    if (!active || !ctx.isIdle()) return;
    active = blocked = false;
    send?.("idle", aborted ? undefined : "AgentEnd");
  });
  pi.on("session_shutdown", async () => {
    if (!send) return;
    send(active ? "idle" : undefined, "SessionEnd");
    send = undefined;
    // Sin interfaz que avise ya: si Herdr no lo confirma, el panel se corrige al abrir otra sesión.
    if (release) panel = panel.then(release).catch(() => {});
    release = undefined;
    await Promise.all([panel, phone]);
  });
}
