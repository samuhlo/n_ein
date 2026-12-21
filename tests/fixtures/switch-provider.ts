// Proveedor determinista con dos modelos: «agotado» corta el turno como Codex sin cuota y «otro»
// responde. Cada llamada queda en N_EIN_TEST_LOG con el modelo y el último mensaje del usuario.
import { appendFileSync } from "node:fs";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const model = (id: string) => ({
  id, name: id, reasoning: false, input: ["text" as const],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 272000, maxTokens: 1000,
});

export default function (pi: ExtensionAPI) {
  pi.registerProvider("switch-test", {
    api: "switch-test",
    apiKey: "fixture",
    baseUrl: "http://127.0.0.1",
    models: [model("agotado"), model("otro")],
    streamSimple(model, context, options) {
      const stream = createAssistantMessageEventStream();
      const message: any = {
        role: "assistant", api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(),
        content: [{ type: "text", text: `SWITCH_DONE ${model.id}` }], stopReason: "stop",
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
      };
      const last = context.messages.filter((entry) => entry.role === "user").at(-1)?.content;
      appendFileSync(process.env.N_EIN_TEST_LOG!, JSON.stringify({ model: model.id, last: JSON.stringify(last) }) + "\n");
      queueMicrotask(async () => {
        if (model.id === "agotado") {
          await options?.onProviderStreamEvent?.({ type: "codex.rate_limits", rate_limits: { limit_reached: true, primary: { used_percent: 100, window_minutes: 300, reset_at: Math.floor(Date.now() / 1000) + 7200 } } }, model);
          stream.push({ type: "error", reason: "error", error: { ...message, provider: "openai-codex", content: [], stopReason: "error", errorMessage: "Codex error: The usage limit has been reached" } });
        } else stream.push({ type: "done", reason: "stop", message });
        stream.end();
      });
      return stream;
    },
  });
}
