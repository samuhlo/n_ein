// =============================================================================
// [CORE] LA INTERFAZ DE SESIÓN
// Une la sesión de Pi con la pantalla: disposición, teclas, lo que piden las
// extensiones y el cierre. Pi vive en este mismo proceso, así que no hay
// protocolo en medio: un turno es una llamada y un evento, una función.
// =============================================================================
import type { AgentSession, AgentSessionEvent, ExtensionUIContext, KeybindingsManager, Theme } from "@earendil-works/pi-coding-agent";
import type { Component, OverlayHandle, Terminal, TUI } from "@earendil-works/pi-tui";
import { Conversation } from "./conversation.ts";
import { Dialogs } from "./dialogs.ts";
import type { Host } from "./host.ts";
import { keybindings, pi, shell, themes, tui as kit } from "./pi.ts";
import { WORDS, type Words } from "./words.ts";

export type AppOptions = { terminal?: Terminal; lang: "es" | "en" };

type Part = Component & { dispose?(): void };
type PanelFactory<T> = (tui: TUI, theme: Theme, keys: KeybindingsManager, done: (result: T) => void) => Part | Promise<Part>;
type PanelOptions = Parameters<ExtensionUIContext["custom"]>[1];

// La segunda pulsación de ctrl+c solo cierra si llega antes.
const QUIT_WINDOW_MS = 2_000;

export class SessionApp {
  /** Se cumple cuando la sesión está guardada y la terminal, libre. */
  readonly closed: Promise<void>;
  private readonly words: Words;
  private readonly tui;
  private readonly conversation: Conversation;
  private readonly dialogs: Dialogs;
  private readonly editor;
  private readonly keys: KeybindingsManager;
  private readonly header = new kit.Container();
  private readonly slot = new kit.Container();
  private readonly statuses = new Map<string, string>();
  private readonly widgets = new Map<string, Part>();
  private readonly overlays = new Set<() => void>();
  private headerPart: Part | undefined;
  private unsubscribe: (() => void) | undefined;
  private resolveClosed: () => void = () => {};
  private startedAt: number | undefined;
  private clock: ReturnType<typeof setInterval> | undefined;
  private phase = "thinking";
  private stopping = false;
  private hint: string | undefined;
  private quitArmed = 0;
  private leaving = false;

  constructor(private readonly host: Host, options: AppOptions) {
    this.words = WORDS[options.lang];
    this.closed = new Promise((resolve) => { this.resolveClosed = resolve; });
    // El tema existe por su nombre solo después de registrar los que traen los paquetes.
    themes.setRegisteredThemes(this.session.resourceLoader.getThemes().themes);
    pi.initTheme(host.themeName);
    this.keys = keybindings.KeybindingsManager.create(pi.getAgentDir());
    kit.setKeybindings(this.keys);
    this.tui = new kit.TuiAltScreen(options.terminal ?? new kit.ProcessTerminal(), true, undefined, {
      mouse: process.env.N_EIN_TUI_MOUSE !== "0",
      wheelScrollLines: 3,
    });
    this.editor = new kit.Editor(this.tui, themes.getEditorTheme());
    this.editor.onSubmit = (text) => { void this.submit(text); };
    this.conversation = new Conversation(this.tui, this.words);
    this.dialogs = new Dialogs(this.tui, this.slot, this.editor);
    this.tui.setLayoutRoot(this.layout());
    this.tui.setFocus(this.editor);
    this.tui.addInputListener((data) => (this.key(data) ? { consume: true } : undefined));
  }

  get busy(): boolean { return this.startedAt !== undefined || !this.session.isIdle; }
  get draft(): string { return this.editor.getExpandedText(); }
  get messages(): number { return this.session.messages.length; }
  /** Las filas de la última pantalla pintada, sin color. */
  screen(): string[] { return this.tui.getScreenLines().map((line) => kit.stripTerminalSequences(line)); }

  private get session(): AgentSession { return this.host.runtime.session; }

  async start(): Promise<void> {
    this.host.runtime.setRebindSession(() => this.bind());
    this.host.runtime.setBeforeSessionInvalidate(() => this.dropExtensionParts());
    this.tui.start();
    await this.bind();
    for (const notice of this.host.notices) this.conversation.note(notice.message, notice.type === "info" ? "dim" : "warning");
  }

  /** Contesta «no» a lo pendiente, guarda la sesión y suelta la terminal. */
  async quit(): Promise<void> {
    if (this.leaving) return this.closed;
    this.leaving = true;
    this.dialogs.close();
    clearInterval(this.clock);
    try {
      await this.tui.terminal.drainInput(1_000);
      this.tui.stop();
      await this.host.runtime.dispose();
    } finally {
      shell.killTrackedDetachedChildren();
      this.resolveClosed();
    }
  }

  /** Para un fallo del que no se vuelve: solo devuelve la terminal, sin esperar a nada. */
  abandon(): void {
    this.leaving = true;
    try { this.tui.stop(); } catch { /* la terminal puede haber desaparecido */ }
    shell.killTrackedDetachedChildren();
  }

  // [FLOW] SESIÓN
  // Pi la sustituye al abrir otra: la suscripción y la historia son siempre de la vigente.
  private async bind(): Promise<void> {
    this.unsubscribe?.();
    const session = this.session;
    this.conversation.load(session);
    this.unsubscribe = session.subscribe((event) => this.handle(event));
    const runtime = this.host.runtime;
    await session.bindExtensions({
      uiContext: this.extensionUI(),
      mode: "tui",
      commandContextActions: {
        waitForIdle: () => session.waitForIdle(),
        newSession: (options) => runtime.newSession(options),
        fork: async (entry, options) => {
          const { cancelled, selectedText } = await runtime.fork(entry, options);
          if (!cancelled) this.editor.setText(selectedText ?? "");
          return { cancelled };
        },
        navigateTree: async (target, options) => {
          const { cancelled } = await session.navigateTree(target, options);
          if (!cancelled) this.conversation.load(session);
          return { cancelled };
        },
        switchSession: (path, options) => runtime.switchSession(path, options),
        reload: () => session.reload(),
      },
      shutdownHandler: () => { void session.waitForIdle().then(() => this.quit()); },
      onError: (error) => this.conversation.note(this.words.extensionFailed(error.extensionPath, error.error), "error"),
    });
    for (const notice of runtime.takeUnreportedDiagnostics()) this.conversation.note(notice.message, "warning");
    this.tui.requestRender();
  }

  private handle(event: AgentSessionEvent): void {
    switch (event.type) {
      case "agent_start":
      case "compaction_start":
        this.phase = event.type === "agent_start" ? "thinking" : this.words.compacting;
        this.work();
        break;
      case "agent_settled":
        this.rest();
        if (event.aborted) this.conversation.note(this.words.interrupted, "warning");
        break;
      case "compaction_end":
        // Una compactación automática sigue dentro de su turno; la pedida a mano, no.
        if (this.session.isIdle) this.rest();
        if (event.result) {
          this.conversation.load(this.session);
          this.conversation.note(this.words.compacted);
        } else if (event.errorMessage) this.conversation.note(this.words.notCompacted(event.errorMessage), "warning");
        break;
      case "auto_retry_start":
        this.phase = this.words.retrying(event.attempt, event.maxAttempts);
        break;
      case "auto_retry_end":
        if (!event.success) this.conversation.note(this.words.exhausted(event.finalError ?? ""), "error");
        break;
    }
    this.conversation.handle(event);
  }

  private work(): void {
    this.startedAt ??= Date.now();
    this.clock ??= setInterval(() => this.tui.requestRender(), 1_000);
  }

  private rest(): void {
    this.startedAt = undefined;
    this.stopping = false;
    clearInterval(this.clock);
    this.clock = undefined;
  }

  // [FLOW] ENVIAR
  private async submit(text: string): Promise<void> {
    const prompt = text.trim();
    if (!prompt) return;
    if (prompt === "/salir" || prompt === "/quit") return this.quit();
    if (this.session.isCompacting) return this.refuse(text, this.words.busy);
    const command = /^\/([\w:.-]+)(?=\s|$)/.exec(prompt)?.[1];
    // GUARD -> Un comando mal escrito llegaría al modelo como texto y costaría un turno.
    if (command && !this.knows(command)) return this.refuse(text, this.words.unknownCommand(`/${command}`));
    this.editor.addToHistory(prompt);
    this.editor.setText("");
    let accepted = false;
    try {
      await this.session.prompt(prompt, { streamingBehavior: "steer", preflightResult: () => { accepted = true; } });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (accepted) this.conversation.note(reason, "error");
      else this.refuse(text, this.words.failed(reason));
    }
  }

  private refuse(text: string, reason: string): void {
    // Lo escrito vuelve, salvo que ya se esté escribiendo otra cosa.
    if (!this.editor.getText()) this.editor.setText(text);
    this.conversation.note(reason, "warning");
  }

  private knows(name: string): boolean {
    const session = this.session;
    return session.extensionRunner.getRegisteredCommands().some((command) => command.invocationName === name)
      || session.promptTemplates.some((template) => template.name === name)
      || session.resourceLoader.getSkills().skills.some((skill) => name === `skill:${skill.name}`);
  }

  // [UI] TECLAS
  // Devuelve true si la tecla ya está atendida. Una pregunta abierta se queda con las suyas.
  private key(data: string): boolean {
    if (kit.isKeyRelease(data)) return false;
    const is = (key: Parameters<typeof kit.matchesKey>[1]): boolean => kit.matchesKey(data, key);
    if (is("ctrl+o")) { this.conversation.toggleOutput(); return true; }
    if (is("ctrl+t")) { this.conversation.toggleThinking(); return true; }
    if (this.dialogs.open) return this.dialogs.settling && !is("escape");
    if (this.tui.hasOverlay()) return false;
    if (is("ctrl+c")) { this.leave(); return true; }
    this.hint = undefined;
    if (is("ctrl+d") && !this.editor.getText()) { void this.quit(); return true; }
    if (is("escape") && this.busy && !this.editor.isShowingAutocomplete()) { this.interrupt(); return true; }
    return this.shortcut(data);
  }

  private leave(): void {
    const draft = this.draft.trim();
    if (draft) {
      this.editor.addToHistory(draft);
      this.editor.setText("");
      return;
    }
    if (Date.now() - this.quitArmed < QUIT_WINDOW_MS) { void this.quit(); return; }
    this.quitArmed = Date.now();
    this.hint = this.words.quitAgain;
    setTimeout(() => { this.hint = undefined; this.tui.requestRender(); }, QUIT_WINDOW_MS).unref();
    this.tui.requestRender();
  }

  private interrupt(): void {
    const { steering, followUp } = this.session.clearQueue();
    const text = [...steering, ...followUp, this.draft].filter((part) => part.trim()).join("\n\n");
    this.editor.setText(text);
    this.stopping = true;
    if (this.session.isCompacting) this.session.abortCompaction();
    void this.session.abort();
    this.tui.requestRender();
  }

  private shortcut(data: string): boolean {
    for (const [key, shortcut] of this.session.extensionRunner.getShortcuts(this.keys.getEffectiveConfig())) {
      if (!kit.matchesKey(data, key)) continue;
      void Promise.resolve(shortcut.handler(this.session.extensionRunner.createContext()))
        .catch((error: unknown) => this.conversation.note(String(error), "error"));
      return true;
    }
    return false;
  }

  // [LAYOUT] La conversación ocupa lo que dejan la línea de trabajo, la pregunta o la entrada y el pie.
  private layout(): Component {
    const transcript = new kit.Container();
    transcript.addChild(this.header);
    transcript.addChild(this.conversation.view);
    const scroll = new kit.ScrollView(transcript, { follow: "end", primary: true, overscroll: "chain" });
    const row = (paint: () => string[]): Component => ({ invalidate() {}, render: (width) => paint().map((line) => kit.truncateToWidth(line, width)) });
    const extras: Component = { invalidate() {}, render: (width) => [...this.widgets.values()].flatMap((part) => [...part.render(width)]) };
    const input: Component = { invalidate: () => this.editor.invalidate(), render: (width) => (this.dialogs.open ? [] : this.editor.render(width)) };
    return new kit.VStack([
      { component: scroll, basis: 0, grow: 1, minSize: 3 },
      { component: row(() => this.workLine()), basis: "auto" },
      { component: this.slot, basis: "auto", shrink: 1 },
      { component: input, basis: "auto", shrink: 1, minSize: 0 },
      { component: extras, basis: "auto", shrink: 1, minSize: 0 },
      { component: row(() => [this.footer()]), basis: "auto" },
    ]);
  }

  private workLine(): string[] {
    const queued = this.session.pendingMessageCount;
    if (this.startedAt === undefined) return [];
    const seconds = Math.floor((Date.now() - this.startedAt) / 1_000);
    const theme = themes.theme;
    const phase = this.stopping ? this.words.interrupting : this.phase;
    const rest = [`${seconds} s`, this.words.interrupts, ...(queued ? [this.words.queued(queued)] : [])].join(" · ");
    return [` ${theme.fg("accent", `▸ ${phase}`)} ${theme.fg("dim", rest)}`];
  }

  private footer(): string {
    const model = this.session.model;
    const parts = [this.hint ?? this.words.keysIdle, ...(model ? [`${model.provider}/${model.id}`] : []), ...this.statuses.values()];
    return ` ${themes.theme.fg("dim", parts.join(" · "))}`;
  }

  // [API] LO QUE PIDEN LAS EXTENSIONES
  private extensionUI(): ExtensionUIContext {
    const { dialogs, editor, statuses, tui, words } = this;
    const repaint = (): void => tui.requestRender();
    const select: ExtensionUIContext["select"] = (title, options, dialog) => dialogs.ask<string | undefined>(
      (answer) => new pi.ExtensionSelectorComponent(title, options, answer, () => answer(undefined), { tui }), undefined, dialog);
    return {
      select,
      confirm: async (title, message, dialog) => (await select(`${title}\n${message}`, [words.dontRun, words.accept], dialog)) === words.accept,
      input: (title, placeholder, dialog) => dialogs.ask<string | undefined>(
        (answer) => new pi.ExtensionInputComponent(title, placeholder, answer, () => answer(undefined), { tui }), undefined, dialog),
      editor: (title, prefill) => dialogs.ask<string | undefined>(
        (answer) => new pi.ExtensionEditorComponent(tui, this.keys, title, prefill, answer, () => answer(undefined)), undefined),
      custom: (factory, options) => this.panel(factory, options),
      notify: (message, type) => this.conversation.note(message, type === "error" ? "error" : type === "warning" ? "warning" : "dim"),
      onTerminalInput: (handler) => tui.addInputListener(handler),
      setStatus: (key, text) => {
        if (text === undefined) statuses.delete(key);
        else statuses.set(key, text.replace(/\s+/g, " "));
        repaint();
      },
      setWorkingMessage: (message) => { if (message) this.phase = message.replace(/…$/, ""); repaint(); },
      setWorkingVisible: () => {},
      setWorkingIndicator: () => {},
      setHiddenThinkingLabel: () => {},
      setWidget: (key: string, content: unknown) => { this.widget(key, content); repaint(); },
      setHeader: (factory) => {
        this.headerPart?.dispose?.();
        this.header.clear();
        this.headerPart = factory?.(tui, themes.theme);
        if (this.headerPart) this.header.addChild(this.headerPart);
        repaint();
      },
      setFooter: () => {},
      setTitle: (title) => tui.terminal.setTitle(title),
      pasteToEditor: (text) => { editor.insertTextAtCursor(text); repaint(); },
      setEditorText: (text) => { editor.setText(text); repaint(); },
      getEditorText: () => editor.getExpandedText(),
      addAutocompleteProvider: () => {},
      setEditorComponent: () => {},
      getEditorComponent: () => undefined,
      get theme() { return themes.theme; },
      getAllThemes: () => [],
      getTheme: () => undefined,
      setTheme: () => ({ success: false, error: "la interfaz de sesión usa el tema de n_ein" }),
      getToolsExpanded: () => this.conversation.outputExpanded,
      setToolsExpanded: (expanded) => { if (expanded !== this.conversation.outputExpanded) this.conversation.toggleOutput(); },
    };
  }

  private widget(key: string, content: unknown): void {
    this.widgets.get(key)?.dispose?.();
    if (content === undefined) this.widgets.delete(key);
    else if (typeof content === "function") this.widgets.set(key, content(this.tui, themes.theme));
    else if (Array.isArray(content)) this.widgets.set(key, new kit.Text(content.join("\n"), 1, 0));
  }

  // Un panel propio de una extensión: en el sitio de la entrada o, si lo pide, encima de todo.
  // Cerrar la sesión lo retira sin resultado, igual que Pi cuando no tiene pantalla.
  private panel<T>(factory: PanelFactory<T>, options?: PanelOptions): Promise<T> {
    const nothing = undefined as T;
    if (!options?.overlay) return this.dialogs.ask<T>((answer) => factory(this.tui, themes.theme, this.keys, answer), nothing);
    return new Promise<T>((resolve, reject) => {
      let part: Part | undefined;
      let handle: OverlayHandle | undefined;
      let closed = false;
      const close = (value: T): void => {
        if (closed) return;
        closed = true;
        this.overlays.delete(drop);
        handle?.hide();
        part?.dispose?.();
        resolve(value);
      };
      const drop = (): void => close(nothing);
      this.overlays.add(drop);
      Promise.resolve(factory(this.tui, themes.theme, this.keys, close)).then((built) => {
        if (closed) return built.dispose?.();
        part = built;
        const place = options.overlayOptions;
        handle = this.tui.showOverlay(built, typeof place === "function" ? place() : place);
        options.onHandle?.(handle);
      }).catch((error: unknown) => { closed = true; this.overlays.delete(drop); reject(error); });
    });
  }

  // Lo que pintó una extensión no sobrevive a su sesión: sus componentes usan un contexto ya cerrado.
  private dropExtensionParts(): void {
    this.dialogs.cancelAll();
    for (const drop of [...this.overlays]) drop();
    for (const key of [...this.widgets.keys()]) this.widget(key, undefined);
    this.headerPart?.dispose?.();
    this.headerPart = undefined;
    this.header.clear();
    this.statuses.clear();
    this.rest();
  }
}
