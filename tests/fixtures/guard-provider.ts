// Proveedor determinista: pide un único bash con el comando de la prueba y después cierra. Su modelo
// `judge` es el que revisa: opina lo que diga la prueba y falla si no le llega lo que tiene que juzgar.
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
export default function (pi: ExtensionAPI) {
  let first = true;
  pi.registerProvider("guard-test", {
    api: "guard-test",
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
      { id: "judge", name: "judge", reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 272000, maxTokens: 1000 },
    ],
    streamSimple(model, context, options) {
      const judge = model.id === "judge";
      const stream = createAssistantMessageEventStream(),
        start = first && !judge;
      if (!judge) first = false;
      const told = JSON.stringify(context.messages);
      const opinion = told.includes(JSON.stringify(process.env.N_EIN_TEST_COMMAND).slice(1, -1)) && told.includes("run it") && options?.cacheRetention === "none"
        ? process.env.N_EIN_TEST_OPINION ?? "" : "sin contexto";
      const message: any = {
        role: "assistant",
        api: model.api,
        provider: model.provider,
        model: model.id,
        timestamp: Date.now(),
        content: start
          ? [{ type: "toolCall", id: "run", name: "bash", arguments: { command: process.env.N_EIN_TEST_COMMAND } }]
          : [{ type: "text", text: judge ? opinion : "GUARD_DONE" }],
        stopReason: start ? "toolUse" : "stop",
        usage: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
      };
      queueMicrotask(() => {
        stream.push({ type: "done", reason: message.stopReason, message });
        stream.end();
      });
      return stream;
    },
  });
}
