import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { activityOf, ACTIVITY_EVENT } from "../pi-package/claude-plugin/hooks/activity-core.ts";
import registerActivity from "../pi-package/extensions/activity.ts";

// [CORE] Qué hace el agente, por la herramienta que usa: los nombres de Claude y los de Pi. Los casos son
// un fichero común con la tabla de Go de nein tui (go/internal/tui/activity.go), para que no se separen.
const cases: Array<[string, Record<string, unknown>, string]> = JSON.parse(readFileSync(new URL("./fixtures/activity-cases.json", import.meta.url), "utf8"));
for (const [tool, input, expected] of cases) assert.equal(activityOf(tool, input), expected, `${tool} ${JSON.stringify(input)}`);

// [FLOW] En Pi: el mensaje de trabajo dice el modo al instante y el TODO recibe la fase de cada herramienta.
const handlers = new Map<string, (event: any, ctx: any) => void>();
const emitted: unknown[] = [];
registerActivity({
  on(name: string, handler: (event: any, ctx: any) => void) { handlers.set(name, handler); },
  events: { emit(channel: string, data: unknown) { if (channel === ACTIVITY_EVENT) emitted.push(data); }, on: () => () => {} },
} as any);
const messages: Array<string | undefined> = [];
const ctx = { hasUI: true, ui: { setWorkingMessage(message?: string) { messages.push(message); } } };
const fire = (name: string, event: unknown = {}) => handlers.get(name)?.(event, ctx);

fire("agent_start");
assert.equal(messages.at(-1), "thinking…");
fire("message_update", { assistantMessageEvent: { type: "text_start", contentIndex: 0, partial: { content: [] } } });
assert.equal(messages.at(-1), "writing…");
fire("message_update", { assistantMessageEvent: { type: "toolcall_start", contentIndex: 1, partial: { content: [{ type: "text" }, { type: "toolCall", name: "write", arguments: {} }] } } });
assert.equal(messages.at(-1), "coding…", "mientras escribe la llamada ya se sabe qué herramienta es");
fire("tool_execution_start", { toolCallId: "1", toolName: "bash", args: { command: "bun test" } });
assert.equal(messages.at(-1), "testing…");
assert.deepEqual(emitted, ["testing"]);
fire("turn_start");
assert.equal(messages.at(-1), "thinking…");
fire("agent_end");
assert.equal(messages.at(-1), undefined, "al acabar vuelve el mensaje de Pi");
assert.deepEqual(emitted, ["testing", null], "y el TODO pierde la fase");

console.log("activity: cada herramienta dice qué hace el agente, en Pi y en Claude");
