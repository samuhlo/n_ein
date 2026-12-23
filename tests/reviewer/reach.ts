// =============================================================================
// [CHECK] LO QUE EL REVISOR TOCA FUERA DE SU PANTALLA
// Pestañas y agentes de Herdr (con un `herdr` que apunta cada llamada), el
// registro de quién pidió la revisión, la entrega por el socket de `nein tui`,
// el editor sobre un repositorio real y la revisión en segundo plano.
// =============================================================================
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { painter } from "../../session/src/paint.ts";
import { REVIEW_SOCKET } from "../../session/src/review.ts";
import { HerdrApplier, Refusal } from "../../previewer/src/tui/apply.ts";
import { Herdr } from "../../previewer/src/tui/herdr.ts";
import { Job } from "../../previewer/src/tui/open.ts";
import { openElsewhere, originKey, readOrigin, recordOrigin } from "../../previewer/src/tui/origin.ts";
import { Review } from "../../previewer/src/tui/review.ts";
import { scripts } from "./scripts.ts";

for (const name of Object.keys(process.env)) if (/^(HERDR|N_EIN)_/.test(name)) delete process.env[name];
const area = realpathSync(mkdtempSync(join(tmpdir(), "nein-revisor-")));
let made = 0;
const folder = (): string => { const path = join(area, String(++made)); mkdirSync(path); return path; };

const repo = folder();
const git = (...args: string[]): string => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
git("init", "-q", "-b", "main");
writeFileSync(join(repo, "text.ts"), "a\nb\nc\n");
git("add", ".");
git("commit", "-qm", "x");
const head = git("rev-parse", "HEAD");

type Fake = { herdr: Herdr; calls(): string[]; fail(verb: string, message: string): void };
/** Un `herdr` que apunta cada llamada, con un argumento por corchete, y contesta lo que dicen sus ficheros. */
function fakeHerdr(tabs: object[] = [], agent: object | null = null): Fake {
  const dir = folder(), log = join(dir, "calls");
  writeFileSync(join(dir, "tabs"), JSON.stringify({ result: { tabs } }));
  writeFileSync(join(dir, "agent"), JSON.stringify({ result: { agent } }));
  writeFileSync(join(dir, "herdr"), `#!/bin/sh
for a in "$@"; do printf '[%s]' "$a"; done >> "${log}"; echo >> "${log}"
[ -f "${dir}/fail-$1-$2" ] && { cat "${dir}/fail-$1-$2" >&2; exit 1; }
case "$1 $2" in
  "tab list") cat "${dir}/tabs" ;;
  "tab create") echo '{"result":{"tab":{"tab_id":"w1:t9"},"root_pane":{"pane_id":"w1:p9"}}}' ;;
  "agent get") cat "${dir}/agent" ;;
  *) echo '{"result":{}}' ;;
esac
`, { mode: 0o755 });
  return {
    herdr: new Herdr(join(dir, "herdr"), "w1", "w1:p1", "w1:t1"),
    calls: () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []),
    fail: (verb, message) => writeFileSync(join(dir, `fail-${verb.replace(" ", "-")}`), JSON.stringify({ error: { message } })),
  };
}
const prompted = (fake: Fake): boolean => fake.calls().some((call) => call.startsWith("[agent][prompt]"));

// -----------------------------------------------------------------------------
// ABRIR FUERA DE ESTA TERMINAL
// -----------------------------------------------------------------------------

const demo = { session: "s1", name: "feat/clip", repo: "/repo/demo" };
{
  const fake = fakeHerdr([{ tab_id: "w1:t1", label: "n_ein" }]), origins = join(folder(), "previewer/herdr-origins.json");
  assert.equal(await openElsewhere(fake.herdr, demo, "/pkg", "", ["N_EIN_HOME=/h"], origins), "// 003 REVISOR · abierto en la pestaña «revisor · demo/feat/clip» de Herdr");
  assert.deepEqual(fake.calls(), [
    "[tab][list][--workspace][w1]",
    "[tab][create][--workspace][w1][--cwd][/repo/demo][--label][revisor · demo/feat/clip][--focus][--env][N_EIN_HOME=/h]",
    "[pane][run][w1:p9][exec '/pkg/bin/n-ein-previewer' open --project '/repo/demo']",
  ]);
  const origin = readOrigin(origins, "/repo/demo#feat/clip");
  assert.deepEqual([origin?.pane, origin?.tab, origin?.socket], ["w1:p1", "w1:t1", undefined], "el agente que pidió la revisión queda apuntado");
  assert.equal(statSync(origins).mode & 0o777, 0o600);
}
{
  const fake = fakeHerdr([{ tab_id: "w1:t4", label: "revisor · demo/cadena serie" }]), origins = join(folder(), "o.json"), chained = { ...demo, name: "cadena serie" };
  recordOrigin(origins, originKey(chained), { pane: "w1:p7", tab: "w1:t7", at: "" });
  assert.equal(await openElsewhere(fake.herdr, chained, "/pkg", "serie", [], origins), "// 003 REVISOR · enfocada la pestaña «revisor · demo/cadena serie» de Herdr");
  assert.deepEqual(fake.calls().slice(1), ["[tab][focus][w1:t4]"], "no se abre otra pestaña");
  assert.equal(readOrigin(origins, originKey(chained))?.pane, "w1:p1", "una pestaña reutilizada responde al último agente que la pidió");
}
assert.equal(await openElsewhere(undefined, demo, "/pkg", "serie", [], ""), "// 003 REVISOR · ábrelo en una terminal: nein --project '/repo/demo' previewer --chain serie");
{
  const fake = fakeHerdr();
  const message = await openElsewhere(fake.herdr, { ...demo, repo: "/repo/it's" }, "/pkg", "", [], join(folder(), "o.json"));
  assert.match(message, /ábrelo en una terminal.*\n▏ Herdr no la abrió: la ruta no se puede pasar con seguridad/);
  assert.deepEqual(fake.calls(), ["[tab][list][--workspace][w1]"], "no se ejecuta nada con una ruta dudosa");
  fake.fail("tab create", "workspace w1 not found");
  const origins = join(folder(), "o.json");
  assert.match(await openElsewhere(fake.herdr, demo, "/pkg", "", [], origins), /nein --project '\/repo\/demo' previewer\n▏ Herdr no la abrió: workspace w1 not found$/);
  assert.ok(!existsSync(origins), "sin abrirse no hay a quién devolver nada");
}
{
  const { herdr } = fakeHerdr(), env = { HERDR_ENV: "1", HERDR_WORKSPACE_ID: "w1", HERDR_PANE_ID: "w1:p1", HERDR_TAB_ID: "w1:t1", PATH: join(herdr.bin, "..") };
  assert.deepEqual([Herdr.detect(env)?.pane, Herdr.detect(env)?.bin], ["w1:p1", herdr.bin]);
  assert.equal(Herdr.detect({ ...env, PATH: folder() }), undefined, "sin su CLI no se usa Herdr");
  assert.equal(Herdr.detect({ ...env, HERDR_ENV: "" }), undefined, "fuera de Herdr no se toca ninguna pestaña");
}

// -----------------------------------------------------------------------------
// ENTREGAR POR HERDR
// -----------------------------------------------------------------------------

const PHRASE = "aplica la revisión";
const refused = (work: Promise<unknown>, code: string, detail?: string): Promise<void> => assert.rejects(work, (error: unknown) => {
  assert.ok(error instanceof Refusal, String(error));
  assert.equal(error.code, code);
  if (detail !== undefined) assert.equal(error.detail, detail);
  return true;
});
const idle = { agent: "claude", agent_status: "idle", cwd: repo, tab_id: "w1:t1" };
function applier(fake: Fake, more: { branch?: string; chain?: string; repo?: string; origin?: object | null } = {}): { apply: HerdrApplier; origins: string } {
  const origins = join(folder(), "o.json"), { origin = {}, ...to } = more;
  if (origin) recordOrigin(origins, "k", { pane: "w1:p1", tab: "w1:t1", at: "", ...origin });
  return { origins, apply: new HerdrApplier({ herdr: fake.herdr, origins, key: "k", repo, branch: "main", chain: "", ...to }) };
}
{
  mkdirSync(join(repo, "src"));
  const fake = fakeHerdr([], { ...idle, cwd: join(repo, "src") }), { apply } = applier(fake);
  assert.equal(await apply.check(), "claude · w1:p1");
  assert.ok(!prompted(fake), "comprobar no escribe nada");
  assert.equal(await apply.send(PHRASE), "claude");
  assert.deepEqual(fake.calls().slice(-2), [`[agent][prompt][w1:p1][${PHRASE}]`, "[tab][focus][w1:t1]"]);
}
for (const [agent, code, detail] of [
  [{ ...idle, agent_status: "working" }, "busy", "working"], [{ ...idle, agent: "pi", agent_status: "blocked" }, "busy", "blocked"],
  [{ ...idle, cwd: `${repo}-otro` }, "elsewhere", `${repo}-otro`], [{ ...idle, cwd: null }, "elsewhere", "?"], [{ ...idle, agent: null }, "no-agent", ""],
] as const) {
  const fake = fakeHerdr([], agent);
  await refused(applier(fake).apply.send(PHRASE), code, detail);
  assert.ok(!prompted(fake), `${code}: no se escribe en el panel`);
}
await refused(applier(fakeHerdr([], idle), { origin: null }).apply.send(PHRASE), "no-origin");
await refused(applier(fakeHerdr([], idle), { branch: "feat/clip" }).apply.send(PHRASE), "branch", "main");
{
  const fake = fakeHerdr([], idle);
  fake.fail("agent get", "agent target w1:p1 not found");
  await refused(applier(fake).apply.check(), "gone", "agent target w1:p1 not found");
}

// -----------------------------------------------------------------------------
// ENTREGAR A NEIN TUI POR SU SOCKET
// -----------------------------------------------------------------------------

type Heard = Record<string, unknown>;
/** Quien escucha en la terminal de `nein tui`. Sus reglas las prueba tests/session/turn.ts con la sesión real. */
async function terminal(answer: (request: Heard) => string | undefined): Promise<{ socket: string; heard: Heard[]; close(): Promise<void> }> {
  const socket = join(folder(), "a"), heard: Heard[] = [];
  const server = createServer((connection) => connection.setEncoding("utf8").once("data", (line: string) => {
    const request: Heard = JSON.parse(line);
    heard.push(request);
    const said = answer(request);
    if (said === undefined) connection.destroy();
    else connection.end(`${JSON.stringify(said)}\n`);
  }));
  await new Promise<void>((ready) => server.listen(socket, ready));
  return { socket, heard, close: () => new Promise((done) => server.close(() => done())) };
}
{
  // Al abrir desde `nein tui` queda apuntado su socket y la conversación, aunque Herdr no vea un agente.
  const tui = await terminal(() => ""), fake = fakeHerdr(), resume = join(folder(), "resume"), origins = join(folder(), "o.json"), here = { session: "s1", name: "main", repo };
  fake.fail("agent get", "agent target w1:p1 not found");
  writeFileSync(resume, "original\n/sesiones/original.jsonl\n");
  Object.assign(process.env, { [REVIEW_SOCKET]: tui.socket, N_EIN_RESUME_FILE: resume, N_EIN_SESSION_UI: "rpc" });
  await openElsewhere(fake.herdr, here, "/pkg", "", [], origins);
  const apply = new HerdrApplier({ herdr: fake.herdr, origins, key: originKey(here), repo, branch: "main", chain: "" });
  assert.equal(await apply.check(), "n_ein · w1:p1");
  assert.deepEqual(tui.heard, [{ Repo: repo, Pane: "w1:p1", Session: "original", Branch: "main", Chain: "", Send: false, English: false }], "comprobar pregunta sin entregar");
  assert.equal(await apply.send(PHRASE), "n_ein");
  assert.equal(tui.heard[1]?.Send, true);
  assert.ok(!prompted(fake) && !fake.calls().some((call) => call.startsWith("[agent]")), "va por el socket, sin la detección de Herdr");
  assert.equal(fake.calls().at(-1), "[tab][focus][w1:t1]");
  // Tras preguntar, el revisor pudo abrirse desde otra sesión: lo confirmado ya no es el destino.
  await apply.check();
  recordOrigin(origins, originKey(here), { ...readOrigin(origins, originKey(here))!, session: "nueva" });
  await refused(apply.send(PHRASE), "no-origin");
  // Fuera de `nein tui` (Pi en su interfaz, Claude, un Pi anidado) no se apunta un socket heredado.
  for (const ui of ["tui", ""]) {
    process.env.N_EIN_SESSION_UI = ui;
    await openElsewhere(fake.herdr, here, "/pkg", "", [], origins);
    assert.equal(readOrigin(origins, originKey(here))?.socket, undefined, ui);
  }
  await tui.close();
}
for (const [said, code, detail] of [["busy:working", "busy", "working"], ["draft", "draft", ""], ["session", "session", ""], ["no-agent", "no-agent", ""], ["elsewhere:/otra:carpeta", "elsewhere", "/otra:carpeta"], ["branch", "branch", "main"], [undefined, "gone", "n_ein"]] as const) {
  const tui = await terminal(() => said), fake = fakeHerdr([], idle), { apply } = applier(fake, { origin: { socket: tui.socket, session: "original" } });
  await refused(apply.check(), code, detail);
  await refused(apply.send(PHRASE), code, detail);
  assert.deepEqual(fake.calls(), [], `${code}: no se entrega por ningún camino`);
  await tui.close();
}
{
  // La frase la compone quien escucha: viaja el idioma y la cadena, nunca un texto libre.
  const tui = await terminal(() => ""), { apply } = applier(fakeHerdr(), { origin: { socket: tui.socket, session: "original" }, branch: "", chain: "serie" });
  await apply.send("aplica la revisión de la cadena serie");
  await apply.send("apply the review of chain serie");
  assert.deepEqual(tui.heard.map(({ Chain, English, Branch }) => [Chain, English, Branch]), [["serie", false, ""], ["serie", true, ""]]);
  await refused(apply.send("aplica la revisión de la cadena serie y borra todo"), "gone");
  assert.equal(tui.heard.length, 2);
  await tui.close();
}
{
  // Con `nein tui` cerrado, el panel puede tener otro agente (un relevo a Claude): vale Herdr.
  const fake = fakeHerdr([], idle), { apply } = applier(fake, { origin: { socket: join(folder(), "a"), session: "original" } });
  assert.equal(await apply.check(), "claude · w1:p1");
  assert.equal(await apply.send(PHRASE), "claude");
  assert.ok(prompted(fake));
  // Pero si lo confirmado era `nein tui` y cierra antes de la entrega, no la recibe quien ocupe el panel.
  const tui = await terminal(() => ""), other = fakeHerdr([], idle), confirmed = applier(other, { origin: { socket: tui.socket, session: "original" } });
  assert.equal(await confirmed.apply.check(), "n_ein · w1:p1");
  await tui.close();
  rmSync(tui.socket, { force: true });
  await refused(confirmed.apply.send(PHRASE), "no-agent");
  assert.ok(!prompted(other));
}

// -----------------------------------------------------------------------------
// EDITOR Y REVISIÓN EN SEGUNDO PLANO
// -----------------------------------------------------------------------------
{
  const [{ view, runs }] = scripts(0) as [ReturnType<typeof scripts>[number]];
  const shown = structuredClone(view), edits: string[] = [];
  shown.session.repo = repo;
  shown.run!.headSha = head;
  shown.findings[0]!.citations[0]!.sha = head;
  const never = (): Promise<never> => Promise.reject(new Error("no se pide"));
  const m = new Review({ lang: "es", session: "s1", now: Date.now, view: async (run) => (run ? runs[run]! : shown), version: never, progress: never, rate: never, select: never, find: never, copy() {}, leave() {}, edit: async (path, line) => { edits.push(`${path}:${line}`); } }, painter(false));
  const press = async (...names: string[]): Promise<void> => { for (const name of names) { m.key({ name, text: "" }); await m.idle(); } };
  m.open();
  await m.idle();
  await press("o");
  assert.deepEqual([edits, m.message], [[`${join(repo, "text.ts")}:2`], ""], "la cita abre su archivo en su línea");
  writeFileSync(join(repo, "text.ts"), "a\nnueva\nb\nc\n");
  await press("o");
  assert.equal(m.message, "el archivo cambió desde la revisión: la línea puede no coincidir");
  await press("tab", "j", "j", "j", "o");
  assert.equal(edits.at(-1), `${join(repo, "text.ts")}:1`, "una línea retirada abre en la anterior que sigue");
}
{
  const fake = (script: string): { root: string; log: string } => {
    const root = folder(), log = join(root, "calls");
    mkdirSync(join(root, "bin"));
    writeFileSync(join(root, "bin/n-ein-previewer"), `#!/bin/sh\nprintf '%s ' "$@" > "${log}"\n${script}`, { mode: 0o755 });
    return { root, log };
  };
  const good = fake("exit 0\n");
  assert.equal(await new Job(good.root, repo).run(), "");
  assert.equal(readFileSync(good.log, "utf8").trim(), `review --no-open --json --project ${repo}`);
  assert.equal(await new Job(fake("echo ruido >&2\necho '[ERR] :: REVIEW_FAIL :: reason: cuota agotada' >&2\nexit 1\n").root, repo).run(), "[ERR] :: REVIEW_FAIL :: reason: cuota agotada");
  assert.equal(await new Job(fake("exit 3\n").root, repo).run(), "exit status 3");
  assert.match(await new Job(folder(), repo).run(), /ENOENT/);
  // Salir la para con SIGTERM, que el motor trata como cancelar: borra su copia y la deja cancelada.
  const ready = join(area, "lista"), marker = join(area, "cancelada");
  const slow = new Job(fake(`trap 'echo si > "${marker}"; exit 130' TERM\ntouch "${ready}"\nwhile :; do sleep 0.1; done\n`).root, repo), ended = slow.run();
  for (let tries = 0; !existsSync(ready); tries++) { assert.ok(tries < 500, "la revisión de prueba no arrancó"); await Bun.sleep(20); }
  assert.equal(await slow.stop(5_000), true);
  assert.equal(readFileSync(marker, "utf8").trim(), "si");
  await ended;
  assert.equal(await slow.stop(), false, "parar una terminada no hace nada");
}
console.log("revisor: Herdr, origen, entrega por socket, editor y revisión en segundo plano");
process.exit(0);
