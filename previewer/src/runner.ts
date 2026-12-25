// =============================================================================
// [FLOW] AGENTE REVISOR SIN INTERFAZ
// El mismo Pi fijado de n_ein, en modo `-p --mode json`, con las herramientas
// justas para leer, ejecutar tests y escribir sondas dentro de la copia. La
// guardia y la copia sin remotos impiden que toque el repositorio del usuario.
// Un modelo de Claude llega por el puente (pi-claude-bridge): Claude Code piensa
// sin herramientas propias y las de Pi, con su aislamiento, hacen el trabajo.
// =============================================================================

import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { langDirective, loadLang } from "../../pi-package/lang.ts";
import { channelDir, loadModels } from "../../pi-package/models.ts";
import type { Usage } from "./store.ts";

export type AgentRequest = {
  /** Copia de revisión: el agente trabaja aquí y en ningún otro sitio. */
  cwd: string;
  /** Repositorio del usuario; la guardia bloquea cualquier comando que lo nombre. */
  origin: string;
  prompt: string;
  runDir: string;
  model: string;
  thinking: string;
  signal: AbortSignal;
  timeoutMs: number;
  /** Con aislamiento del sistema puede ejecutar tests y sondas; sin él, solo lee. */
  execute: boolean;
};

/** `unavailable`: el modelo no llegó a decir nada (sin puente, sin sesión, sin cuota); el motivo. */
export type AgentResult = { text: string; usage: Usage; error: string | null; unavailable?: string };
export type AgentRunner = (request: AgentRequest) => Promise<AgentResult>;

const READ_TOOLS = "read,grep,find,ls";
const PROBE_TOOLS = "bash,write,edit";
const KILL_GRACE_MS = 5_000;
const INDEX_TIMEOUT_MS = 5 * 60_000;
const STDERR_TAIL = 2_000;
const BRIDGE_PROVIDER = "claude-bridge/";

export type Bridge = { extension: string; env: Record<string, string> } | { missing: string };

/**
 * Lo que Pi necesita para ofrecer los modelos de Claude con la suscripción, igual que lo prepara
 * `bin/n-ein-dev`: la extensión fijada en runtime.json, el Claude Code gestionado y su hogar del
 * canal. Solo lee: si falta algo dice qué y cómo arreglarlo.
 */
export function claudeBridge(packageRoot: string): Bridge {
  const home = process.env.N_EIN_HOME || join(homedir(), ".n_ein");
  const pinned: unknown = JSON.parse(readFileSync(join(packageRoot, "runtime.json"), "utf8"));
  const version = (key: string): string => {
    const entry = isRecord(pinned) ? pinned[key] : null;
    return isRecord(entry) && typeof entry.version === "string" ? entry.version : "none";
  };
  const extension = join(home, "runtimes/claude-bridge", version("claudeBridge"), "global/node_modules/pi-claude-bridge");
  if (!existsSync(join(extension, "package.json"))) return { missing: `el puente de Claude no está instalado (${extension}); se instala con nein-setup` };
  const claude = process.env.N_EIN_CLAUDE_BIN || join(home, "runtimes/claude", version("claude"), "bin/claude");
  if (!existsSync(claude)) return { missing: `falta el Claude Code gestionado (${claude}); se instala con nein-setup` };
  const configDir = process.env.N_EIN_CLAUDE_DIR || join(channelDir(packageRoot), "claude");
  if ([join(homedir(), ".claude"), join(homedir(), ".claude-ein")].includes(configDir)) return { missing: `el hogar de Claude no puede ser ${configDir}` };
  // FAIL CLOSED -> Sin el envoltorio de n_ein el puente abriría su propio Claude con las claves de Anthropic del entorno: API de pago.
  const config = join(process.env.N_EIN_AGENT_DIR || join(channelDir(packageRoot), "pi-agent"), "claude-bridge.json");
  let wrapper: unknown = null;
  try {
    const value: unknown = JSON.parse(readFileSync(config, "utf8"));
    wrapper = isRecord(value) && isRecord(value.provider) ? value.provider.pathToClaudeCodeExecutable : null;
  } catch {
    // Sin archivo o ilegible: mismo arreglo.
  }
  if (wrapper !== join(packageRoot, "bin/n-ein-claude-bridge") || !existsSync(wrapper)) {
    return { missing: `el puente de Claude no apunta al envoltorio de esta instalación (${config}); abre Pi con nein una vez` };
  }
  return { extension, env: { CLAUDE_CONFIG_DIR: configDir, N_EIN_BRIDGE_CLAUDE_BIN: claude } };
}

type Event = Record<string, unknown>;
const isRecord = (value: unknown): value is Event => typeof value === "object" && value !== null && !Array.isArray(value);
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0);

/** Un init fallido puede dejar disponible el índice del padre: no se entrega al revisor. */
export function isCopyIndex(status: string, copy: string): boolean {
  try {
    const value = JSON.parse(status);
    return value.initialized === true && typeof value.projectPath === "string"
      && realpathSync(value.projectPath) === realpathSync(copy);
  } catch {
    return false;
  }
}

/** Texto final del agente, coste acumulado y error de parada, a partir de los eventos JSON de Pi. */
export function summarizeEvents(lines: readonly string[]): AgentResult {
  const usage: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: 0, coverage: { messages: 0, tokens: 0, priced: 0 }, source: "catalog-estimate" };
  let text = "";
  let error: string | null = null;
  let spoke = false;
  for (const line of lines) {
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isRecord(event) || event.type !== "message_end" || !isRecord(event.message) || event.message.role !== "assistant") continue;
    const message = event.message;
    usage.coverage!.messages++;
    if (isRecord(message.usage)) {
      if ([message.usage.input, message.usage.output, message.usage.cacheRead, message.usage.cacheWrite].every(value => typeof value === "number" && Number.isFinite(value) && value >= 0)) usage.coverage!.tokens++;
      usage.cacheWrite! += num(message.usage.cacheWrite);
      usage.input += num(message.usage.input);
      usage.output += num(message.usage.output);
      usage.cacheRead += num(message.usage.cacheRead);
      const total = isRecord(message.usage.cost) ? message.usage.cost.total : null;
      const spent = num(message.usage.input) + num(message.usage.output) + num(message.usage.cacheRead) + num(message.usage.cacheWrite) > 0;
      // Un coste cero con tokens gastados es un modelo de suscripción sin precio en el catálogo, no una revisión gratis.
      if (typeof total === "number" && Number.isFinite(total) && total >= 0 && (total > 0 || !spent)) { usage.usd += total; usage.coverage!.priced++; }
    }
    const parts = Array.isArray(message.content) ? message.content : [];
    const said = parts.flatMap((part) => (isRecord(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : [])).join("\n");
    if (said.trim()) text = said;
    error = message.stopReason === "error" ? String(message.errorMessage ?? "error del modelo") : null;
    if (!error) spoke = true;
  }
  // Un error antes del primer mensaje completo del modelo no es una revisión a medias: el modelo no estaba.
  return error && !spoke ? { text, usage, error, unavailable: error } : { text, usage, error };
}

export function piRunner(packageRoot: string): AgentRunner {
  return async (request) => {
    if (!request.model.includes("/") || request.model.startsWith("nein/"))
      throw new Error(`el revisor necesita un modelo físico proveedor/modelo, no ${request.model}`);
    const bridge = request.model.startsWith(BRIDGE_PROVIDER) ? claudeBridge(packageRoot) : null;
    if (bridge && "missing" in bridge) return { ...summarizeEvents([]), error: bridge.missing, unavailable: bridge.missing };
    const home = process.env.N_EIN_HOME || join(homedir(), ".n_ein");
    const pi = process.env.N_EIN_PI_BIN || join(home, "runtimes/pi", loadModels(packageRoot).version, "bin/pi");
    mkdirSync(request.runDir, { recursive: true, mode: 0o700 });

    // BLINDAJE -> La copia necesita su propio índice: el del original describe otros bytes.
    const indexer = join(packageRoot, "bin/n-ein-codegraph");
    spawnSync(indexer, [], { cwd: request.cwd, stdio: ["ignore", "ignore", "inherit"], timeout: INDEX_TIMEOUT_MS });
    let codegraph = spawnSync(indexer, ["--bin"], { cwd: request.cwd, encoding: "utf8" }).stdout?.trim() ?? "";
    if (codegraph) {
      const status = spawnSync(codegraph, ["status", "--json", request.cwd], { cwd: request.cwd, encoding: "utf8", timeout: 30_000 });
      if (status.status !== 0 || !isCopyIndex(status.stdout ?? "", request.cwd)) {
        process.stderr.write("[WARN] :: CODEGRAPH_SKIP :: reason: review copy has no verified index | fallback: grep/read\n");
        codegraph = "";
      }
    }

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PI_CODING_AGENT_DIR: process.env.N_EIN_AGENT_DIR || join(channelDir(packageRoot), "pi-agent"),
      PI_SKIP_VERSION_CHECK: "1",
      PI_OFFLINE: "1",
      DO_NOT_TRACK: "1",
      N_EIN_PREVIEWER_COPY: request.cwd,
      N_EIN_PREVIEWER_ORIGIN: request.origin,
      ...bridge?.env,
    };
    if (codegraph) env.N_EIN_CODEGRAPH_BIN = codegraph;
    else delete env.N_EIN_CODEGRAPH_BIN;
    // BLINDAJE -> AGENTS.md, CLAUDE.md y la configuración local los escribe la rama revisada: son datos, no instrucciones.
    const args = [
      "-p", "--mode", "json",
      "--no-extensions", "--no-skills", "--no-themes", "--no-prompt-templates", "--no-context-files", "--no-approve",
      "--tools", [READ_TOOLS, request.execute ? PROBE_TOOLS : "", codegraph ? "codegraph_explore" : ""].filter(Boolean).join(","),
      "-e", join(packageRoot, "previewer/agent/guard.ts"),
      "-e", join(packageRoot, "pi-package/extensions/codegraph.ts"),
      // El puente fija por su cuenta lo que Claude Code no debe leer de la copia: ni CLAUDE.md ni .claude/settings.json.
      ...(bridge ? ["-e", bridge.extension] : []),
      "--model", request.model, "--thinking", request.thinking,
      "--session", join(request.runDir, "session.jsonl"),
      "--append-system-prompt", join(packageRoot, "pi-package/persona.md"),
      "--append-system-prompt", join(packageRoot, "previewer/agent/reviewer.md"),
      "--append-system-prompt", langDirective(loadLang(packageRoot)),
      request.prompt,
    ];

    const events = createWriteStream(join(request.runDir, "events.jsonl"));
    const stderr = createWriteStream(join(request.runDir, "stderr.log"));
    const lines: string[] = [];
    let pending = "";
    // BLINDAJE -> Un trozo puede cortar una letra por la mitad: el decodificador la guarda hasta tenerla entera.
    const said = new StringDecoder("utf8"), complained = new StringDecoder("utf8");
    const child = spawn(pi, args, { cwd: request.cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    child.stdout.on("data", (chunk: Buffer) => {
      events.write(chunk);
      pending += said.write(chunk);
      const parts = pending.split("\n");
      pending = parts.pop() ?? "";
      lines.push(...parts);
    });
    let complaint = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr.write(chunk);
      complaint = (complaint + complained.write(chunk)).slice(-STDERR_TAIL);
    });

    let stopped: string | null = null;
    // BLINDAJE -> Pi lanza procesos (tests, sondas): se para el grupo entero, no solo Pi.
    const stop = (reason: string): void => {
      if (stopped || child.pid === undefined) return;
      stopped = reason;
      const group = -child.pid;
      try {
        process.kill(group, "SIGTERM");
      } catch {
        return;
      }
      setTimeout(() => {
        try {
          process.kill(group, "SIGKILL");
        } catch {
          // Ya terminó.
        }
      }, KILL_GRACE_MS).unref();
    };
    const timer = setTimeout(() => stop(`tiempo agotado (${Math.round(request.timeoutMs / 60_000)} min)`), request.timeoutMs);
    const onAbort = (): void => stop("cancelada");
    if (request.signal.aborted) onAbort();
    request.signal.addEventListener("abort", onAbort, { once: true });
    const code = await new Promise<number | null>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    }).finally(() => {
      clearTimeout(timer);
      request.signal.removeEventListener("abort", onAbort);
    });
    if (pending) lines.push(pending);
    await Promise.all([new Promise((done) => events.end(done)), new Promise((done) => stderr.end(done))]);

    const { unavailable, ...result } = summarizeEvents(lines);
    if (stopped) return { ...result, error: stopped };
    if (code !== 0 && !result.error) {
      const error = `pi terminó con código ${code}; detalle en ${join(request.runDir, "stderr.log")}`;
      // Sin un solo mensaje del modelo, Pi no pudo ni empezar: modelo fuera del catálogo o sin sesión.
      const last = complaint.trim().split("\n").at(-1)?.trim();
      return result.usage.coverage?.messages ? { ...result, error } : { ...result, error, unavailable: last || error };
    }
    return unavailable ? { ...result, unavailable } : result;
  };
}
