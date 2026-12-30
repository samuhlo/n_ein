// Proveedor determinista de la TUI: emite por trozos y cediendo el turno entre ellos, como un
// proveedor real, para que el cliente reciba deltas. Un encargo «bash: <comando>» piensa, anuncia y
// pide ese comando; con su resultado, o ante cualquier otro encargo, responde un texto y cierra.
// «falla una vez» devuelve primero un error de los que Pi reintenta, y «relevo: <frase>» pide el
// relevo a Claude citando esa frase. «login caducado» falla como el puente de Claude: el mismo texto
// como respuesta y como error.
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const EXPIRED = "Failed to authenticate: this login reached its time limit and cannot be renewed. Run `claude auth login` to sign in again, or use `claude setup-token` and set CLAUDE_CODE_OAUTH_TOKEN for unattended jobs";
const usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};
function lastText(message: { content?: unknown } | undefined): string {
  const content = message?.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((block) => (block?.type === "text" ? String(block.text) : "")).join("");
}

export default function (pi: ExtensionAPI) {
  let calls = 0;
  let failed = false;
  pi.registerProvider("tui-test", {
    api: "tui-test",
    apiKey: "fixture",
    baseUrl: "http://127.0.0.1",
    models: [
      {
        id: "model",
        name: "test",
        reasoning: true,
        input: ["text"],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 272000,
        maxTokens: 1000,
      },
    ],
    streamSimple(model, context) {
      const stream = createAssistantMessageEventStream();
      const last = context.messages.at(-1);
      const asked = last?.role === "user" ? lastText(last) : "";
      const command = asked.match(/bash: ([\s\S]+)$/)?.[1];
      const handoff = asked.match(/^relevo: ([\s\S]+)$/)?.[1];
      const partial: any = {
        role: "assistant",
        api: model.api,
        provider: model.provider,
        model: model.id,
        timestamp: Date.now(),
        content: [],
        stopReason: "stop",
        usage,
      };
      const pause = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
      const text = async (value: string): Promise<void> => {
        const contentIndex = partial.content.length;
        const block = { type: "text", text: "" };
        partial.content.push(block);
        stream.push({ type: "text_start", contentIndex, partial });
        for (const delta of value.match(/\S+\s*/g) ?? []) {
          await pause();
          block.text += delta;
          stream.push({ type: "text_delta", contentIndex, delta, partial });
        }
        stream.push({ type: "text_end", contentIndex, content: value, partial });
      };
      void (async () => {
        if (asked.startsWith("falla una vez") && !failed) {
          failed = true;
          const error = { ...partial, stopReason: "error", errorMessage: "529 overloaded" };
          stream.push({ type: "error", reason: "error", error });
          stream.end();
          return;
        }
        stream.push({ type: "start", partial });
        await pause();
        if (asked.startsWith("login caducado")) {
          // El puente repite el fallo como respuesta; los demás solo dan el error.
          const google = asked.endsWith("google"), errorMessage = google ? "401 Invalid authentication credentials. Run /login to sign in again." : EXPIRED;
          if (!google) await text(EXPIRED);
          stream.push({ type: "error", reason: "error", error: { ...partial, provider: google ? "google-ai-ultra" : "claude-bridge", stopReason: "error", errorMessage } });
          stream.end();
          return;
        }
        if (handoff) {
          const toolCall = { type: "toolCall", id: `tui-${++calls}`, name: "nein_handoff", arguments: { destination: "claude", request: handoff } };
          partial.content.push(toolCall);
          stream.push({ type: "toolcall_start", contentIndex: 0, partial });
          stream.push({ type: "toolcall_end", contentIndex: 0, toolCall, partial });
          partial.stopReason = "toolUse";
        } else if (command) {
          const thinking = { type: "thinking", thinking: "" };
          partial.content.push(thinking);
          stream.push({ type: "thinking_start", contentIndex: 0, partial });
          thinking.thinking = "Toca ejecutar un comando.";
          stream.push({ type: "thinking_delta", contentIndex: 0, delta: thinking.thinking, partial });
          stream.push({ type: "thinking_end", contentIndex: 0, content: thinking.thinking, partial });
          await text("Voy a ejecutarlo.");
          await pause();
          const contentIndex = partial.content.length;
          const toolCall = { type: "toolCall", id: `tui-${++calls}`, name: "bash", arguments: { command } };
          partial.content.push(toolCall);
          stream.push({ type: "toolcall_start", contentIndex, partial });
          stream.push({ type: "toolcall_delta", contentIndex, delta: JSON.stringify(toolCall.arguments), partial });
          stream.push({ type: "toolcall_end", contentIndex, toolCall, partial });
          partial.stopReason = "toolUse";
        } else {
          await text(last?.role === "toolResult" ? "TUI_DONE tras la herramienta." : "TUI_DONE sin herramienta.");
        }
        stream.push({ type: "done", reason: partial.stopReason, message: partial });
        stream.end();
      })();
      return stream;
    },
  });
}
