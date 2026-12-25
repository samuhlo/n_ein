// =============================================================================
// [AUTH] PERMISOS DE LA SESIÓN
// Pi ejecuta lo que pide el modelo sin preguntar. Según el modo elegido, aquí
// se deja pasar, se pregunta al usuario, se consulta al modelo que revisa o se
// devuelve al agente con el motivo. Sin interfaz que pregunte, se detiene.
// =============================================================================

import { realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { loadLang } from "../lang.ts";
import type { Danger, GuardContext } from "./guard-core.ts";
import { jobCommand } from "./jobs-tools.ts";
import { available, decide, modeNamed, nextMode, PLANNING, shellOf, type Call, type Mode, type Verdict } from "./permission-core.ts";
import { MODE_STATUS, modeLabel, modeTone, permissionWords } from "./permission-words.ts";
import { review } from "./risk-review.ts";

// Los límites de Claude Code: tras tantos bloqueos, automático deja de decidir y pregunta.
const BLOCKS_IN_A_ROW = 3, BLOCKS_IN_ALL = 20;
const PREVIEW_LINES = 14;

type Outcome = { block: true; reason: string } | undefined;

// Pi trabaja con rutas reales: en macOS el temporal `/var/…` es `/private/var/…`. El lanzador da a
// Pi una carpeta propia como TMPDIR; el temporal del sistema llega en N_EIN_SYSTEM_TMPDIR.
function scratchDirs(): string[] {
  const dirs = [tmpdir(), process.env.TMPDIR, process.env.N_EIN_SYSTEM_TMPDIR, "/tmp"].filter((dir): dir is string => Boolean(dir));
  return [...new Set(dirs.flatMap((dir) => {
    try {
      return [dir, realpathSync(dir)];
    } catch {
      return [dir];
    }
  }))];
}

function language(): string {
  try { return loadLang(resolve(dirname(fileURLToPath(import.meta.url)), "../..")).chat; } catch { return "es"; }
}

const shown = (text: string): string => text.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, (char) => JSON.stringify(char).slice(1, -1));
const short = (text: string): string => {
  const lines = shown(text).split("\n");
  return lines.length > PREVIEW_LINES ? [...lines.slice(0, PREVIEW_LINES), `… +${lines.length - PREVIEW_LINES}`].join("\n") : lines.join("\n");
};

/** Lo que se va a escribir, para decidir sin abrir el fichero. */
function change({ input }: Call): string {
  const { path, content, edits } = input;
  const signed = (sign: string, text: unknown): string[] => String(text ?? "").split("\n").map((line) => `${sign} ${line}`);
  const list: unknown[] = Array.isArray(edits) ? edits : [input];
  const body = typeof content === "string" ? signed("+", content)
    : list.flatMap((one) => {
      const { oldText, newText } = (one ?? {}) as { oldText?: unknown; newText?: unknown };
      return [...signed("-", oldText), ...signed("+", newText)];
    });
  return `${shown(String(path ?? ""))}\n${short(body.join("\n"))}`;
}

export default function (pi: ExtensionAPI): void {
  const w = permissionWords(language());
  let mode: Mode = "auto", bypass = false, inARow = 0, inAll = 0;
  const allowed = new Set<string>();
  const jobs = new Map<string, string>();

  const show = (ctx: ExtensionContext): void => {
    if (!ctx.hasUI) return;
    const label = modeLabel(mode, w);
    // `nein tui` pone su color y su tecla; en Pi los lleva el propio texto.
    if (ctx.mode !== "tui") return ctx.ui.setStatus(MODE_STATUS, label);
    const { theme } = ctx.ui;
    const [bar, name] = ({ works: ["warning", "text"], waits: ["dim", "muted"], open: ["error", "error"] } as const)[modeTone(mode)];
    ctx.ui.setStatus(MODE_STATUS, `${theme.fg(bar, label.slice(0, 2))}${theme.fg(name, label.slice(2))} ${theme.fg("dim", "(shift+tab)")}`);
  };
  const enter = (next: Mode, ctx: ExtensionContext): void => {
    mode = next;
    inARow = 0;
    pi.events.emit("n_ein:read-only", mode === "plan");
    show(ctx);
  };

  // ---------------------------------------------------------------------------
  // [UI] CAMBIAR DE MODO
  // ---------------------------------------------------------------------------

  pi.registerFlag("permission-mode", { type: "string", description: "Modo de permisos al abrir: auto, manual, acceptEdits, plan, dontAsk o bypassPermissions" });
  pi.registerFlag("dangerously-skip-permissions", { type: "boolean", default: false, description: "Abrir sin permisos ni revisión: solo en contenedores o máquinas aisladas" });

  const choose = async (ctx: ExtensionContext): Promise<void> => {
    if (!ctx.hasUI) return;
    const modes = [...available(bypass)].sort((a, b) => Number(b === mode) - Number(a === mode));
    const options = modes.map((one) => `${w.modes[one].name} — ${w.modes[one].note}`);
    const next = modes[options.indexOf((await ctx.ui.select(`${w.choose} · ${w.modes[mode].name}`, options)) ?? "")];
    if (!next) return;
    // Elegirlo aquí empieza de cero; con shift+tab se conserva lo ya permitido.
    allowed.clear();
    enter(next, ctx);
  };
  const cycle = (ctx: ExtensionContext): void => enter(nextMode(mode, bypass), ctx);
  pi.registerCommand("permisos", {
    description: "Cambiar el modo de permisos",
    handler: async (args, ctx) => {
      const wanted = args.trim();
      if (!wanted) return choose(ctx);
      if (wanted === "siguiente") return cycle(ctx);
      const next = modeNamed(wanted);
      if (!next || next === "dontAsk") return ctx.ui.notify(`${w.unknown}: ${wanted}`, "warning");
      if (next === "bypass" && !bypass) return ctx.ui.notify(w.bypassClosed, "warning");
      enter(next, ctx);
    },
  });
  pi.registerShortcut("alt+p", { description: "Elegir el modo de permisos", handler: choose });
  pi.registerShortcut("shift+tab", { description: "Pasar al siguiente modo de permisos", handler: cycle });

  pi.on("session_start", (_event, ctx) => {
    const flag = pi.getFlag("permission-mode");
    const asked = typeof flag === "string" ? modeNamed(flag) : undefined;
    // FAIL CLOSED -> Un modo mal escrito no puede acabar en uno más abierto del que se pidió.
    const start = typeof flag === "string" ? asked ?? "manual" : "auto";
    bypass = pi.getFlag("dangerously-skip-permissions") === true || asked === "bypass";
    if (typeof flag === "string" && !asked && ctx.hasUI) ctx.ui.notify(w.unsafeFlag, "warning");
    allowed.clear();
    jobs.clear();
    inAll = 0;
    enter(bypass && typeof flag !== "string" ? "bypass" : start, ctx);
  });

  // ---------------------------------------------------------------------------
  // [FLOW] PLAN
  // ---------------------------------------------------------------------------

  pi.on("before_agent_start", ({ systemPromptOptions }) => {
    // MOTIVO -> Una sección propia llega al modelo como un cambio y no rehace el prompt ni su caché.
    if (mode === "plan") systemPromptOptions.sections.plan_mode = PLANNING;
    else delete systemPromptOptions.sections.plan_mode;
  });
  pi.registerTool({
    name: "nein_plan",
    label: "Plan",
    description: "Only in plan mode: ask the user to approve the plan you have just written in your reply. Approval ends plan mode and authorizes building it.",
    parameters: Type.Object({ summary: Type.String({ description: "What will be built, in 1-6 short lines, in the user's language" }) }),
    async execute(_id, { summary }, signal, _update, ctx) {
      const say = (text: string) => ({ content: [{ type: "text" as const, text }], details: undefined });
      if (mode !== "plan") return say("The session is not in plan mode: there is nothing to approve here.");
      if (!ctx.hasUI) return say("This session cannot ask the user. End with the plan so the user can read it.");
      // GUARD -> Lo aprobado se da por autorizado entero: tiene que verse entero.
      if (summary.split("\n").length > PREVIEW_LINES) return say(`The summary is too long to show: use at most ${PREVIEW_LINES} lines and keep the detail in your reply.`);
      const answer = await ctx.ui.select(`${w.plan}\n${shown(summary)}`, [w.planAuto, w.planManual, w.planMore], { signal });
      if (answer === w.planAuto || answer === w.planManual) {
        enter(answer === w.planAuto ? "auto" : "manual", ctx);
        return say(`The user approved this plan. Plan mode is over and building it is authorized:\n${summary}`);
      }
      const wish = answer === w.planMore ? (await ctx.ui.input(w.planChange, "", { signal }))?.trim() : "";
      return say(`The user did not approve the plan. Stay in plan mode.${wish ? ` They want this changed: ${wish}` : " Ask what to change, or wait for them."}`);
    },
  });

  // ---------------------------------------------------------------------------
  // [AUTH] CADA LLAMADA
  // ---------------------------------------------------------------------------

  /** Pregunta al usuario; sin interfaz, la respuesta es no. */
  async function ask(verdict: Extract<Verdict, { kind: "ask" }>, call: Call, key: string, ctx: ExtensionContext, note = ""): Promise<Outcome> {
    const { about, danger } = verdict;
    if (!ctx.hasUI) {
      return { block: true, reason: `Stopped: ${danger?.reason ?? "this action needs the user's permission"}, and this session cannot ask the user. Do not rephrase it to avoid the check; report the exact action and let the user run or authorize it.` };
    }
    let title: string, options: string[];
    if (about === "command") {
      const command = shown(shellOf(call) ?? "");
      title = danger ? [danger.kind === "remoto" ? w.remote : w.destructive, note, `${danger.label}.`, command].filter(Boolean).join("\n") : `${w.run}\n${command}`;
      // Lo que no se deshace empieza en «no»; lo de cada día, en «sí».
      options = danger?.critical ? [w.dontRun, w.once] : danger ? [w.dontRun, w.once, w.remember] : [w.yes, w.remember, w.toAuto, w.no];
    } else if (about === "edit") {
      title = [w.edit, note, change(call)].filter(Boolean).join("\n");
      options = mode === "manual" ? [w.yes, w.toEdits, w.no] : [w.yes, w.no];
    } else {
      title = `${w.tool}\n${call.tool}\n${short(JSON.stringify(call.input, null, 1))}`;
      options = [w.yes, w.toAuto, w.no];
    }
    const answer = await ctx.ui.select(title, options, { signal: ctx.signal });
    if (answer === w.remember) allowed.add(key);
    if (answer === w.toAuto) enter("auto", ctx);
    if (answer === w.toEdits) enter("edits", ctx);
    if (answer !== undefined && answer !== w.no && answer !== w.dontRun) return undefined;
    return { block: true, reason: `The user declined this action${danger ? `: ${danger.reason}` : ""}. Do not retry it or rephrase it to avoid the check; explain what it would do and ask how to proceed.` };
  }

  /** Lo decide el modelo que revisa; si no puede, o ya ha bloqueado mucho, el usuario. */
  async function reviewed(verdict: Extract<Verdict, { kind: "review" }>, call: Call, key: string, ctx: ExtensionContext): Promise<Outcome> {
    const about = shellOf(call) === undefined ? "edit" : "command";
    const up = (note: string) => ask({ kind: "ask", about, ...(verdict.danger ? { danger: verdict.danger } : {}) }, call, key, ctx, note);
    // Sin nadie delante no hay encargo que comparar ni a quién acudir.
    if (!ctx.hasUI) return up("");
    const at = mode;
    const opinion = await review({ action: shellOf(call) ?? `${call.tool} ${change(call)}`, why: verdict.why, cwd: ctx.cwd, planning: at === "plan" }, ctx);
    if (ctx.signal?.aborted) return { block: true, reason: "The user interrupted the turn." };
    // Cambiar de modo a mitad de la revisión deja sin valor lo que opine.
    if (mode !== at) return check(call, key, ctx);
    if (!opinion) return up(w.noReviewer);
    if (opinion.allow) { inARow = 0; return undefined; }
    // Planificando, un bloqueo es lo normal: no cuenta como una revisión que se equivoca.
    if (at === "plan") return { block: true, reason: `Blocked by plan mode: ${opinion.reason} Keep investigating with commands that only read, or present the plan with nein_plan.` };
    inARow++;
    inAll++;
    if (inARow >= BLOCKS_IN_A_ROW || inAll >= BLOCKS_IN_ALL) {
      if (inAll >= BLOCKS_IN_ALL) inAll = 0;
      const outcome = await up(`${w.blockedOften} ${opinion.reason}`);
      if (!outcome) inARow = 0;
      return outcome;
    }
    ctx.ui.notify(`${w.blocked}: ${opinion.reason || verdict.why}`, "info");
    return { block: true, reason: `Blocked by auto mode: ${opinion.reason || verdict.why} Look for a safer way to reach the goal, such as naming the exact target or keeping a copy. Do not rephrase the same action to get around the check; if it is really needed, ask the user for it by name.` };
  }

  async function check(call: Call, key: string, ctx: ExtensionContext): Promise<Outcome> {
    const context: GuardContext = { cwd: ctx.cwd, scratch: scratchDirs(), home: homedir() };
    const verdict = decide(mode, call, context);
    if (verdict.kind === "pass") return undefined;
    if (verdict.kind === "deny") return { block: true, reason: verdict.reason };
    const danger: Danger | undefined = verdict.danger;
    if (allowed.has(key) && !danger?.critical && mode !== "plan") return undefined;
    return verdict.kind === "ask" ? ask(verdict, call, key, ctx) : reviewed(verdict, call, key, ctx);
  }

  pi.on("tool_execution_end", (event) => { jobs.delete(event.toolCallId); });
  pi.on("tool_call", async (event, ctx) => {
    const call: Call = { tool: event.toolName, input: event.input as Record<string, unknown> };
    const command = shellOf(call);
    // Un proceso en segundo plano vuelve a pasar por bash. Solo vale el permiso del padre para su llamada exacta.
    if (event.toolName === "bash" && event.parentToolCallId && command !== undefined && jobs.get(event.parentToolCallId) === command) {
      jobs.delete(event.parentToolCallId);
      return undefined;
    }
    const outcome = await check(call, JSON.stringify([ctx.cwd, event.toolName, command ?? ""]), ctx);
    if (!outcome && event.toolName === "nein_job" && command !== undefined) jobs.set(event.toolCallId, jobCommand(ctx.cwd, command));
    return outcome;
  });
}
