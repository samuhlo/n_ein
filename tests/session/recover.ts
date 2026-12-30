// =============================================================================
// [CHECK] RECUPERAR UNA SESIÓN
// Mientras Pi llega con la conversación se dice que se está recuperando, y deja
// de decirse cuando llega, falla o no se cambia. Por su id se abre solo la
// pedida, sin leer las demás. Con Pi real y sin modelo.
// =============================================================================
import { strict as assert } from "node:assert";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { argv, bench, FakeTerminal, until } from "./screen.ts";
import { FakeEngine } from "./player.ts";
import { STILL, SURVEY } from "./scripts.ts";

const { project, home } = bench("recover");
const { LateEngine } = await import("../../session/src/late-engine.ts");
const { painter } = await import("../../session/src/paint.ts");
const { screen } = await import("../../session/src/screen.ts");
const { Session } = await import("../../session/src/session.ts");
const { animated } = await import("../../session/src/motion.ts");
type Options = ConstructorParameters<typeof Session>[1];
type Engine = ConstructorParameters<typeof Session>[0];

// [UI] Con la App y su reloj de verdad: una respuesta que llega letra a letra avanza seguida, no cada 80 ms
{
  const { App } = await import("../../session/src/app.ts"), { Stored } = await import("../../session/src/stored.ts");
  const engine = new FakeEngine({ ...STILL, name: "" }, () => SURVEY), terminal = new FakeTerminal();
  const app = new App(engine, { project, packageRoot: "", channel: "dev", lang: "es", resumed: false, stored: new Stored("", "dev"), terminal, sessions: async () => [] });
  app.start();
  await until("abre", () => terminal.running && app.session.loaded, () => terminal.written);
  app.session.startTurn("hola");
  const steps: number[] = [];
  let shown = 0;
  for (const start = performance.now(); performance.now() - start < 1_500;) {
    engine.tell({ type: "text", block: 0, text: "a" });
    await Bun.sleep(20);
    const seen = app.session.entries.at(-1)?.seen ?? 0;
    if (seen > shown) { shown = seen; steps.push(performance.now()); }
  }
  await app.stop();
  const gaps = steps.slice(1).map((at, index) => at - steps[index]!).sort((a, b) => a - b);
  assert.ok(gaps[gaps.length >> 1]! < 60, `mediana entre avances: ${gaps[gaps.length >> 1]} ms`);
}

const LOADING = "recuperando la sesión…";
let now = 1_000_000;
const history: FakeEngine["history"] = async () => [{ type: "user", text: "lo de ayer" }];
const engineWith = (): FakeEngine => Object.assign(new FakeEngine({ ...STILL, name: "" }, () => SURVEY), { history });
function opened(engine: Engine, extra: Partial<Options> = {}) {
  const options = {
    project, packageRoot: "", channel: "dev", lang: "es", motion: "full", hideThinking: false, resumed: true, mouse: true, notifications: false, copyTo: "", now: () => now,
    survey: async () => ({ path: "", closed: false, commits: [], merged: "", ...SURVEY, root: "", worktree: "", tasks: [] }), diff: async () => [], files: async () => [], sessions: async () => [{ id: "s-2", path: "/s/2", last: "la otra", when: new Date(0) }],
    remember() {}, saveHideThinking() {}, saveMotion() {}, copy() {}, notify() {}, edit: async () => {}, leave() {}, ...extra,
  } satisfies Options;
  const s = new Session(engine, options, painter(false));
  s.start();
  s.resize(120, 34);
  return s;
}
const text = (s: InstanceType<typeof Session>): string => screen(s).lines.join("\n");
const press = (s: InstanceType<typeof Session>, name: string): void => s.key({ name, text: "" });
const later = <T>() => { let arrive!: (value: T) => void, fail!: (error: Error) => void; const promise = new Promise<T>((yes, no) => { arrive = yes; fail = no; }); return { promise, arrive, fail }; };

// [UI] Desde el primer fotograma, con el tiempo que lleva y el reloj en marcha; al llegar la conversación se va
const pi = later<Engine>(), s = opened(new LateEngine(pi.promise));
assert.ok(text(s).includes(LOADING), text(s));
now += 2_000;
assert.match(text(s), /recuperando la sesión… {2}2 s/);
assert.ok(animated(s));
pi.arrive(engineWith());
await s.idle();
assert.ok(text(s).includes("lo de ayer") && !text(s).includes(LOADING), text(s));

// [FLOW] Lo enviado mientras tanto espera en la cola y entra detrás de la historia, una vez y con ein trabajando
const typed = (one: InstanceType<typeof Session>, said: string): void => { for (const char of said) one.key({ name: char === " " ? "space" : char, text: char }); press(one, "enter"); };
{
  const slow = later<Engine>(), one = opened(new LateEngine(slow.promise)), engine = engineWith();
  typed(one, "sigue");
  typed(one, "y prueba");
  assert.match(text(one), /recuperando la sesión[^]*en cola {2}sigue[^]*en cola {2}y prueba/);
  slow.arrive(engine);
  await one.idle();
  engine.tell({ type: "user", text: "sigue" });
  assert.deepEqual(one.entries.map((entry) => entry.text), ["lo de ayer", "sigue"]);
  assert.ok(one.working);
  assert.deepEqual(engine.log, ["encargo sigue", "cola y prueba"]);
}
// esc lo devuelve a la entrada, y también que Pi no llegue
for (const fails of [false, true]) {
  const slow = later<Engine>(), one = opened(new LateEngine(slow.promise)), engine = engineWith();
  typed(one, "sigue");
  if (fails) slow.fail(new Error("no abre"));
  else { press(one, "esc"); slow.arrive(engine); }
  await one.idle();
  assert.equal(one.editor.value, "sigue");
  assert.deepEqual([engine.log, one.working], [[], false]);
}

// Una conversación nueva no recupera nada, y si Pi no llega se dice eso
assert.ok(!text(opened(new LateEngine(new Promise(() => {})), { resumed: false })).includes(LOADING));
const broken = later<Engine>(), b = opened(new LateEngine(broken.promise));
broken.fail(new Error("no hay ninguna sesión"));
await b.idle();
assert.ok(text(b).includes("no hay ninguna sesión") && !text(b).includes(LOADING), text(b));

// [FLOW] También al cambiar con /sesiones: si una extensión lo impide, se calla y sigue la que había
for (const accepted of [true, false]) {
  const change = later<boolean>(), engine = Object.assign(engineWith(), { switchSession: () => change.promise }), one = opened(engine);
  await one.idle();
  for (const char of "/sesiones") one.key({ name: char, text: char });
  await one.idle();
  press(one, "enter");
  await one.idle();
  press(one, "enter");
  assert.ok(text(one).includes(LOADING), text(one));
  change.arrive(accepted);
  await one.idle();
  assert.ok(text(one).includes("lo de ayer") && !text(one).includes(LOADING), text(one));
}

// Quien sale en pleno cambio no deja un encargo en marcha detrás
{
  const change = later<boolean>(), engine = Object.assign(engineWith(), { switchSession: () => change.promise, close: () => new Promise<void>(() => {}) }), one = opened(engine);
  await one.idle();
  typed(one, "/sesiones");
  await one.idle();
  press(one, "enter");
  await Bun.sleep(0);
  typed(one, "borra todo");
  assert.deepEqual(one.early, ["borra todo"]);
  one.quit();
  change.arrive(true);
  await Bun.sleep(20);
  assert.deepEqual(engine.log, []);
}

// Y al reabrir tras una caída, llegue o no
for (const fails of [false, true]) {
  const again = later<Engine>(), engine = engineWith(), one = opened(engine, { reopen: () => again.promise });
  await one.idle();
  engine.tell({ type: "exited", error: "se cayó" });
  press(one, "r");
  assert.ok(text(one).includes(LOADING), text(one));
  if (fails) again.fail(new Error("sigue roto")); else again.arrive(engineWith());
  await one.idle();
  assert.ok(text(one).includes(fails ? "sigue roto" : "lo de ayer") && !text(one).includes(LOADING), text(one));
}

// [DATA] Por su id se abre la del proyecto sin leer las demás; un trozo del id, otra carpeta y un fichero vacío siguen como antes
process.chdir(project);
const { openHost } = await import("../../session/src/host.ts"), { pi: agent } = await import("../../session/src/pi.ts");
const sessions = join(home, "sessions"), id = (last: string): string => `01a2a95c-1ebd-7239-8886-fc469dc411${last}`;
mkdirSync(sessions, { recursive: true });
const save = (last: string, cwd: string): string => {
  const path = join(sessions, `2026-12-24T18-41-56-413Z_${id(last)}.jsonl`);
  writeFileSync(path, cwd && `${JSON.stringify({ type: "session", version: 3, id: id(last), timestamp: "2026-12-24T18:41:56.413Z", cwd })}\n`);
  return path;
};
save("aa", project);
save("bb", "/otro/proyecto");
const empty = save("cc", "");
const list = agent.SessionManager.list;
let listed = 0;
agent.SessionManager.list = (...args) => { listed++; return list.apply(agent.SessionManager, args); };
const openedId = async (wanted: string): Promise<string> => {
  const { runtime } = await openHost(argv("--session", wanted), project), found = runtime.session.sessionManager.getSessionId();
  await runtime.dispose();
  return found;
};
assert.equal(await openedId(id("aa")), id("aa"));
assert.equal(listed, 0, "abrir por id no lee todas las sesiones");
assert.equal(await openedId(id("aa").slice(0, 20)), id("aa"));
assert.equal(listed, 1);
await assert.rejects(openedId(id("bb")), /no hay ninguna sesión/);
await assert.rejects(openedId(id("cc")), /no hay ninguna sesión/);
assert.equal(statSync(empty).size, 0, "un fichero vacío no se toca");

console.log("sesión: se dice que se recupera, y por id se abre solo la pedida");
process.exit(0);
