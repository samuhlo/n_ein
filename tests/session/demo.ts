// [CHECK] La demo reproduce un turno entero, pregunta y se deja interrumpir, sin Pi ni terminal.
import { strict as assert } from "node:assert";
import { DemoEngine } from "../../session/src/demo.ts";
import type { EngineEvent } from "../../session/src/engine.ts";

const events: EngineEvent[] = [];
const demo = new DemoEngine(async () => {});
const count = (type: EngineEvent["type"]): number => events.filter((event) => event.type === type).length;
const until = async (done: () => boolean): Promise<void> => { for (let tries = 0; !done(); tries++) { assert.ok(tries < 1_000, "la demo no avanza"); await Bun.sleep(1); } };
demo.listen((event) => { events.push(event); if (event.type === "question" && count("question") === 1) demo.answer(event.question.id, { value: event.question.options?.[0] ?? "" }); });
await demo.prompt("hola");
await until(() => count("settled") === 1);
assert.deepEqual([count("toolStart"), count("toolEnd"), count("question"), count("message")], [5, 5, 1, 2]);
assert.deepEqual(events.at(-1), { type: "settled", aborted: false });
assert.equal((await demo.stats()).contextPercent, 25);
await demo.prompt("otra");
await until(() => count("question") === 2);
await demo.abort();
assert.deepEqual(events.at(-1), { type: "settled", aborted: true });
assert.equal(count("withdrawn"), 1, "la pregunta abierta se retira al interrumpir");
await demo.close();
assert.deepEqual(events.at(-1), { type: "exited" });
console.log("sesión TS: demo entera e interrumpida");
