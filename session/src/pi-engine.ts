// =============================================================================
// [API] PI COMO MOTOR
// La sesión de Pi en este mismo proceso, contada con los eventos de engine.ts.
// Las extensiones la ven como una sesión sin la interfaz de Pi (`rpc`): piden
// preguntas, avisos y estados, y no pintan componentes propios.
// =============================================================================
import type { AgentSession, AgentSessionEvent, ExtensionUIContext, ExtensionUIDialogOptions } from "@earendil-works/pi-coding-agent";
import type { Answer, Args, Block, Command, Disposition, Engine, EngineEvent, ModelInfo, Question, Stats } from "./engine.ts";
import type { Host } from "./host.ts";
import { models, pi, shell, themes } from "./pi.ts";
import { record, str } from "./receipt.ts";
import { clean, cleanValue } from "./text.ts";

type Message = AgentSession["messages"][number];

const cleanArgs = (value: unknown): Args => record(cleanValue(value));

function textOf(content: unknown): string {
  if (typeof content === "string") return clean(content);
  return Array.isArray(content) ? clean(content.map((block) => (record(block).type === "text" ? str(record(block).text) : "")).join("")) : "";
}

/** Un mensaje como los eventos que lo cuentan; con `replay`, también sus herramientas, que en directo llegan aparte. */
function told(message: Message, replay: boolean): EngineEvent[] {
  if (message.role === "user") return [{ type: "user", text: textOf(message.content) }];
  if (message.role === "assistant") {
    const blocks = message.content.flatMap((block, index): Block[] => {
      if (block.type === "text") return [{ index, thinking: false, text: clean(block.text) }];
      return block.type === "thinking" ? [{ index, thinking: true, text: clean(block.thinking) }] : [];
    });
    const calls = message.content.flatMap((block): EngineEvent[] =>
      replay && block.type === "toolCall" ? [{ type: "toolStart", id: block.id, name: clean(block.name), args: cleanArgs(block.arguments) }] : []);
    return [{ type: "message", blocks, stop: message.stopReason, error: clean(message.errorMessage ?? ""), provider: message.provider }, ...calls];
  }
  if (message.role !== "toolResult" || !replay) return [];
  return [{
    type: "toolEnd", id: message.toolCallId, name: clean(message.toolName), output: textOf(message.content), details: cleanArgs(message.details),
    failed: message.isError, ran: record(message).durationMs !== undefined,
  }];
}

function translate(event: AgentSessionEvent): EngineEvent[] {
  switch (event.type) {
    case "message_update": {
      const update = event.assistantMessageEvent;
      if (update.type === "text_delta") return [{ type: "text", block: update.contentIndex, text: clean(update.delta) }];
      return update.type === "thinking_delta" ? [{ type: "thinking", block: update.contentIndex, text: clean(update.delta) }] : [];
    }
    case "message_end": return told(event.message, false);
    case "tool_execution_start": return [{ type: "toolStart", id: event.toolCallId, name: clean(event.toolName), args: cleanArgs(event.args) }];
    case "tool_execution_end": return [{
      type: "toolEnd", id: event.toolCallId, name: clean(event.toolName), output: textOf(record(event.result).content),
      details: cleanArgs(record(event.result).details), failed: event.isError, ran: event.durationMs !== undefined,
    }];
    case "entry_appended": {
      // El enrutador de n_ein guarda su elección como estado del modelo virtual de Pi.
      if (event.entry.type !== "custom" || event.entry.customType !== "pi.virtual-model-state") return [];
      const state = record(record(event.entry.data).state), route = record(state.route);
      return str(route.model) ? [{ type: "route", model: clean(str(route.model)), thinking: clean(str(route.thinking)), job: clean(str(state.clase)) }] : [];
    }
    case "queue_update": return [{ type: "queue", steering: event.steering.map(clean), followUp: event.followUp.map(clean) }];
    case "agent_settled": return [{ type: "settled", aborted: event.aborted }];
    case "auto_retry_start": return [{ type: "retrying", attempt: event.attempt, max: event.maxAttempts, delay: event.delayMs, error: clean(event.errorMessage) }];
    case "auto_retry_end": return [{ type: "retried", success: event.success, error: clean(event.finalError ?? "") }];
    case "compaction_start": return [{ type: "compacting" }];
    case "compaction_end": return [{
      type: "compacted", aborted: event.aborted, error: clean(event.errorMessage ?? ""),
      before: event.result?.tokensBefore ?? 0, after: event.result?.estimatedTokensAfter ?? 0,
    }];
  }
  return [];
}

export class PiEngine implements Engine {
  private listener: ((event: EngineEvent) => void) | undefined;
  /** Lo que las extensiones cuentan al arrancar, antes de que haya interfaz. */
  private backlog: EngineEvent[] = [];
  private readonly questions = new Map<string, (answer: Answer) => void>();
  private asked = 0;
  /** Interrumpiendo: las preguntas que lleguen se dan por rechazadas. */
  private aborting = false;
  private leaving = false;
  private ended = false;
  private unsubscribe: (() => void) | undefined;

  private constructor(private readonly host: Host) {}

  static async start(host: Host): Promise<PiEngine> {
    const engine = new PiEngine(host);
    themes.setRegisteredThemes(engine.session.resourceLoader.getThemes().themes);
    pi.initTheme(host.themeName);
    host.runtime.setRebindSession(() => engine.bind());
    for (const notice of host.notices) engine.tell({ type: "notice", level: notice.type, text: clean(notice.message) });
    await engine.bind();
    if (!process.env.PI_OFFLINE) void host.runtime.services.modelRuntime.refresh({ signal: AbortSignal.timeout(15_000) }).catch(() => {});
    return engine;
  }

  private get session(): AgentSession { return this.host.runtime.session; }

  listen(listener: (event: EngineEvent) => void): void {
    this.listener = listener;
    for (const event of this.backlog.splice(0)) listener(event);
  }

  private tell(event: EngineEvent): void {
    if (this.ended) return;
    if (this.listener) this.listener(event);
    else this.backlog.push(event);
  }

  // Pi sustituye la sesión al abrir otra: los eventos y las extensiones son siempre de la vigente.
  private async bind(): Promise<void> {
    this.unsubscribe?.();
    const { runtime } = this.host, session = this.session;
    this.unsubscribe = session.subscribe((event) => {
      for (const one of translate(event)) this.tell(one);
      if (event.type !== "agent_settled") return;
      this.aborting = false;
      if (this.leaving) void this.close();
    });
    await session.bindExtensions({
      uiContext: this.extensionUI(),
      mode: "rpc",
      commandContextActions: {
        waitForIdle: () => session.waitForIdle(),
        newSession: (options) => runtime.newSession(options),
        fork: async (entry, options) => ({ cancelled: (await runtime.fork(entry, options)).cancelled }),
        navigateTree: async (target, options) => ({ cancelled: (await session.navigateTree(target, options)).cancelled }),
        switchSession: (path, options) => runtime.switchSession(path, options),
        reload: () => session.reload(),
      },
      // Quien pide salir termina antes lo que tiene entre manos: el relevo a Claude cierra así la sesión.
      shutdownHandler: () => {
        this.leaving = true;
        setImmediate(() => { if (this.session.isIdle) void this.close(); });
      },
      onError: (error) => this.tell({ type: "notice", level: "error", text: clean(`${error.extensionPath.split("/").at(-1)}: ${error.error}`) }),
    });
    for (const notice of runtime.takeUnreportedDiagnostics()) this.tell({ type: "notice", level: notice.type, text: clean(notice.message) });
  }

  // ---------------------------------------------------------------------------
  // PREGUNTAS
  // ---------------------------------------------------------------------------

  private ask(question: Omit<Question, "id">, options: ExtensionUIDialogOptions = {}): Promise<Answer> {
    if (this.aborting || this.ended || options.signal?.aborted) return Promise.resolve(undefined);
    const id = `q${++this.asked}`;
    return new Promise((resolve) => {
      // Sin nadie que elija, la respuesta es la segura: nada.
      const withdraw = (): void => { this.answer(id, undefined); this.tell({ type: "withdrawn", id }); };
      // El plazo lo cuenta y lo dice la interfaz; aquí solo se deja de esperar.
      const timer = options.timeout ? setTimeout(() => this.answer(id, undefined), options.timeout) : undefined;
      options.signal?.addEventListener("abort", withdraw, { once: true });
      this.questions.set(id, (answer) => {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", withdraw);
        resolve(answer);
      });
      this.tell({ type: "question", question: { id, ...question, ...(options.timeout ? { timeout: options.timeout } : {}) } });
    });
  }

  answer(question: string, answer: Answer): void {
    const resolve = this.questions.get(question);
    this.questions.delete(question);
    resolve?.(answer);
  }

  private refuseAll(): void {
    for (const id of [...this.questions.keys()]) { this.answer(id, undefined); this.tell({ type: "withdrawn", id }); }
  }

  private extensionUI(): ExtensionUIContext {
    const value = (answer: Answer): string | undefined => (answer && "value" in answer ? answer.value : undefined);
    const nothing = (): void => {};
    return {
      select: async (title, options, dialog) => {
        const chosen = value(await this.ask({ method: "select", title: clean(title), options: options.map(clean) }, dialog));
        // La opción que recibe la extensión es la suya, no la que se limpió para pintarla.
        return options.find((option) => clean(option) === chosen);
      },
      confirm: async (title, message, dialog) => {
        const answer = await this.ask({ method: "confirm", title: clean(title), message: clean(message) }, dialog);
        return answer !== undefined && "confirmed" in answer && answer.confirmed;
      },
      input: async (title, placeholder, dialog) => value(await this.ask({ method: "input", title: clean(title), placeholder: clean(placeholder ?? "") }, dialog)),
      editor: async (title, prefill) => value(await this.ask({ method: "editor", title: clean(title), prefill: clean(prefill ?? "") })),
      notify: (message, level) => this.tell({ type: "notice", level: level === "warning" || level === "error" ? level : "info", text: clean(message) }),
      setStatus: (key, text) => this.tell({ type: "status", key, text: clean(text ?? "") }),
      // Un panel propio de una extensión no tiene sitio aquí, como en cualquier sesión sin la interfaz de Pi.
      custom: async <T>() => undefined as T,
      onTerminalInput: () => nothing,
      setWorkingMessage: nothing, setWorkingVisible: nothing, setWorkingIndicator: nothing, setHiddenThinkingLabel: nothing,
      setWidget: nothing, setFooter: nothing, setHeader: nothing, setTitle: nothing, pasteToEditor: nothing, setEditorText: nothing,
      getEditorText: () => "",
      addAutocompleteProvider: nothing, setEditorComponent: nothing, getEditorComponent: () => undefined,
      get theme() { return themes.theme; },
      getAllThemes: () => [],
      getTheme: () => undefined,
      setTheme: () => ({ success: false, error: "nein tui usa el tema de n_ein" }),
      getToolsExpanded: () => false,
      setToolsExpanded: nothing,
    };
  }

  // ---------------------------------------------------------------------------
  // ÓRDENES
  // ---------------------------------------------------------------------------

  prompt(text: string, steer = false): Promise<Disposition> {
    return new Promise((resolve, reject) => {
      // Lo que falle después de aceptarlo llega como evento.
      this.session.prompt(text, { source: "rpc", ...(steer ? { streamingBehavior: "steer" as const } : {}), preflightResult: resolve }).catch(reject);
    });
  }

  async unqueue(): Promise<string[]> {
    const { steering, followUp } = this.session.clearQueue();
    return [...steering, ...followUp].map(clean);
  }

  async abort(): Promise<void> {
    this.aborting = true;
    // BLINDAJE -> Pi no se detiene mientras una extensión espere su respuesta.
    this.refuseAll();
    try { await this.session.abort(); } finally { this.aborting = false; }
  }

  async commands(): Promise<Command[]> {
    const { extensionRunner, promptTemplates, resourceLoader } = this.session;
    return [
      ...extensionRunner.getRegisteredCommands().map((command) => ({ name: command.invocationName, description: command.description ?? "" })),
      ...promptTemplates,
      ...resourceLoader.getSkills().skills.map((skill) => ({ name: `skill:${skill.name}`, description: skill.description })),
    ].map(({ name, description }) => ({ name: clean(name), description: clean(description) }));
  }

  async newSession(): Promise<boolean> { return !(await this.host.runtime.newSession()).cancelled; }
  async switchSession(path: string): Promise<boolean> { return !(await this.host.runtime.switchSession(path)).cancelled; }
  async compact(): Promise<void> { await this.session.compact(); }

  async stats(): Promise<Stats> {
    const { model, thinkingLevel } = this.session, stats = this.session.getSessionStats();
    return {
      session: stats.sessionId, model: model ? clean(`${model.provider}/${model.id}`) : "", thinking: thinkingLevel,
      contextPercent: stats.contextUsage?.percent ?? -1, output: stats.tokens.output,
    };
  }

  async history(): Promise<EngineEvent[]> { return this.session.messages.flatMap((message) => told(message, true)); }

  async models(): Promise<ModelInfo[]> {
    return this.session.modelRuntime.getAvailableSnapshot().map((model) => ({
      provider: clean(model.provider), id: clean(model.id), name: clean(model.name), context: model.contextWindow, levels: models.getSupportedThinkingLevels(model),
    }));
  }

  async setModel(provider: string, id: string): Promise<void> {
    const model = this.session.modelRuntime.getAvailableSnapshot().find((known) => known.provider === provider && known.id === id);
    if (!model) throw new Error(`Model not found: ${provider}/${id}`);
    await this.session.setModel(model);
  }

  async setThinking(level: string): Promise<void> {
    const known = this.session.getAvailableThinkingLevels().find((candidate) => candidate === level);
    // Un nivel que el modelo no admite lo ajusta Pi al que tenga más cerca.
    this.session.setThinkingLevel(known ?? this.session.thinkingLevel);
  }

  async close(): Promise<void> {
    if (this.ended) return;
    this.refuseAll();
    try { await this.host.runtime.dispose(); } finally { this.end(); }
  }

  /** Pi no puede seguir: la interfaz enseña la causa y ofrece reabrir la sesión guardada. */
  fail(error: unknown): void {
    this.end(clean(error instanceof Error ? (error.stack ?? error.message) : String(error)) || "terminó sin avisar");
    this.refuseAll();
    // Lo que quede de esta sesión se suelta antes de que otra la retome.
    void this.host.runtime.dispose().catch(() => {});
  }

  private end(error?: string): void {
    if (this.ended) return;
    this.unsubscribe?.();
    shell.killTrackedDetachedChildren();
    this.tell({ type: "exited", ...(error === undefined ? {} : { error }) });
    this.ended = true;
  }
}
