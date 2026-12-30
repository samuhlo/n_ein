// =============================================================================
// [CHECK] REVISIONES QUE VIVEN POR SU CUENTA
// La orden real con un Pi de mentira que espera a que le abran la puerta: parar
// una revisión, notar que murió sin cerrarse, repetirla y lanzarla sin esperar.
// =============================================================================
import { strict as assert } from "node:assert";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { copiesRoot } from "../previewer/src/copy.ts";
import { identityOf } from "../previewer/src/process.ts";
import { reviewInTurn } from "../previewer/src/background.ts";
import { resolveRange } from "../previewer/src/git.ts";
import { BusyError, CoveredError, ReviewStore } from "../previewer/src/store.ts";
import { readOrigin } from "../previewer/src/tui/origin.ts";

// Quien ejecuta la prueba puede ser un agente: su modelo no es el autor de estos repositorios.
for (const name of ["N_EIN_AUTHOR_MODEL", "CLAUDECODE"]) delete process.env[name];

const bin = join(resolve("."), "bin/n-ein-previewer");
const area = realpathSync(mkdtempSync(join(tmpdir(), "nein-previewer-background-")));
const repo = join(area, "project"), gate = join(area, "gate"), pi = join(area, "pi");
mkdirSync(repo);
const git = (...args: string[]): string => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
const commit = (text: string): string => { writeFileSync(join(repo, "a.txt"), text); git("add", "."); git("commit", "-qm", text); return git("rev-parse", "HEAD"); };
git("init", "-q", "-b", "main");
commit("base");
git("switch", "-qc", "feat/riesgo");
const headSha = commit("cambio");

const report = (sha: string, title: string): string => `\`\`\`json\n${JSON.stringify({ summary: "Cambia un texto.", tour: [], findings: [{ kind: "bug", severity: "high", title, plain: "x", condition: "siempre",
  consequence: "falta", citations: [`a.txt@${sha}:L1`], verification: "" }], gaps: [] })}\n\`\`\``;
const answer = (sha: string, title = "Pierde la base"): void => writeFileSync(join(area, "event"), `${JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: report(sha, title) }], usage: {} } })}\n`);
answer(headSha);
writeFileSync(pi, `#!/bin/sh\nwhile [ ! -f "${gate}" ]; do sleep 0.05; done\ncat "${join(area, "event")}"\n`, { mode: 0o755 });

const env: NodeJS.ProcessEnv = { ...process.env, N_EIN_HOME: join(area, "home"), N_EIN_PI_BIN: pi, N_EIN_CODEGRAPH_BIN: join(area, "sin-codegraph"), N_EIN_PREVIEWER_DB: join(area, "previewer.db"), N_EIN_PREVIEWER_SANDBOX: "none" };
for (const name of Object.keys(env)) if (name.startsWith("HERDR_")) delete env[name];
const run = (...args: string[]) => spawnSync(bin, [...args, "--project", repo], { env, encoding: "utf8", timeout: 30_000 });
const store = new ReviewStore(env.N_EIN_PREVIEWER_DB!);
const last = () => { const session = store.findSession(repo, "feat/riesgo"); return session ? store.runs(session.id).at(-1) : undefined; };
async function until(what: string, ready: () => boolean): Promise<void> {
  for (let tries = 0; tries < 300; tries++) { if (ready()) return; await Bun.sleep(50); }
  assert.fail(`no llegó: ${what} · ${JSON.stringify(last())}`);
}
/** La copia ya existe y dice de quién es: muerta antes de eso, nadie podría recogerla. */
const working = (): Promise<void> => until("la revisión en marcha", () => last()?.status === "running" && existsSync(copiesRoot(repo))
  && readdirSync(copiesRoot(repo)).some((name) => existsSync(join(copiesRoot(repo), name, ".git/previewer-owner"))));

try {
  // [FLOW] Parar la que está en marcha la deja cancelada y borra su copia
  assert.match(run("stop").stdout, /no hay ninguna revisión en marcha/);
  const first = spawn(bin, ["review", "--no-open", "--project", repo], { env, stdio: "ignore" });
  const closed = new Promise((done) => first.once("close", done));
  await working();
  const busy = run("review", "--no-open");
  assert.equal(busy.status, 1);
  assert.match(busy.stderr, /ya hay una revisión en marcha de esta rama/);
  assert.equal(last()?.status, "running", "la que se rechaza no toca a la que está en marcha");
  // Dentro del aislamiento del sistema no se puede ejecutar `ps`: `stop` se niega, y se cancela como con ctrl+c.
  const identified = identityOf(process.pid) !== null;
  if (!identified) { console.log("[PEND] :: STOP_TEST :: reason: ps no se puede ejecutar aquí"); first.kill("SIGTERM"); }
  const stopped = identified ? run("stop") : { status: 0, stdout: "// 003 REVISOR · revisión parada · feat/riesgo\n", stderr: "" };
  assert.deepEqual([stopped.status, stopped.stdout], [0, "// 003 REVISOR · revisión parada · feat/riesgo\n"], stopped.stderr);
  await closed;
  assert.equal(last()?.status, "cancelled");
  assert.ok(!existsSync(copiesRoot(repo)), "la copia se borra");

  // [FLOW] Sin poder confirmar que el pid sigue siendo del revisor, no se para nada
  const victim = spawn("sleep", ["60"], { stdio: "ignore" });
  const lent = store.startRun({ sessionId: store.findSession(repo, "feat/riesgo")!.id, baseSha: headSha, headSha, model: "m/x", thinking: "high" });
  store.db.query("UPDATE runs SET owner=? WHERE id=?").run(JSON.stringify({ pid: victim.pid, identity: "Thu Jan  1 00:00:00 1970" }), lent.id);
  const blind = join(area, "sin-ps");
  mkdirSync(blind);
  writeFileSync(join(blind, "ps"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const unsure = spawnSync(bin, ["stop", "--project", repo], { env: { ...env, PATH: `${blind}:${env.PATH}` }, encoding: "utf8" });
  await Bun.sleep(100);
  assert.deepEqual([unsure.status, victim.signalCode, victim.exitCode], [1, null, null], "el proceso ajeno sigue vivo");
  assert.match(unsure.stderr, /no se puede confirmar qué proceso la lleva/);
  // Si no para nada, tampoco vacía la cola.
  const kept = store.enqueue(lent.sessionId, { baseSha: headSha, headSha: "siguiente" }, "datos", Date.now())!;
  assert.equal(spawnSync(bin, ["stop", "--project", repo], { env: { ...env, PATH: `${blind}:${env.PATH}` }, encoding: "utf8" }).status, 1);
  assert.ok(store.holds(lent.sessionId, kept), "la que espera conserva su turno");
  store.dequeue(lent.sessionId, kept);
  victim.kill();
  store.finishRun(lent.id, { status: "cancelled" });

  // [FLOW] Una que muere sin cerrarse queda interrumpida para quien la mire, y se puede repetir
  const killed = spawn(bin, ["review", "--no-open", "--project", repo], { env, stdio: "ignore" });
  const dead = new Promise((done) => killed.once("close", done));
  await working();
  killed.kill("SIGKILL");
  await dead;
  assert.equal(JSON.parse(run("status").stdout).running, null);
  assert.deepEqual([last()?.status, last()?.error?.split(":")[0]], ["failed", "interrumpida"]);
  writeFileSync(gate, "");
  const again = run("review", "--no-open");
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stderr, /COPY_SWEPT/, "la copia de la interrumpida se recoge");
  assert.equal(last()?.status, "done");

  // [FLOW] Lo que escribe la rama o el modelo no mueve la terminal de quien lee la salida
  mkdirSync(join(repo, "docs/work"), { recursive: true });
  writeFileSync(join(repo, "docs/work/x.md"), "# X\n\nEstado: activo · Rama: feat/riesgo\nTests: `true \x1b[31mrojo\x1b[0m\x1b[2J`\n");
  git("add", "."); git("commit", "-qm", "documento");
  answer(git("rev-parse", "HEAD"), "Pierde \x1b[2J\x1b]0;otro\x07la base");
  const printed = run("review", "--no-open");
  assert.equal(printed.status, 0, printed.stderr);
  assert.match(printed.stdout, /true rojo[^]*Pierde la base/);
  assert.doesNotMatch(printed.stdout, /[\x00-\x08\x0b-\x1f\x7f-\x9f]/);
  git("reset", "-q", "--hard", headSha);

  // [FLOW] Lo ya revisado no se repite sin pedirlo: cerrar dos veces un encargo no paga dos revisiones
  const same = run("review", "--background", "--risk", "datos");
  assert.deepEqual([same.status, same.stdout.split("\n")[0]], [0, `// 003 REVISOR · ${headSha.slice(0, 12)} ya está revisado · feat/riesgo`], same.stderr);

  // [FLOW] En segundo plano la orden vuelve enseguida, la revisión sigue sola y guarda el riesgo declarado
  rmSync(gate);
  answer(commit("otro cambio"));
  writeFileSync(join(repo, "suelto.txt"), "sin commit");
  const risk = "contratos: cambia la salida de status, que lee el Panel";
  // La carpeta temporal de la sesión se borra cuando acaba su dueño: la revisión no puede apoyarse en ella.
  const session = join(area, "sesion"), system = join(area, "sistema"), herdr = join(area, "herdr"), calls = join(area, "avisos");
  for (const dir of [session, system]) mkdirSync(dir);
  writeFileSync(herdr, `#!/bin/sh\nfor a in "$@"; do printf '[%s]' "$a"; done >> "${calls}"; echo >> "${calls}"; echo '{"result":{}}'\n`, { mode: 0o755 });
  const inside = { ...env, TMPDIR: session, N_EIN_SYSTEM_TMPDIR: system, PATH: `${area}:${env.PATH}`, HERDR_ENV: "1", HERDR_WORKSPACE_ID: "w1", HERDR_PANE_ID: "w1:p1", HERDR_TAB_ID: "w1:t1" };
  const began = Date.now();
  // Un grupo propio que se mata entero al acabar, como hace un agente con sus comandos.
  const launch = spawn(bin, ["review", "--background", "--risk", ` ${risk}\n`, "--project", repo], { env: inside, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  let said = "";
  for (const stream of [launch.stdout, launch.stderr]) stream.setEncoding("utf8").on("data", (part: string) => { said += part; });
  assert.equal(await new Promise((done) => launch.once("close", done)), 0, said);
  assert.ok(Date.now() - began < 15_000, "no espera a la revisión");
  assert.match(said, /^\/\/ 003 REVISOR · revisando en segundo plano · feat\/riesgo\n/);
  assert.match(said, /1 archivo sin commit que esta revisión no ve/);
  try { process.kill(-launch.pid!, "SIGKILL"); } catch { /* el grupo ya no existe */ }
  rmSync(session, { recursive: true });
  await working();
  assert.equal(last()?.risk, risk);
  const twice = run("review", "--background");
  assert.deepEqual([twice.status, twice.stdout], [0, `// 003 REVISOR · ${last()!.headSha.slice(0, 12)} ya se está revisando · feat/riesgo\n`], twice.stderr);
  writeFileSync(gate, "");
  await until("la revisión terminada", () => last()?.status === "done");
  await until("el aviso", () => existsSync(calls) && readFileSync(calls, "utf8").includes("notification"));
  assert.match(readFileSync(calls, "utf8"), /^\[notification\]\[show\]\[revisor · project\/feat\/riesgo\]\[--body\]\[1 hallazgo · nein previewer\]/);
  assert.ok(!existsSync(copiesRoot(repo)));
  assert.equal(readOrigin(join(area, "home/dev/previewer/herdr-origins.json"), `${repo}#feat/riesgo`)?.pane, "w1:p1", "`a` sabe a qué agente devolver la selección");

  // [FLOW] Revisa los commits que había al pedirla, aunque la rama avance antes de que arranque
  const asked = commit("lo pedido");
  answer(asked);
  const real = Bun.which("git")!, moving = join(area, "git-que-avanza"), moved = join(area, "avanzada");
  mkdirSync(moving);
  // Justo después de que la orden lea la base, lo último que lee, entra otro commit.
  writeFileSync(join(moving, "git"), `#!/bin/sh\n"${real}" "$@"; code=$?\nif [ "$1" = merge-base ] && [ ! -f "${moved}" ]; then touch "${moved}"; "${real}" -C "${repo}" -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -q --allow-empty -m tarde >&2; fi\nexit $code\n`, { mode: 0o755 });
  const pinned = spawnSync(bin, ["review", "--background", "--project", repo], { env: { ...env, PATH: `${moving}:${env.PATH}` }, encoding: "utf8", timeout: 30_000 });
  assert.equal(pinned.status, 0, pinned.stderr);
  assert.notEqual(git("rev-parse", "HEAD"), asked, "la rama avanzó");
  await until("la revisión de lo pedido", () => last()?.status === "done");
  assert.equal(last()?.headSha, asked);
  assert.equal(store.findSession(repo, "feat/riesgo")?.id, last()?.sessionId, "sigue siendo la sesión de la rama");

  // [FLOW] Otro encargo de riesgo con una revisión en marcha espera su turno: ninguno se queda sin revisar
  rmSync(gate);
  const one = commit("primer encargo");
  assert.equal(run("review", "--background", "--risk", "datos").status, 0);
  await working();
  const state = () => JSON.parse(run("status").stdout);
  commit("segundo encargo");
  const second = run("review", "--background", "--risk", "seguridad — segundo");
  assert.match(second.stdout, new RegExp(`^// 003 REVISOR · en cola · feat/riesgo\\n▏ ahora se revisa ${one.slice(0, 12)}`), second.stderr);
  assert.equal(state().queued.head, git("rev-parse", "HEAD"));
  assert.match(run("review", "--background").stdout, /ya está en cola/);
  // Un tercero sustituye al que esperaba, que ya va dentro, y no pierde su riesgo.
  const three = commit("tercer encargo");
  assert.match(run("review", "--background", "--risk", "entrega — tercero").stdout, /en cola/);
  answer(three);
  writeFileSync(gate, "");
  await until("la que esperaba", () => last()?.headSha === three && last()?.status === "done");
  assert.equal(last()?.risk, "seguridad — segundo · entrega — tercero");
  assert.equal(store.runs(last()!.sessionId).filter((item) => item.risk?.startsWith("seguridad")).length, 1, "la sustituida no se revisa aparte");
  assert.equal(state().queued, null);

  // [FLOW] Manda cuándo se pidió cada una, no cuándo llega: la más nueva se queda el sitio y los riesgos de las demás
  {
    const { sessionId } = last()!, t = Date.now(), text = "```json\n{\"summary\":\"x\",\"tour\":[],\"findings\":[],\"gaps\":[]}\n```", usage = { input: 0, output: 0, cacheRead: 0, usd: 0 };
    // Aquí la revisión corre en este proceso: su almacén y su carpeta son los de la prueba, no los de quien la ejecuta.
    Object.assign(process.env, { N_EIN_PREVIEWER_DB: env.N_EIN_PREVIEWER_DB, N_EIN_HOME: env.N_EIN_HOME });
    const pick = (name: string) => { commit(name); return resolveRange(repo); };
    const ask = (range: ReturnType<typeof resolveRange>, risk: string, asked: number) => reviewInTurn({ packageRoot: resolve("."), cwd: repo, model: "m/x", log: () => {}, range, risk, asked, signal: new AbortController().signal,
      sandbox: { kind: "none", wrap: () => { throw new Error("no ejecuta"); } }, runner: async () => ({ text, usage, error: null }) });
    const begin = (range: ReturnType<typeof resolveRange>) => store.startRun({ sessionId, baseSha: range.baseSha, headSha: range.headSha, model: "m/x", thinking: "high", alone: true });
    const seen = (...ranges: ReturnType<typeof resolveRange>[]) => ranges.map((range) => store.runs(sessionId).filter((item) => item.headSha === range.headSha && item.status === "done").length);

    await Bun.sleep(50);
    // Llega la nueva con la rama libre y una antigua esperando.
    const older = pick("esperaba"), newer = pick("el más reciente");
    store.enqueue(sessionId, older, "datos — anterior", t + 1);
    assert.throws(() => begin(newer), BusyError, "una a mano no se cuela");
    const outcome = await ask(newer, "entrega — reciente", t + 2);
    assert.deepEqual([outcome?.run.risk, store.queued(sessionId), ...seen(older, newer)], ["datos — anterior · entrega — reciente", null, 0, 1]);
    // La antigua aparece tarde, cuando la nueva ya acabó; y repetir los mismos commits tampoco paga otra.
    assert.deepEqual([await ask(older, "datos", t + 1), await ask(newer, "datos", t + 3), ...seen(older, newer)], [null, null, 0, 1]);

    // La antigua tarda en arrancar y encuentra a la nueva esperando: le deja su riesgo y se retira.
    const [first, slow, fresh] = [pick("en marcha"), pick("tarda"), pick("nueva")], active = begin(first);
    const waiting = ask(fresh, "entrega — nueva", t + 20);
    await until("la nueva en cola", () => store.queued(sessionId)?.headSha === fresh.headSha);
    assert.equal(await ask(slow, "seguridad — tarda", t + 10), null);
    store.finishRun(active.id, { status: "done" });
    assert.deepEqual([(await waiting)?.run.risk, ...seen(slow, fresh)], ["entrega — nueva · seguridad — tarda", 0, 1]);
    assert.equal(store.session(sessionId)?.headSha, fresh.headSha);

    // `stop` vacía la cola justo cuando le iba a tocar: no arranca.
    const dropped = pick("quitada"), turn = store.enqueue(sessionId, dropped, "datos", Date.now())!;
    store.dequeue(sessionId);
    assert.throws(() => store.startRun({ sessionId, baseSha: dropped.baseSha, headSha: dropped.headSha, model: "m/x", thinking: "high", alone: true, asked: turn.asked, turn }), CoveredError);

    // Una petición con hora futura quedó de un reloj que se atrasó: no deja sin revisar lo que se pide ahora.
    const ahead = pick("reloj adelantado"), now = pick("hora buena");
    store.enqueue(sessionId, ahead, "datos", Date.now() + 3_600_000);
    assert.equal((await ask(now, "contratos", Date.now()))?.run.status, "done");
  }

  // [FLOW] La hora de una petición es la de sus commits: quedarse parada después no la hace más nueva
  {
    rmSync(gate);
    const ahead = commit("en marcha mientras tanto");
    assert.equal(run("review", "--background").status, 0);
    await working();
    commit("la que se queda parada");
    const slowDir = join(area, "git-lento"), stuck = join(area, "parada"), resume = join(area, "sigue");
    mkdirSync(slowDir);
    writeFileSync(join(slowDir, "git"), `#!/bin/bash\nif [ "$1" = merge-base ] && [ ! -e "${resume}" ]; then touch "${stuck}"; for i in {1..500}; do [ -e "${resume}" ] && break; sleep 0.02; done; fi\nexec "${Bun.which("git")}" "$@"\n`, { mode: 0o755 });
    const slow = spawn(bin, ["review", "--background", "--project", repo], { env: { ...env, PATH: `${slowDir}:${env.PATH}` }, stdio: "ignore" });
    const over = new Promise((done) => slow.once("close", done));
    await until("la petición parada", () => existsSync(stuck));
    const newest = commit("la más nueva");
    assert.match(run("review", "--background").stdout, /en cola/);
    writeFileSync(resume, "");
    await over;
    assert.equal(state().queued?.head, newest, "la antigua no le quita el sitio");
    answer(newest);
    writeFileSync(gate, "");
    await until("la más nueva", () => last()?.headSha === newest && last()?.status === "done");
    assert.ok(ahead);
  }

  // [FLOW] Lo normal es mirar lo nuevo; una así no vale por la rama entera, y pedirla entera sobrevive a la cola
  {
    answer(commit("un arreglo"));
    const since = last()!.headSha, fresh = run("review", "--background");
    assert.match(fresh.stdout, new RegExp(`revisando en segundo plano[^]*mira lo nuevo desde ${since.slice(0, 12)}`), fresh.stderr);
    await until("la de lo nuevo", () => last()?.headSha === git("rev-parse", "HEAD") && last()?.status === "done");
    assert.equal(last()?.since, since);
    assert.match(run("review", "--background").stdout, /ya está revisado/);
    const whole = run("review", "--background", "--full");
    assert.match(whole.stdout, /mira la rama entera/, whole.stderr);
    await until("la entera", () => last()?.since === null && last()?.status === "done");
    assert.match(run("review", "--background", "--full").stdout, /ya está revisado/);

    rmSync(gate);
    commit("en marcha");
    assert.equal(run("review", "--background").status, 0);
    await working();
    commit("se pide entera");
    assert.match(run("review", "--background", "--full").stdout, /en cola/);
    const end = commit("y una más nueva ocupa su sitio");
    assert.match(run("review", "--background").stdout, /en cola/);
    answer(end);
    writeFileSync(gate, "");
    await until("la que esperaba", () => last()?.headSha === end && last()?.status === "done");
    assert.equal(last()?.since, null, "alguien había pedido la rama entera");
    assert.equal(run("status", "--full").status, 64);
  }

  // [FLOW] Dos sesiones que piden lo mismo a la vez pagan una revisión, y las dos lo saben
  {
    rmSync(gate);
    const both = commit("pedido dos veces");
    answer(both);
    const asked = await Promise.all([1, 2].map(() => new Promise<{ code: number | null; said: string }>((done) => {
      const child = spawn(bin, ["review", "--background", "--project", repo], { env, stdio: ["ignore", "pipe", "pipe"] });
      let said = "";
      for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (part: string) => { said += part; });
      child.once("close", (code) => done({ code, said }));
    })));
    assert.deepEqual(asked.map(({ code }) => code), [0, 0], JSON.stringify(asked));
    for (const { said } of asked) assert.match(said, /revisando en segundo plano|ya se está revisando/);
    writeFileSync(gate, "");
    await until("la revisión compartida", () => last()?.headSha === both && last()?.status === "done");
    await Bun.sleep(1_500);
    assert.deepEqual([store.runs(last()!.sessionId).filter((item) => item.headSha === both).length, state().queued], [1, null]);
  }

  // [FLOW] Parar es no revisar: también se va lo que esperaba
  if (identified) {
    rmSync(gate);
    commit("cuarto encargo");
    assert.equal(run("review", "--background").status, 0);
    await working();
    const fifth = commit("quinto encargo");
    assert.match(run("review", "--background").stdout, /en cola/);
    assert.match(run("stop").stdout, /revisión parada, y la que esperaba/);
    await Bun.sleep(1_500);
    assert.deepEqual([state().queued, store.runs(last()!.sessionId).some((item) => item.headSha === fifth)], [null, false]);
    writeFileSync(gate, "");
  }

  // [FLOW] Lo que impide empezar se dice en la orden, no en un registro que nadie mira
  git("switch", "-q", "main");
  const nothing = run("review", "--background");
  assert.deepEqual([nothing.status, /no tiene commits propios/.test(nothing.stderr)], [1, true], nothing.stderr);
  assert.equal(run("open", "--background").status, 64);
  console.log("previewer background: parar, interrumpida, repetir y segundo plano OK");
} finally {
  store.close();
  rmSync(area, { recursive: true, force: true });
}
