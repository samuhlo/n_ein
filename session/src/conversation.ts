// =============================================================================
// [UI] LA CONVERSACIÓN
// Pasa los eventos y la historia de Pi a sus propios componentes: mensajes,
// Markdown y herramientas se pintan igual que en Pi, con los recibos y títulos
// que añaden las extensiones de n_ein.
// =============================================================================
import type { AgentSession, AgentSessionEvent, AssistantMessageComponent, ToolExecutionComponent } from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import { pi, themes, tui as kit } from "./pi.ts";
import type { Words } from "./words.ts";

type Message = AgentSession["messages"][number];
type Assistant = Extract<Message, { role: "assistant" }>;
type Tone = "dim" | "warning" | "error";

export class Conversation {
  readonly view = new kit.Container();
  hideThinking = false;
  private session: AgentSession | undefined;
  private streaming: AssistantMessageComponent | undefined;
  private expanded = false;
  private readonly tools = new Map<string, ToolExecutionComponent>();
  private readonly replies: AssistantMessageComponent[] = [];

  constructor(private readonly tui: TUI, private readonly words: Words) {}

  /** Pinta la historia de una sesión en lugar de la que hubiera. */
  load(session: AgentSession): void {
    this.session = session;
    this.view.clear();
    this.streaming = undefined;
    this.tools.clear();
    this.replies.length = 0;
    for (const message of session.messages) this.add(message);
  }

  note(text: string, tone: Tone = "dim"): void {
    this.view.addChild(new kit.Text(themes.theme.fg(tone, `· ${kit.replaceControlCharacters(text)}`), 1, 0));
    this.tui.requestRender();
  }

  get outputExpanded(): boolean {
    return this.expanded;
  }

  toggleOutput(): void {
    this.expanded = !this.expanded;
    for (const tool of this.tools.values()) tool.setExpanded(this.expanded);
    this.tui.requestRender();
  }

  toggleThinking(): void {
    this.hideThinking = !this.hideThinking;
    for (const reply of this.replies) reply.setHideThinkingBlock(this.hideThinking);
    this.tui.requestRender();
  }

  handle(event: AgentSessionEvent): void {
    switch (event.type) {
      case "message_start":
        if (event.message.role === "assistant") this.streaming = this.reply();
        else if (event.message.role !== "toolResult") this.add(event.message);
        break;
      case "message_update":
        if (event.message.role === "assistant") this.stream(event.message, true);
        break;
      case "message_end":
        if (event.message.role !== "assistant") break;
        this.stream(event.message, false);
        this.streaming = undefined;
        this.stopped(event.message);
        break;
      case "tool_execution_start":
        // Las llamadas que hace otra herramienta se cuentan dentro de su recibo.
        if (!event.parentToolCallId) this.tool(event.toolCallId, event.toolName, event.args).markExecutionStarted();
        break;
      case "tool_execution_update":
        this.tools.get(event.toolCallId)?.updateResult({ ...event.partialResult, isError: false }, true);
        break;
      case "tool_execution_end":
        this.tools.get(event.toolCallId)?.updateResult({ ...event.result, isError: event.isError });
        break;
    }
    this.tui.requestRender();
  }

  private add(message: Message): void {
    switch (message.role) {
      case "user":
        this.request(message.content);
        break;
      case "assistant": {
        const reply = this.reply();
        reply.updateContent(message, false);
        for (const block of message.content) if (block.type === "toolCall") this.tool(block.id, block.name, block.arguments).setArgsComplete();
        this.stopped(message);
        break;
      }
      case "toolResult":
        this.tools.get(message.toolCallId)?.updateResult({ content: message.content, details: message.details, isError: message.isError });
        break;
      case "custom":
        if (message.display) this.view.addChild(new pi.CustomMessageComponent(message, this.session?.extensionRunner.getMessageRenderer(message.customType), pi.getMarkdownTheme()));
        break;
      case "compactionSummary":
        this.view.addChild(new pi.CompactionSummaryMessageComponent(message, pi.getMarkdownTheme()));
        break;
      case "branchSummary":
        this.view.addChild(new pi.BranchSummaryMessageComponent(message, pi.getMarkdownTheme()));
        break;
    }
  }

  private request(content: Extract<Message, { role: "user" }>["content"]): void {
    const text = typeof content === "string" ? content : content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
    const skill = pi.parseSkillBlock(text);
    // RUIDO -> Una skill entra en la conversación con todo su texto: se enseña cómo se pidió.
    const shown = skill ? [`/skill:${skill.name}`, skill.userMessage].filter(Boolean).join(" ") : text;
    if (shown.trim()) this.view.addChild(new pi.UserMessageComponent(shown, pi.getMarkdownTheme(), 1, this.transformers()));
  }

  private reply(): AssistantMessageComponent {
    const reply = new pi.AssistantMessageComponent(undefined, this.hideThinking, pi.getMarkdownTheme(), undefined, 1, this.transformers());
    this.replies.push(reply);
    this.view.addChild(reply);
    return reply;
  }

  private stream(message: Assistant, live: boolean): void {
    this.streaming?.updateContent(message, live);
    for (const block of message.content) {
      if (block.type !== "toolCall") continue;
      const tool = this.tool(block.id, block.name, block.arguments);
      if (live) tool.updateArgs(block.arguments);
      else tool.setArgsComplete();
    }
  }

  // Una respuesta cortada deja llamadas que nunca tendrán resultado: su recibo lo dice.
  private stopped(message: Assistant): void {
    if (message.stopReason !== "aborted" && message.stopReason !== "error") return;
    const text = message.stopReason === "aborted" ? this.words.interrupted : (message.errorMessage ?? "error");
    for (const block of message.content) {
      if (block.type === "toolCall") this.tools.get(block.id)?.updateResult({ content: [{ type: "text", text }], isError: true });
    }
  }

  private tool(id: string, name: string, args: unknown): ToolExecutionComponent {
    const known = this.tools.get(id);
    if (known) return known;
    const session = this.session;
    if (!session) throw new Error("una herramienta sin sesión");
    const renderers = session.extensionRunner.resolveToolRenderers(name, () => session.getToolDefinition(name));
    const tool = new pi.ToolExecutionComponent(name, id, args, {}, renderers, this.tui, session.sessionManager.getCwd());
    tool.setExpanded(this.expanded);
    this.tools.set(id, tool);
    this.view.addChild(tool);
    return tool;
  }

  private transformers(): ReturnType<AgentSession["extensionRunner"]["getMarkdownTransformers"]> {
    return this.session?.extensionRunner.getMarkdownTransformers() ?? [];
  }
}
