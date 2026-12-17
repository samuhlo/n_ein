// Proveedor determinista: responde como Codex, con las cabeceras de cuota que manda su API.
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
export default function (pi: ExtensionAPI) {
  pi.registerProvider("usage-test", {
    api: "usage-test",
    apiKey: "fixture",
    baseUrl: "http://127.0.0.1",
    models: [
      {
        id: "model",
        name: "test",
        reasoning: false,
        input: ["text"],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 272000,
        maxTokens: 1000,
      },
    ],
    streamSimple(model, context, options) {
      const stream = createAssistantMessageEventStream();
      const message: any = {
        role: "assistant",
        api: model.api,
        provider: model.provider,
        model: model.id,
        timestamp: Date.now(),
        content: [{ type: "text", text: "USAGE_DONE" }],
        stopReason: "stop",
        usage: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
      };
      queueMicrotask(async () => {
        // «flujo» responde como Codex por WebSocket: sin cabeceras, con la cuota dentro del flujo.
        const last = JSON.stringify(context.messages.at(-1)?.content ?? "");
        // «límite» corta el turno como Codex con la cuota agotada: lectura en el flujo y error sin hora.
        if (last.includes("límite")) {
          await options?.onProviderStreamEvent?.({ type: "codex.rate_limits", rate_limits: { limit_reached: true, primary: { used_percent: 100, window_minutes: 300, reset_at: Math.floor(Date.now() / 1000) + 7200 } } }, model);
          stream.push({ type: "error", reason: "error", error: { ...message, provider: "openai-codex", content: [], stopReason: "error", errorMessage: "Codex error: The usage limit has been reached" } });
          stream.end();
          return;
        }
        if (last.includes("flujo")) await options?.onProviderStreamEvent?.({ type: "codex.rate_limits", rate_limits: { limit_reached: false, primary: { used_percent: 9, window_minutes: 300 }, secondary: { used_percent: 1, window_minutes: 10080 } } }, model);
        else await options?.onResponse?.({ status: 200, headers: { "x-codex-primary-used-percent": "37", "x-codex-primary-window-minutes": "300" } }, model);
        stream.push({ type: "done", reason: "stop", message });
        stream.end();
      });
      return stream;
    },
  });
}
