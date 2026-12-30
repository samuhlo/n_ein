// =============================================================================
// [CHECK] EL REVISOR EN LA LÍNEA DE ESTADO DE PI
// La extensión con un `status` de mentira que va cambiando: aparece al lanzarla,
// sigue mientras corre, dice cuántos hallazgos quedan y se calla cuando no hay
// nada que decidir. También cuando la revisión es de otro worktree.
// =============================================================================
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import reviewerStatus, { reviewerText, type ReviewerState } from "../pi-package/extensions/reviewer-status.ts";

const area = realpathSync(mkdtempSync(join(tmpdir(), "nein-reviewer-status-")));
const repo = join(area, "repo"), other = join(area, "otro"), answer = join(area, "answer"), calls = join(area, "calls"), bin = join(area, "previewer");
const NOW = Date.parse("2026-12-30T12:00:00Z");
const idle: ReviewerState = { branch: "feat/otra", running: null, queued: null, last: null, unrated: 0 };
const running: ReviewerState = { ...idle, running: { started: "2026-12-30T11:53:30Z" } };
const done = (unrated: number): ReviewerState => ({ ...idle, last: { status: "done" }, unrated });

try {
  // [DATA] Qué se dice en cada momento
  assert.equal(reviewerText(idle, NOW, false), undefined);
  assert.equal(reviewerText(running, NOW, false), "revisor · 6 min");
  assert.equal(reviewerText({ ...idle, running: { started: "2026-12-30T11:59:40Z" } }, NOW, false), "revisor · empezando");
  assert.equal(reviewerText({ ...running, queued: { head: "b" } }, NOW, false), "revisor · 6 min · otra en cola");
  assert.equal(reviewerText({ ...idle, queued: { head: "b" } }, NOW, false), "revisor · en cola");
  assert.equal(reviewerText(done(1), NOW, false), "revisor · 1 por valorar");
  assert.equal(reviewerText(done(3), NOW, false), "revisor · 3 por valorar");
  assert.equal(reviewerText(done(0), NOW, false), undefined, "lo ya valorado, o de otro día, no ocupa sitio");
  assert.equal(reviewerText(done(0), NOW, true), "revisor · sin hallazgos", "salvo que se haya visto acabar aquí");
  assert.equal(reviewerText({ ...idle, last: { status: "failed" } }, NOW, true), "revisor · no terminó");
  assert.equal(reviewerText({ ...idle, last: { status: "failed" } }, NOW, false), undefined);
  assert.equal(reviewerText({ ...idle, last: { status: "cancelled" } }, NOW, true), undefined, "una parada a propósito no se cuenta");

  mkdirSync(repo);
  const git = (...args: string[]): string => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("commit", "-qm", "x", "--allow-empty");
  git("worktree", "add", "-q", "-b", "feat/otra", other);
  writeFileSync(bin, `#!/bin/sh\necho "$*" >> "${calls}"\ncat "${answer}"\n`, { mode: 0o755 });
  const say = (state: ReviewerState): void => writeFileSync(answer, JSON.stringify(state));
  const asked = (): string[] => readFileSync(calls, "utf8").trim().split("\n");

  type Handler = (event: unknown, ctx: unknown) => unknown;
  const handlers = new Map<string, Handler>();
  let shown: string | undefined;
  const notices: string[] = [];
  const ctx = (hasUI = true) => ({ cwd: repo, hasUI, ui: { setStatus: (_key: string, text: string | undefined) => { shown = text; }, notify: (text: string) => { notices.push(text); } } });
  reviewerStatus({ on: (name: string, handler: Handler) => { handlers.set(name, handler); } } as never, { bin, everyMs: 40 });
  const emit = async (name: string, event: unknown = {}, on = ctx()): Promise<void> => { await handlers.get(name)?.(event, on); };
  const bash = (text: string) => ({ toolName: "bash", result: { content: [{ type: "text", text }] } });
  const until = async (what: string, ready: () => boolean): Promise<void> => {
    for (let tries = 0; tries < 200; tries++) { if (ready()) return; await Bun.sleep(20); }
    assert.fail(`no llegó: ${what} · ${shown}`);
  };

  // [FLOW] Al abrir solo aparece si queda algo por valorar; un comando cualquiera no pregunta
  say(done(2));
  await emit("session_start");
  assert.equal(shown, "revisor · 2 por valorar");
  say(idle);
  await emit("tool_execution_end", bash("ok"));
  assert.equal(asked().length, 1);
  await emit("agent_end");
  assert.equal(shown, undefined);

  // [FLOW] Lanzada en otro worktree: se sigue esa, se ve avanzar y al acabar se avisa una vez
  say({ ...idle, running: { started: new Date().toISOString() } });
  await emit("tool_execution_end", bash("[main abc] x\n// 003 REVISOR · revisando en segundo plano · feat/otra\n▏ tarda unos minutos\n"));
  assert.equal(shown, "revisor · empezando");
  assert.equal(asked().at(-1), `status --project ${other} --branch feat/otra`, "se pregunta por la rama revisada, no por la que esté sacada");
  const before = asked().length;
  await until("más preguntas sin que nadie haga nada", () => asked().length > before + 1);
  assert.deepEqual(notices, []);
  // Una consulta que falla suelta no borra lo que se veía ni pierde el final.
  writeFileSync(answer, "roto");
  const missed = asked().length;
  await until("una consulta fallida", () => asked().length > missed + 1);
  assert.equal(shown, "revisor · empezando");
  say(done(3));
  await until("el resultado", () => shown === "revisor · 3 por valorar");
  assert.deepEqual(notices, ["revisor · 3 por valorar · nein previewer"]);
  await Bun.sleep(150);
  const settled = asked().length;
  await Bun.sleep(150);
  assert.equal(asked().length, settled, "terminada, deja de preguntar");
  assert.equal(notices.length, 1);

  // [FLOW] Con otra en cola, avisa de la que acaba y sigue con la siguiente aunque nadie haga nada
  notices.length = 0;
  say({ ...idle, running: { started: new Date().toISOString() }, queued: { head: "b" } });
  await emit("agent_end");
  assert.equal(shown, "revisor · empezando · otra en cola");
  say({ ...done(1), queued: { head: "b" } });
  await until("el final de la primera", () => notices.length === 1);
  say({ ...done(1), running: { started: new Date().toISOString() } });
  await until("la segunda", () => shown === "revisor · empezando");
  say(done(0));
  await until("el final de la segunda", () => notices.length === 2);

  // [FLOW] Si no vuelve a contestar, el contador no se queda para siempre
  say({ ...idle, running: { started: new Date().toISOString() } });
  await emit("agent_end");
  assert.equal(shown, "revisor · empezando");
  rmSync(answer);
  await until("el contador retirado", () => shown === undefined);
  await Bun.sleep(100);
  const given = asked().length;
  await Bun.sleep(150);
  assert.equal(asked().length, given, "y deja de preguntar");

  // [FLOW] Una respuesta ilegible no rompe nada; cerrar o ir sin interfaz no deja nada preguntando
  writeFileSync(answer, "roto");
  await emit("agent_end");
  assert.equal(shown, undefined);
  say(running);
  await emit("agent_end");
  await emit("session_shutdown");
  const closed = asked().length;
  await Bun.sleep(150);
  assert.equal(asked().length, closed);
  await emit("session_start", {}, ctx(false));
  assert.equal(asked().length, closed, "sin interfaz no se pregunta");
  console.log("reviewer status: aparece, avanza, avisa una vez y se calla");
} finally {
  rmSync(area, { recursive: true, force: true });
}
