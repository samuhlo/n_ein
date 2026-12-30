// =============================================================================
// [CHECK] LA SUITE ANTES DEL MODELO
// Repositorios reales con suites de mentira: verde, rota solo en el head, rota
// en las dos, sin comando, sin aislamiento y sin tiempo. El revisor recibe el
// resultado y la revisión lo guarda aunque el modelo falle.
// =============================================================================
import { strict as assert } from "node:assert";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { copiesRoot } from "../previewer/src/copy.ts";
import { review, type ReviewOptions } from "../previewer/src/engine.ts";
import { sandboxedOperations, type Sandbox } from "../previewer/src/sandbox.ts";
import { runGrouped } from "../previewer/src/grouped.ts";
import { ReviewStore } from "../previewer/src/store.ts";
import { declaredSuite } from "../previewer/src/suite.ts";

// Quien ejecuta la prueba puede ser un agente: su modelo no es el autor de estos repositorios.
for (const name of ["N_EIN_AUTHOR_MODEL", "CLAUDECODE"]) delete process.env[name];

const packageRoot = resolve("."), area = mkdtempSync(join(tmpdir(), "nein-previewer-suite-"));
process.env.N_EIN_HOME = join(area, "home");
const injected: Sandbox = { kind: "injected", wrap: (command) => ({ file: "/bin/bash", args: ["-c", command] }) };
const store = new ReviewStore(join(area, "previewer.db"));
const usage = { input: 0, output: 0, cacheRead: 0, usd: 0 };
const text = `\`\`\`json\n${JSON.stringify({ summary: "x", tour: [], findings: [], gaps: [] })}\n\`\`\``;
let made = 0;

type Files = Record<string, string>;
function project(base: Files, head: Files): string {
  const repo = join(area, `p${++made}`);
  mkdirSync(repo);
  const git = (...args: string[]): string => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" });
  const commit = (files: Files): void => {
    for (const [path, content] of Object.entries(files)) { mkdirSync(dirname(join(repo, path)), { recursive: true }); writeFileSync(join(repo, path), content); }
    git("add", "."); git("commit", "-qm", "x");
  };
  git("init", "-q", "-b", "main");
  commit(base);
  git("switch", "-qc", "feat/x");
  commit(head);
  return repo;
}
const doc = (tests: string): Files => ({ "docs/work/2026-12-30-x.md": `# X\n\nEstado: activo · Rama: feat/x\nTests: ${tests}\n\n## Tareas\n` });
/** Cambia de resultado con el contenido de `value`, y deja rastro para probar que corre en una copia aparte. */
const SUITE = 'touch ran; echo "value $(cat value)"; [ "$(cat value)" = good ]\n';

async function run(repo: string, options: Partial<ReviewOptions> = {}) {
  let prompt = "", dirty = false;
  const outcome = await review({
    packageRoot, cwd: repo, store, model: "test/reviewer", log: () => {}, sandbox: injected,
    runner: async (request) => { prompt = request.prompt; dirty = existsSync(join(request.cwd, "ran")); return { text, usage, error: null }; }, ...options,
  });
  assert.equal(dirty, false, "la suite no ensucia la copia del revisor");
  assert.ok(!existsSync(copiesRoot(repo)), "ninguna copia queda atrás");
  return { ...outcome, prompt, suite: outcome.run.suite };
}

try {
  // [DATA] Qué comando declara cada proyecto
  const header = (tests: string): string | undefined => declaredSuite(`# X\n\nTests: ${tests}\n`, {})?.command;
  assert.equal(header("`./scripts/check.sh` y la matriz de `check.yml`"), "./scripts/check.sh");
  assert.equal(header("./scripts/check.sh (bun + go test)"), "./scripts/check.sh");
  assert.equal(header("bun test"), "bun test");
  assert.equal(declaredSuite("# X\n\nEstado: activo · Rama: r · Tests: `go test ./...`\n", {})?.command, "go test ./...");
  assert.equal(declaredSuite("# X\n\n## Registro\n\nTests: rm -rf x\n", {}), null, "solo cuenta la cabecera");
  const pack = (script: string, lock?: string): string | undefined => declaredSuite(null, { "package.json": JSON.stringify({ scripts: { test: script } }), ...(lock ? { [lock]: "" } : {}) })?.command;
  assert.deepEqual([pack("vitest", "bun.lock"), pack("vitest", "pnpm-lock.yaml"), pack("vitest", "yarn.lock"), pack("vitest", "package-lock.json"), pack("vitest")],
    ["bun run test", "pnpm test", "yarn test", "npm test", "npm test"]);
  assert.equal(pack('echo "Error: no test specified" && exit 1'), undefined);
  assert.equal(declaredSuite(null, { "package.json": "{roto" }), null);

  // [FLOW] Verde: una sola ejecución, y el revisor sabe que no tiene que repetirla
  const green = await run(project({ value: "good", "t.sh": SUITE }, { extra: "1", ...doc("`bash t.sh`") }));
  assert.deepEqual([green.suite?.outcome, green.suite?.command, green.suite?.head?.exitCode, green.suite?.base], ["passed", "bash t.sh", 0, null]);
  assert.match(green.prompt, /The engine already ran the project's suite[\s\S]*passed at the head/);

  // [FLOW] Rota solo en el head: regresión demostrada, con la salida de las dos
  const regressed = await run(project({ value: "good", "t.sh": SUITE }, { value: "bad", ...doc("`bash t.sh`") }));
  assert.deepEqual([regressed.suite?.outcome, regressed.suite?.head?.exitCode, regressed.suite?.base?.exitCode], ["regressed", 1, 0]);
  assert.match(regressed.suite?.head?.output ?? "", /value bad/);
  assert.match(regressed.prompt, /fails at the head and passes at the base[\s\S]*value bad/);
  assert.equal(new ReviewStore(join(area, "previewer.db")).run(regressed.run.id)?.suite?.outcome, "regressed", "queda guardada");

  // [FLOW] Rota también en la base: no se culpa a la rama
  const broken = await run(project({ value: "bad", "t.sh": SUITE }, { extra: "1", ...doc("`bash t.sh`") }));
  assert.equal(broken.suite?.outcome, "broken");
  assert.match(broken.prompt, /also fails at the base/);

  // [FLOW] Lo que no se puede ejecutar no es un fallo, y la revisión sigue diciendo por qué
  const none = await run(project({ a: "1" }, { a: "2" }));
  assert.deepEqual([none.run.status, none.suite?.outcome, none.suite?.command], ["done", "not_run", ""]);
  assert.match(none.suite?.reason ?? "", /no declara/);
  const missing = await run(project({ a: "1" }, { a: "2", ...doc("`no-existe-esta-orden --x`") }));
  assert.deepEqual([missing.suite?.outcome, /no se pudo ejecutar/.test(missing.suite?.reason ?? "")], ["not_run", true]);
  const readOnly = await run(project({ value: "good", "t.sh": SUITE }, { extra: "1", ...doc("`bash t.sh`") }), { sandbox: { kind: "none", wrap: injected.wrap } });
  assert.deepEqual([readOnly.suite?.outcome, /aislamiento/.test(readOnly.suite?.reason ?? "")], ["not_run", true]);
  const outward = await run(project({ a: "1" }, { a: "2", ...doc("`git push origin main`") }));
  assert.equal(outward.suite?.outcome, "not_run", "la guardia de la copia también vale para la suite");
  const slow = await run(project({ a: "1" }, { a: "2", ...doc("`sleep 30`") }), { suiteTimeoutMs: 400 });
  assert.deepEqual([slow.suite?.outcome, /no terminó en/.test(slow.suite?.reason ?? "")], ["not_run", true]);
  // El head falla a tiempo y la base no acaba: hay fallo, pero no se sabe de quién.
  const half = await run(project({ "t.sh": "sleep 30\n" }, { "t.sh": "echo roto; exit 3\n", ...doc("`bash t.sh`") }), { suiteTimeoutMs: 1_500 });
  assert.deepEqual([half.suite?.outcome, half.suite?.head?.exitCode, half.suite?.base], ["failed", 3, null]);
  assert.match(half.prompt, /could not be compared with the base/);

  // [FLOW] Una base donde el comando no existe no estaba rota: no hay con qué comparar
  const absent = await run(project({ a: "1" }, { "t.sh": "echo roto; exit 3\n", ...doc("`bash ./t.sh`") }));
  assert.deepEqual([absent.suite?.outcome, absent.suite?.head?.exitCode, absent.suite?.base, /en la base, .*no se pudo ejecutar/.test(absent.suite?.reason ?? "")], ["failed", 3, null, true], JSON.stringify(absent.suite));
  const unscripted = await run(project({ "package.json": "{}" }, { "package.json": JSON.stringify({ scripts: { test: "exit 3" } }) }));
  assert.deepEqual([unscripted.suite?.outcome, /en la base, .*no declara/.test(unscripted.suite?.reason ?? "")], ["failed", true], JSON.stringify(unscripted.suite));

  // El script de ejemplo de `npm init` tampoco eran pruebas.
  const example = JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } });
  const started = await run(project({ "package.json": example }, { "package.json": JSON.stringify({ scripts: { test: "exit 3" } }) }));
  assert.deepEqual([started.suite?.outcome, /en la base, .*no declara/.test(started.suite?.reason ?? "")], ["failed", true], JSON.stringify(started.suite));

  // Igual si el script se nombra en `Tests:`: el gestor sale con 1, como un fallo de verdad.
  for (const command of ["npm test", "npm run comprueba"]) {
    const name = command.split(" ").at(-1)!;
    const named = await run(project({ "package.json": "{}" }, { "package.json": JSON.stringify({ scripts: { [name]: "exit 3" } }), ...doc(`\`${command}\``) }));
    assert.deepEqual([named.suite?.outcome, /en la base, .*no declara el script/.test(named.suite?.reason ?? "")], ["failed", true], JSON.stringify(named.suite));
  }
  // [FLOW] `bun run` también ejecuta archivos y programas de las dependencias, sin que nadie los declare
  const file = { "comprueba.ts": 'console.log("corre")' }, tool = { "node_modules/.bin/herramienta": "#!/bin/sh\necho corre\n" };
  for (const command of ["bun run ./comprueba.ts", "bun run comprueba.ts", "bun run comprueba", "bun run --silent ./comprueba.ts"])
    assert.equal((await run(project({ a: "1" }, { ...file, ...doc(`\`${command}\``) }))).suite?.outcome, "passed", command);
  const installed = project({ a: "1" }, { ...tool, ...doc("`bun run herramienta`") });
  execFileSync("git", ["-C", installed, "update-index", "--chmod=+x", "node_modules/.bin/herramienta"]);
  execFileSync("git", ["-C", installed, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "commit", "-qm", "x"]);
  assert.equal((await run(installed)).suite?.outcome, "passed");
  // Y si la base no tiene el archivo, no estaba rota.
  const newFile = await run(project({ a: "1" }, { "comprueba.ts": "process.exit(3)", ...doc("`bun run ./comprueba.ts`") }));
  assert.deepEqual([newFile.suite?.outcome, /en la base, .*no declara el script/.test(newFile.suite?.reason ?? "")], ["failed", true], JSON.stringify(newFile.suite));

  const quiet = await run(project({ a: "1" }, { "comprueba.ts": "process.exit(3)", ...doc("`bun run --silent ./comprueba.ts`") }));
  assert.deepEqual([quiet.suite?.outcome, /en la base, .*no declara el script/.test(quiet.suite?.reason ?? "")], ["failed", true], JSON.stringify(quiet.suite));
  assert.equal((await run(project({ a: "1" }, { "pruébame.ts": 'console.log("corre")', ...doc("`bun run ./pruébame.ts`") }))).suite?.outcome, "passed");

  // Con espacios hacen falta comillas; y lo que se pide «si está», o antes de un `;`, no es obligatorio.
  const spaced = await run(project({ a: "1" }, { "mis pruebas.ts": "process.exit(3)", ...doc('`bun run --silent "./mis pruebas.ts"`') }));
  assert.deepEqual([spaced.suite?.outcome, /en la base, .*no declara el script/.test(spaced.suite?.reason ?? "")], ["failed", true], JSON.stringify(spaced.suite));
  const packed = { "package.json": JSON.stringify({ scripts: { test: "echo corre" } }) };
  for (const command of ["npm run --if-present build && npm test", "npm run build --if-present && npm test", "npm run build; npm test"])
    assert.equal((await run(project({ a: "1" }, { ...packed, ...doc(`\`${command}\``) }))).suite?.outcome, "passed", command);

  // [FLOW] Lo que la rama escribe en su comando no mueve la terminal de quien mira los avisos
  const write = process.stderr.write;
  let warned = "";
  process.stderr.write = ((part: string) => { warned += part; return true; }) as typeof write;
  try { await run(project({ a: "1" }, { a: "2", ...doc("`no-existe-\x1b[31mrojo\x1b[2J`") }), { log: undefined }); } finally { process.stderr.write = write; }
  assert.match(warned, /SUITE :: outcome: not_run .*no-existe-rojo/);
  assert.doesNotMatch(warned, /[\x00-\x08\x0b-\x1f\x7f-\x9f]/);

  // `bun test` no es un script: es el ejecutor de bun, y no necesita que nadie lo declare.
  assert.equal((await run(project({ "a.test.ts": 'import { test } from "bun:test"; test("x", () => {});' }, { b: "1", ...doc("`bun test`") }))).suite?.outcome, "passed");

  // [FLOW] Las dependencias se instalan en la copia; si no se puede, se dice en vez de culpar al código
  const uninstallable = await run(project({ a: "1" }, { a: "2", "package.json": JSON.stringify({ scripts: { test: "true" }, dependencies: { x: "file:./no-esta" } }), "bun.lock": "roto" }));
  assert.deepEqual([uninstallable.suite?.outcome, /dependencias/.test(uninstallable.suite?.reason ?? "")], ["not_run", true], JSON.stringify(uninstallable.suite));

  // [FLOW] El entorno de la sesión no llega a la suite: ni su panel, ni su almacén, ni sus claves
  const foreign = { HERDR_ENV: "1", N_EIN_MOSHI: "1", N_EIN_PREVIEWER_DB: "/x", OPENAI_API_KEY: "sk", GH_TOKEN: "gh", DATABASE_URL: "postgres://x", ALGO_PRIVADO: "p" };
  Object.assign(process.env, foreign);
  const env = await run(project({ a: "1" }, { a: "2", ...doc("`env | cut -d= -f1; exit 1`") }));
  for (const name of Object.keys(foreign)) delete process.env[name];
  const received = (env.suite?.head?.output ?? "").split("\n");
  assert.deepEqual(Object.keys(foreign).filter((name) => received.includes(name)), [], "ni credenciales de quien revisa, tengan el nombre que tengan");
  assert.deepEqual(["PATH", "HOME", "CI"].filter((name) => !received.includes(name)), [], "lo que hace falta para ejecutar sí llega");

  // [FLOW] Si el modelo falla, el resultado de la suite no se pierde; parar la revisión para también la suite
  const failed = await run(project({ value: "good", "t.sh": SUITE }, { value: "bad", ...doc("`bash t.sh`") }), { runner: async () => { throw new Error("caído"); } });
  assert.deepEqual([failed.run.status, failed.suite?.outcome], ["failed", "regressed"]);
  // Se pide antes de cortar: quien reparte trabajo en otros grupos, como scripts/suite.ts, puede llevarse lo suyo.
  const ready = join(area, "listo"), late = join(area, "tarde"), stop = new AbortController();
  const shared = runGrouped("/bin/bash", ["-c", `printf '%s' 'touch "${ready}"; sleep 1.5; touch "${late}"' | '${process.execPath}' '${join(packageRoot, "scripts/suite.ts")}'`], area, 20_000, stop.signal);
  for (let tries = 0; tries < 200 && !existsSync(ready); tries++) await Bun.sleep(20);
  stop.abort();
  assert.equal((await shared).timedOut, true);
  // Y quien no hace caso se corta igual.
  const deaf = new AbortController(), from = Date.now();
  setTimeout(() => deaf.abort(), 200);
  await runGrouped("/bin/bash", ["-c", "trap '' TERM; while :; do sleep 0.1; done"], area, 60_000, deaf.signal);
  assert.ok(Date.now() - from < 10_000, "ignorar la petición no alarga la parada");
  // Cuando la parada vuelve no queda nadie, tampoco quien trabaja callado y sin hacer caso: la orden puede salir ya.
  const beat = join(area, "latido"), stubborn = `(trap '' TERM; while :; do echo x >> "${beat}"; sleep 0.05; done) >/dev/null 2>&1 & wait`;
  const beats = (): number => (existsSync(beat) ? statSync(beat).size : 0);
  const beating = async (): Promise<void> => { rmSync(beat, { force: true }); for (let tries = 0; tries < 200 && beats() < 4; tries++) await Bun.sleep(20); assert.ok(beats() >= 4, "la prueba necesita a alguien vivo"); };
  const silent = async (): Promise<void> => { const heard = beats(); await Bun.sleep(400); assert.equal(beats(), heard, "sigue vivo después de parar"); };
  for (const start of [
    (signal: AbortSignal) => runGrouped("/bin/bash", ["-c", stubborn], area, 60_000, signal),
    (signal: AbortSignal) => sandboxedOperations(injected).exec(stubborn, area, { onData: () => {}, signal }),
  ]) {
    const halt = new AbortController(), ending = start(halt.signal);
    await beating();
    halt.abort();
    await ending;
    await silent();
  }
  // Pi puede salir con una orden del revisor en marcha, o con lo que otra ya terminada dejó en segundo plano: se va con él.
  for (const line of [stubborn, stubborn.replace(/wait$/, "sleep 0.1")]) {
    const leaving = spawn(process.execPath, ["-e", `const { sandboxedOperations } = await import(${JSON.stringify(join(packageRoot, "previewer/src/sandbox.ts"))});
      process.once("SIGTERM", () => process.exit(0));
      await sandboxedOperations({ kind: "injected", wrap: (command) => ({ file: "/bin/bash", args: ["-c", command] }) }).exec(${JSON.stringify(line)}, ${JSON.stringify(area)}, { onData() {} });
      await Bun.sleep(30_000);`], { cwd: packageRoot, stdio: "ignore" });
    const left = new Promise((done) => leaving.once("close", done));
    await beating();
    await Bun.sleep(300);
    leaving.kill("SIGTERM");
    await left;
    await silent();
  }
  await Bun.sleep(2_000);
  assert.ok(!existsSync(late), "ninguna prueba sigue viva");
  const controller = new AbortController(), began = Date.now();
  setTimeout(() => controller.abort(), 500);
  let asked = false;
  const stopped = await run(project({ a: "1" }, { a: "2", ...doc("`sleep 30`") }), { signal: controller.signal, runner: async () => { asked = true; return { text, usage, error: null }; } });
  assert.deepEqual([stopped.run.status, asked, Date.now() - began < 15_000], ["cancelled", false, true], "parada durante la suite, no se llega al modelo");
  console.log("previewer suite: verde, regresión, heredada, sin ejecutar y parada OK");
} finally {
  store.close();
  rmSync(area, { recursive: true, force: true });
}
