// =============================================================================
// [AUTH] GUARDA DE COMANDOS DESTRUCTIVOS
// Pi ejecuta los comandos sin preguntar. Lo que no se deshace pide la
// confirmación del usuario; sin interfaz que pregunte, se detiene.
// =============================================================================

import { realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { dangerous, localCleanup } from "./guard-core.ts";
import { hasRunningJobs } from "./jobs-core.ts";
import { jobCommand } from "./jobs-tools.ts";
import { allowRead, readInstructions } from "./read-only.ts";

const choices = [
  "No ejecutar",
  "Ejecutar una vez",
  "Siempre en esta sesión — solo este comando exacto",
  "Ejecutar una vez y activar automático — solo limpieza local en adelante",
];
const modes = ["preguntar", "automático", "solo lectura"] as const;
const options = [
  "Preguntar — olvidar los permisos de esta sesión",
  "Automático — solo limpieza local en carpetas regenerables",
  "Solo lectura — archivos, búsquedas, git status y git diff",
];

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

export default function (pi: ExtensionAPI): void {
  let mode: typeof modes[number] = "preguntar";
  const allowed = new Set<string>();
  const jobs = new Map<string, string>();
  const show = (ctx: ExtensionContext): void => {
    const count = allowed.size;
    const suffix = count ? ` · ${count} ${count === 1 ? "permiso" : "permisos"}` : "";
    if (ctx.hasUI) ctx.ui.setStatus("nein-permissions", mode + suffix);
  };
  const choose = async (ctx: ExtensionContext): Promise<void> => {
    if (!ctx.hasUI) return;
    if (!ctx.isIdle()) return ctx.ui.notify("Espera a que termine el turno para cambiar permisos.", "warning");
    const answer = await ctx.ui.select(`Permisos · ${mode}`, [...options]);
    const next = modes[options.indexOf(answer ?? "")];
    if (!next) return;
    if (next === "solo lectura") {
      const team = process.env.N_EIN_TEAM === "1" && (await import("../agents/runtime.ts")).storedTeam(ctx.cwd).length > 0;
      if (team || hasRunningJobs(ctx.sessionManager.getSessionId())) {
        return ctx.ui.notify("Termina los procesos y trabajadores activos antes de pasar a solo lectura.", "warning");
      }
    }
    if (!ctx.isIdle()) return ctx.ui.notify("El turno ya ha empezado; no cambiaron los permisos.", "warning");
    mode = next;
    allowed.clear();
    pi.events.emit("n_ein:read-only", mode === "solo lectura");
    show(ctx);
  };
  const description = "Cambiar permisos de esta sesión";
  pi.registerCommand("permisos", { description, handler: (_args, ctx) => choose(ctx) });
  pi.registerShortcut("alt+p", { description, handler: choose });
  pi.on("before_agent_start", (event) => {
    if (mode === "solo lectura") return { systemPrompt: `${event.systemPrompt}\n\n${readInstructions}` };
  });
  pi.on("session_start", (_event, ctx) => {
    mode = "preguntar";
    allowed.clear();
    jobs.clear();
    show(ctx);
  });
  pi.on("tool_execution_end", (event) => { jobs.delete(event.toolCallId); });
  pi.on("tool_call", async (event, ctx) => {
    if (mode === "solo lectura") {
      if (allowRead(event, ctx.cwd)) return;
      return { block: true, reason: `Blocked by session permissions. ${readInstructions}` };
    }
    // Los procesos en segundo plano lanzan comandos igual que bash.
    if (event.toolName !== "bash" && event.toolName !== "nein_job") return;
    const command = event.input.command;
    if (typeof command !== "string" || command.trim() === "") return;
    // El proceso vuelve a pasar por bash. Solo vale el permiso del padre para su llamada exacta.
    if (event.toolName === "bash" && event.parentToolCallId && jobs.get(event.parentToolCallId) === command) {
      jobs.delete(event.parentToolCallId);
      return;
    }
    const danger = dangerous(command, { cwd: ctx.cwd, scratch: scratchDirs(), home: homedir() });
    if (!danger) return;
    const key = JSON.stringify([ctx.cwd, event.toolName, command]);
    let run = ctx.hasUI && (allowed.has(key) || (mode === "automático" && localCleanup(command, ctx.cwd)));
    if (!run && ctx.hasUI) {
      const visible = command.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, (char) => JSON.stringify(char).slice(1, -1));
      const answer = await ctx.ui.select(`Comando destructivo\n${danger.label}.\n${visible}`, [...choices]);
      const [, once, remember, automatic] = choices;
      if (answer === remember) allowed.add(key);
      if (answer === automatic) mode = "automático";
      if (answer === remember || answer === automatic) show(ctx);
      run = answer !== undefined && (answer === once || answer === remember || answer === automatic);
    }
    if (run) {
      if (event.toolName === "nein_job") jobs.set(event.toolCallId, jobCommand(ctx.cwd, command));
      return;
    }
    return {
      block: true,
      reason: ctx.hasUI
        ? `The user declined this command: ${danger.reason}. Do not retry it or rephrase it to avoid the check; explain what it would do and ask how to proceed.`
        : `Stopped: ${danger.reason}, and this session cannot ask the user. Do not rephrase it to avoid the check; report the exact command and let the user run or authorize it.`,
    };
  });
}
