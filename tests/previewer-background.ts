// =============================================================================
// [CHECK] REVISIONES QUE VIVEN POR SU CUENTA
// La orden real con un Pi de mentira que espera a que le abran la puerta: parar
// una revisión, notar que murió sin cerrarse y repetirla.
// =============================================================================
import { strict as assert } from "node:assert";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { copiesRoot } from "../previewer/src/copy.ts";
import { ReviewStore } from "../previewer/src/store.ts";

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

const report = `\`\`\`json\n${JSON.stringify({ summary: "Cambia un texto.", tour: [], findings: [{ kind: "bug", severity: "high", title: "Pierde la base", plain: "x", condition: "siempre",
  consequence: "falta", citations: [`a.txt@${headSha}:L1`], verification: "" }], gaps: [] })}\n\`\`\``;
const event = JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: report }], usage: {} } });
writeFileSync(join(area, "event"), `${event}\n`);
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
/** La copia ya existe: el revisor de mentira está esperando. */
const working = (): Promise<void> => until("la revisión en marcha", () => last()?.status === "running" && existsSync(copiesRoot(repo)) && readdirSync(copiesRoot(repo)).length > 0);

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
  const stopped = run("stop");
  assert.deepEqual([stopped.status, stopped.stdout], [0, "// 003 REVISOR · revisión parada · feat/riesgo\n"], stopped.stderr);
  await closed;
  assert.equal(last()?.status, "cancelled");
  assert.ok(!existsSync(copiesRoot(repo)), "la copia se borra");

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
  console.log("previewer background: parar, interrumpida y repetir OK");
} finally {
  store.close();
  rmSync(area, { recursive: true, force: true });
}
