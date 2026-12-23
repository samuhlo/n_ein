// =============================================================================
// [CHECK] TRABAJADORES Y BLOQUEO DEL ÁRBOL
// `n-ein --worker-host` con procesos reales: el árbol queda ocupado mientras
// alguien escribe, aunque muera el supervisor, y nada sobrevive al cierre de
// la entrada. El equipo entero lo prueban agents-*.ts.
// =============================================================================
import { strict as assert } from "node:assert";
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const bin = resolve("bin/n-ein"), area = realpathSync(mkdtempSync(join(tmpdir(), "nein-worker-")));
const env = { ...process.env, TMPDIR: join(area, "de-la-sesion"), N_EIN_SYSTEM_TMPDIR: join(area, "del-sistema") };
for (const dir of [env.TMPDIR, env.N_EIN_SYSTEM_TMPDIR]) mkdirSync(dir);
delete (env as Record<string, string | undefined>).N_EIN_LEASE_FD;
const folder = (name: string): string => { const path = join(area, name); mkdirSync(path); return path; };
const probe = (...args: string[]) => spawnSync(bin, ["--worker-probe", ...args], { env, encoding: "utf8" });
const host = (project: string, script: string, args: string[] = [], more: object = {}): ChildProcess =>
  spawn(bin, ["--worker-host", "--project", project, ...args, "--", "/bin/sh", "-c", script], { env, stdio: ["pipe", "pipe", "pipe"], ...more });
const until = async (what: string, done: () => boolean): Promise<void> => { for (let tries = 0; !done(); tries++) { assert.ok(tries < 500, what); await Bun.sleep(10); } };
const size = (path: string): number => (existsSync(path) ? readFileSync(path).length : 0);
const ended = (child: ChildProcess): Promise<number | null> => new Promise((done) => child.once("close", (code) => done(code)));

// [FLOW] Mientras escribe, el árbol es suyo; al cerrarse la entrada se para aunque ignore TERM
const project = folder("proyecto"), ticks = join(area, "ticks"), writes = `trap '' TERM; while :; do echo x >> '${ticks}'; sleep 0.03; done`;
const writer = host(project, writes);
await until("el escritor arranca", () => size(ticks) > 0);
const busy = probe("--project", project);
assert.equal(busy.status, 1);
assert.match(busy.stderr, /LAUNCH_FAIL.*RUNTIME_BUSY: el árbol sigue ocupado/);
assert.equal(readdirSync(join(env.N_EIN_SYSTEM_TMPDIR, "n-ein-runtime-locks")).length, 1, "el bloqueo vive donde lo ven todas las sesiones");
const closed = ended(writer);
writer.stdin!.end();
assert.equal(await closed, 1);
const left = size(ticks);
await Bun.sleep(120);
assert.equal(size(ticks), left, "nada sigue escribiendo");
assert.equal(probe("--project", project).status, 0, "y el árbol queda libre");

// [FLOW] Matar al supervisor no libera el árbol donde queda un escritor
const orphan = host(project, `echo $$ > '${join(area, "pid")}'; ${writes}`);
const before = size(ticks);
await until("el escritor arranca", () => size(ticks) > before && size(join(area, "pid")) > 0);
const died = ended(orphan);
orphan.kill("SIGKILL");
await Promise.race([died, Bun.sleep(300)]);
assert.match(probe("--project", project).stderr, /RUNTIME_BUSY/);
process.kill(-Number(readFileSync(join(area, "pid"), "utf8")), "SIGKILL");
await until("el árbol queda libre", () => probe("--project", project).status === 0);

// [FLOW] Un lector tiene identidad propia: no espera al escritor del proyecto y trabaja en su carpeta
const own = folder("lector"), second = host(project, `echo >> '${join(area, "segundo")}'; sleep 5`);
await until("el escritor arranca", () => size(join(area, "segundo")) > 0);
const reader = host(own, "pwd -P", ["--worker-cwd", project]);
let said = "";
reader.stdout!.setEncoding("utf8").on("data", (part: string) => { said += part; });
assert.equal(await ended(reader), 0);
assert.equal(said, `${project}\n`);
assert.equal(probe("--project", own, "--worker-cwd", project).status, 0);
assert.match(probe("--project", project).stderr, /RUNTIME_BUSY/, "el lector no toca el bloqueo del escritor");

// [FLOW] Un repositorio se bloquea en su carpeta de Git, y abrir un agente no depende de ese bloqueo
const repo = folder("repo");
execFileSync("git", ["-C", repo, "init", "-q"]);
assert.equal(probe("--project", repo).status, 0);
assert.ok(existsSync(join(repo, ".git/n_ein-runtime.lock")));

// [FLOW] Una señal lo para, y su fallo es el de la orden
const stopped = ended(second);
second.kill("SIGTERM");
assert.equal(await stopped, 1);
const failing = host(project, "exit 7");
let why = "";
failing.stderr!.setEncoding("utf8").on("data", (part: string) => { why += part; });
assert.equal(await ended(failing), 1);
assert.match(why, /exit status 7/);
assert.match(spawnSync(bin, ["--worker-host", "--project", project], { env, encoding: "utf8" }).stderr, /WORKER_COMMAND/);
assert.match(spawnSync(bin, ["--worker-host", "--project", project, "--", "true"], { env: { ...env, N_EIN_LEASE_FD: "9" }, encoding: "utf8" }).stderr, /WORKER_LEASE/);
assert.match(spawnSync(bin, ["--worker-cwd", project], { env, encoding: "utf8" }).stderr, /requiere --worker-host/);
console.log("launcher: árbol bloqueado, supervisor muerto, lector propio y paradas");
process.exit(0);
