// Proveedor determinista: pide por bash quién dice el entorno que escribe, y repite lo que contestó.
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const NONE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
export default function (pi: ExtensionAPI) {
  let answered = "";
  pi.on("tool_result", (event) => { answered = JSON.stringify(event.content); });
  pi.registerProvider("author-test", {
    api: "author-test", apiKey: "fixture", baseUrl: "http://127.0.0.1",
    models: [{ id: "gpt-de-prueba", name: "test", reasoning: false, input: ["text"], cost: NONE, contextWindow: 272_000, maxTokens: 1000 }],
    streamSimple(model) {
      const stream = createAssistantMessageEventStream(), stopReason = answered ? "stop" : "toolUse";
      const message: any = {
        role: "assistant", api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(), stopReason,
        content: answered ? [{ type: "text", text: answered }] : [{ type: "toolCall", id: "who", name: "bash", arguments: { command: 'echo "AUTOR=$N_EIN_AUTHOR_MODEL"' } }],
        usage: { ...NONE, totalTokens: 0, cost: { ...NONE, total: 0 } },
      };
      queueMicrotask(() => { stream.push({ type: "done", reason: stopReason, message }); stream.end(); });
      return stream;
    },
  });
}
