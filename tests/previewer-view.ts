// [CHECK] La vista que pinta la TUI y el canal stdio que la sirve.
// Heredan lo que comprobaban los tests de la web: orden, marcas, evidencia,
// reglas de selección, idioma del consumo y lectura coherente de SQLite.
import { strict as assert } from "node:assert";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Finding } from "../previewer/src/finding.ts";
import { marksFor, rowMarks, splitDiff } from "../previewer/src/diff.ts";
import { ReviewStore, runDirOf } from "../previewer/src/store.ts";
import { buildView, type ViewModel } from "../previewer/src/view-model.ts";
import { createDispatcher, respond } from "../previewer/src/stdio.ts";
import { assertInFixture } from "./previewer-contract.ts";

const root = resolve(import.meta.dir, "..");
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "nein-previewer-view-")));
process.env.N_EIN_HOME = join(scratch, "home");
process.env.N_EIN_CHANNEL = "dev";
process.env.N_EIN_PREVIEWER_DB = join(scratch, "previewer.db");

// --- Repositorio con un cambio ------------------------------------------------------------
const repo = join(scratch, "project");
mkdirSync(repo);
const git = (...args: string[]): string => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
git("init", "-q", "-b", "main");
git("config", "user.email", "test@local");
git("config", "user.name", "Test");
writeFileSync(join(repo, "text.ts"), "export function clip(text: string): string {\n  return text;\n}\n");
writeFileSync(join(repo, "old.ts"), "export const gone = true;\n");
git("add", ".");
git("commit", "-qm", "base");
const baseSha = git("rev-parse", "HEAD");
git("switch", "-qc", "feat/clip");
writeFileSync(join(repo, "text.ts"), "export function clip(text: string): string {\n  return text.slice(0, 3);\n}\n");
git("rm", "-q", "old.ts");
git("commit", "-qam", "feat: clip");
const headSha = git("rev-parse", "HEAD");
const patch = git("diff", "--no-color", "-M", baseSha, headSha);

// --- Diff y marcas ---------------------------------------------------------------------
{
  const files = splitDiff(patch);
  assert.deepEqual(files.map((file) => file.path), ["old.ts", "text.ts"]);
  const rows = files[1]?.rows ?? [];
  const added = rows.find((row) => row.kind === "added");
  const removed = rows.find((row) => row.kind === "removed");
  assert.deepEqual(added && "after" in added ? [added.text, added.after] : null, ["  return text.slice(0, 3);", 2]);
  assert.deepEqual(removed && "before" in removed ? [removed.text, removed.before] : null, ["  return text;", 2]);
  const marks = marksFor(
    [{ id: "h", citations: [{ path: "text.ts", sha: headSha, start: 2, end: 2 }] }, { id: "b", citations: [{ path: "text.ts", sha: baseSha, start: 2, end: 2 }] }, { id: "old", citations: [{ path: "text.ts", sha: "0123", start: 2, end: 2 }] }],
    { baseSha, headSha },
  );
  assert.deepEqual(added ? rowMarks(added, marks).map((mark) => mark.finding) : [], ["h"], "la cita al head marca la línea nueva");
  assert.deepEqual(removed ? rowMarks(removed, marks).map((mark) => mark.finding) : [], ["b"], "la cita a la base, la retirada");
  assert.equal(marks.some((mark) => mark.finding === "old"), false, "una cita a otro head no cae en este diff");
}

// --- Sesión sembrada: un hallazgo vigente, uno sin comprobar y uno resuelto -------------
const store = new ReviewStore(process.env.N_EIN_PREVIEWER_DB);
const session = store.openSession({ repo, branch: "feat/clip", prUrl: "https://example.test/pr/1" });
const sample = (title: string, kind: Finding["kind"] = "bug"): Finding => ({
  kind, severity: "high", title, plain: `Explicación llana de ${title}`, condition: "si el texto es largo", consequence: "se corta",
  citations: [{ ref: `text.ts@${headSha.slice(0, 7)}:L2`, path: "text.ts", sha: headSha, start: 2, end: 2, text: "  return text.slice(0, 3);" }],
  probe: { command: "bash p.sh", file: "p.sh", source: "exit 1", exitCode: 1, output: "falló", reproduced: true }, verification: "falta probarlo con emojis",
});
const first = store.startRun({ sessionId: session.id, baseSha, headSha, model: "m/x", thinking: "high" });
const [evil, plain, fixed] = store.finishRun(first.id, {
  status: "done", summary: "Recorta el texto.",
  tour: [{ title: "El recorte", plain: "Ahora corta a tres.", why: "Los nombres se ven cortados.", files: ["text.ts", "old.ts"] }],
  findings: [sample('<script>alert("x")</script>'), sample("Sin elegir", "smell"), sample("Arreglado", "risk")],
  gaps: ["no hay tests"], skipped: ["e2e de Windows"], rejected: ["sin citas"],
  usage: { input: 10, output: 5, cacheRead: 0, usd: 0.2 },
  spec: { source: "head", path: "docs/work/x.md", modified: null, note: "" },
  screenshots: [{ name: "menu.png", caption: "Menú a 240 px", command: "bun e2e", source: ".test-artifacts/menu.png" }],
});
assert.ok(evil && plain && fixed);
mkdirSync(join(runDirOf(root, first.id), "screenshots"), { recursive: true });
writeFileSync(join(runDirOf(root, first.id), "screenshots", "menu.png"), "png");
store.rate(plain.id, "descartar");
const second = store.startRun({ sessionId: session.id, baseSha, headSha, model: "m/x", thinking: "high" });
store.finishRun(second.id, {
  status: "done", summary: "Recorta el texto.",
  tour: [{ title: "El recorte", plain: "Ahora corta a tres.", why: "Los nombres se ven cortados.", files: ["text.ts", "old.ts"] }],
  findings: [{ ...sample('<script>alert("x")</script>'), thread: evil.thread, security: true, preexisting: true, probe: {
    command: "bash p.sh", file: "p.sh", source: "exit 0", exitCode: 0, output: "ok", reproduced: false,
    outcome: "not_applicable", reason: "El backup ahora contiene el archivo.",
    baseline: { sha: baseSha, outcome: "passed", reason: "La base conserva los datos.", exitCode: 0, output: "ok" },
  } }],
  checks: [{ thread: fixed.thread, outcome: "resolved", note: "ya no corta", probe: null }],
  usage: { input: 10, output: 5, cacheRead: 0, usd: 0.2 },
});

// --- Vista del balance ---------------------------------------------------------------------
const view = buildView(store, session.id, { packageRoot: root, lang: "es" });
assert.ok(view);
{
  assert.equal(view.schema, 1);
  assert.deepEqual([view.session.name, view.session.branch, view.session.prUrl], ["project", "feat/clip", "https://example.test/pr/1"]);
  assert.equal(view.run?.id, second.id, "la vigente es la última revisión terminada");
  assert.equal(view.latest, null, "sin revisión en curso no hay aviso");
  assert.equal(view.historical, false);
  assert.deepEqual(view.findings.map((item) => [item.number, item.group, item.title]),
    [[1, "current", '<script>alert("x")</script>'], [2, "unchecked", "Sin elegir"], [3, "resolved", "Arreglado"]],
    "vigentes, sin comprobar y resueltos, numerados en ese orden; el texto llega tal cual y la TUI lo limpia");
  const [current, dismissed, resolved] = view.findings;
  assert.ok(current && dismissed && resolved);
  assert.equal(current.probe?.label, "el escenario ya no aplica");
  assert.equal(current.probe?.reason, "El backup ahora contiene el archivo.");
  assert.equal(current.probe?.baseline?.label, "comprobación superada");
  assert.equal(current.evidenceNote, "El backup ahora contiene el archivo.", "lo que no reproduce ni pasa lleva su motivo a la vista");
  assert.equal(dismissed.probe?.label, "resultado inconcluso", "una sonda histórica no adquiere garantías");
  assert.match(dismissed.evidenceNote ?? "", /Sonda histórica/);
  assert.doesNotMatch(JSON.stringify(view), /demostrado/);
  assert.deepEqual(view.findings.map((item) => item.canPick), [true, false, false], "ni lo descartado ni lo resuelto se envían");
  assert.equal(resolved.checkNote, "ya no corta");
  assert.equal(current.verification, "falta probarlo con emojis");
  assert.deepEqual(view.findings.map((item) => [item.security, item.preexisting]), [[true, true], [false, false], [false, false]], "la marca de seguridad y «ya estaba» llegan a la vista");
  assert.deepEqual(view.files.map((file) => file.path), ["text.ts", "old.ts"], "los archivos siguen el orden del recorrido");
  assert.deepEqual([view.files[0]?.added, view.files[0]?.removed, view.files[0]?.marks], [1, 1, 1], "cuánto cambia y cuántas marcas lleva");
  const place = current.citations[0];
  assert.equal(place?.file, 0);
  const row = view.files[0]?.rows[place?.row ?? -1];
  assert.deepEqual([row?.kind, row?.after, row?.cited, row?.marks], ["added", 2, true, [1]],
    "la cita lleva a su línea, que marca el hallazgo; lo descartado y lo resuelto no marcan");
  assert.equal(view.files[1]?.open, true, "un archivo corto empieza abierto");
  assert.match(view.runs.usage, /^0,40 \$ · estimado parcial$/, "el consumo en el formato del idioma");
  assert.equal(view.runs.count, 2);
  assert.equal(view.run?.tour[0]?.why, "Los nombres se ven cortados.");
  assert.deepEqual(view.run?.spec, null, "la segunda revisión no guardó especificación");
  assert.deepEqual(view.picked, 0);
  assert.match(view.version, new RegExp(`^${first.id}:done,${second.id}:done\\|`));
  assert.match(buildView(store, session.id, { packageRoot: root, lang: "en" })!.runs.usage, /^0\.40 \$ · estimated partial$/);
  assertInFixture(view, "vista del balance");
}

// --- Vista histórica: la primera revisión, de solo lectura --------------------------------
{
  const old = buildView(store, session.id, { packageRoot: root, lang: "es", run: first.id });
  assert.ok(old);
  assert.equal(old.historical, true);
  assert.equal(old.run?.id, first.id);
  assert.deepEqual(old.run?.spec, { source: "head", path: "docs/work/x.md", modified: null, note: "" });
  assert.deepEqual([old.run?.gaps, old.run?.skipped, old.run?.rejected], [["no hay tests"], ["e2e de Windows"], ["sin citas"]]);
  assert.deepEqual(old.run?.screenshots.map((shot) => [shot.caption, shot.exists, shot.path.endsWith(join("screenshots", "menu.png"))]), [["Menú a 240 px", true, true]]);
  assert.equal(old.findings.every((item) => !item.canPick), true, "la evidencia histórica no se selecciona");
  assert.equal(buildView(store, session.id, { packageRoot: root, lang: "es", run: "not-in-this-session" }), null);
  assert.equal(buildView(store, "nope", { packageRoot: root, lang: "es" }), null);
  assertInFixture(old, "vista histórica");
}

// --- Despachador: valorar, seleccionar y versión ---------------------------------------------
{
  const dispatch = createDispatcher({ packageRoot: root, store, lang: "es" });
  const ok = async (request: Record<string, unknown>): Promise<unknown> => {
    const response = await dispatch({ id: 1, ...request });
    assert.equal(response.ok, true, `${String(request.op)}: ${response.ok ? "" : response.error}`);
    return response.ok ? response.result : null;
  };
  const fails = async (request: Record<string, unknown>, error: RegExp): Promise<void> => {
    const response = await dispatch({ id: 2, ...request });
    assert.equal(response.ok, false, String(request.op));
    assert.match(response.ok ? "" : response.error, error);
  };
  const version = async (): Promise<string> => ((await ok({ op: "version", session: session.id })) as { version: string }).version;

  assert.equal(((await ok({ op: "view", session: session.id })) as ViewModel).session.id, session.id);
  await fails({ op: "view", session: "nope" }, /sesión desconocida/);
  await fails({ op: "rate", finding: evil.id, verdict: "quizá" }, /valoración desconocida/);
  await fails({ op: "rate", finding: "nope", verdict: "vale" }, /hallazgo desconocido/);
  const before = await version();
  const rated = (await ok({ op: "rate", finding: evil.id, verdict: "vale", reason: "x".repeat(600) })) as ViewModel;
  assert.equal(rated.findings[0]?.rating?.reason?.length, 500, "el motivo se recorta a 500");
  assert.equal(store.finding(evil.id)?.rating?.verdict, "vale");
  const rateVersion = await version();
  assert.notEqual(rateVersion, before, "una valoración cambia la versión");
  await fails({ op: "select", finding: plain.id, selected: true }, /descartado/);
  await fails({ op: "select", finding: fixed.id, selected: true }, /resuelto/);
  await fails({ op: "select", finding: evil.id, selected: "sí" }, /selected/);
  const picked = (await ok({ op: "select", finding: evil.id, selected: true })) as ViewModel;
  assert.equal(picked.picked, 1);
  assert.equal(store.selection(session.id).length, 1);
  const pickVersion = await version();
  assert.notEqual(pickVersion, rateVersion, "una selección también");
  await ok({ op: "select", finding: evil.id, selected: false });
  assert.notEqual(await version(), pickVersion, "y quitarla");
  await ok({ op: "select", finding: evil.id, selected: true });
  const historic = (await ok({ op: "view", session: session.id, run: first.id })) as ViewModel;
  assert.equal(historic.historical, true, "una actualización histórica sigue siendo histórica");
  await fails({ op: "view", session: session.id, run: "nope" }, /revisión desconocida/);

  assert.deepEqual(await ok({ op: "find", project: join(repo, ".") }), { session: session.id, name: "feat/clip", repo });
  assert.deepEqual(await ok({ op: "find", project: repo, chain: "sin-cadena" }), { session: null, name: "cadena sin-cadena", repo });
  // Progreso de una revisión: la última herramienta que usó el revisor, leída del final de su registro.
  const running = store.startRun({ sessionId: session.id, baseSha, headSha, model: "m/x", thinking: "high" });
  mkdirSync(runDirOf(root, running.id), { recursive: true });
  writeFileSync(join(runDirOf(root, running.id), "events.jsonl"), [
    JSON.stringify({ type: "tool_execution_start", toolName: "read", args: { path: "src/a.ts" } }),
    JSON.stringify({ type: "message_update", text: "x".repeat(300_000) }),
    JSON.stringify({ type: "tool_execution_start", toolName: "bash", args: { command: "bun test tests/clip.test.ts" } }),
    "{roto",
  ].join("\n"));
  const progress = (await ok({ op: "progress", run: running.id })) as { status: string; started: string; activity: string | null };
  assert.deepEqual([progress.status, progress.started, progress.activity], ["running", running.started, "bash · bun test tests/clip.test.ts"]);
  const quiet = store.startRun({ sessionId: session.id, baseSha, headSha, model: "m/x", thinking: "high" });
  assert.equal(((await ok({ op: "progress", run: quiet.id })) as { activity: string | null }).activity, null, "sin registro todavía no hay actividad");
  await fails({ op: "progress", run: "nope" }, /revisión desconocida/);
  store.finishRun(running.id, { status: "cancelled" });
  store.finishRun(quiet.id, { status: "cancelled" });
  await fails({ op: "nada" }, /operación desconocida/);
  assert.deepEqual(await respond(dispatch, "{no es json"), { id: null, ok: false, error: "petición ilegible" });
  assert.deepEqual(await respond(dispatch, JSON.stringify({ id: 7, op: "version", session: session.id })),
    { id: 7, ok: true, result: { version: await version() } });
}

// --- Una revisión que termina mientras se lee no mezcla su informe con el diff anterior ------
{
  const path = join(scratch, "concurrent.db"), observer = new ReviewStore(path), writer = new ReviewStore(path);
  const s = writer.openSession({ repo, branch: "concurrent" });
  const firstRun = writer.startRun({ sessionId: s.id, baseSha, headSha, model: "test/reviewer", thinking: "high" });
  writer.finishRun(firstRun.id, { status: "done", summary: "first", findings: [sample("first")] });
  const originalRuns = observer.runs.bind(observer);
  let advanced = false;
  observer.runs = (id) => {
    const captured = originalRuns(id);
    if (!advanced) {
      advanced = true;
      const next = writer.startRun({ sessionId: s.id, baseSha, headSha, model: "test/reviewer", thinking: "high" });
      writer.finishRun(next.id, { status: "done", summary: "later", findings: [sample("later")] });
    }
    return captured;
  };
  const data = buildView(observer, s.id, { packageRoot: root, lang: "es" });
  assert.equal(data?.run?.id, firstRun.id);
  assert.deepEqual(data?.findings.map((item) => item.title), ["first"], "una lectura coherente del informe y los hilos");
  observer.close();
  writer.close();
}
store.close();

// --- El proceso real responde por líneas y se cierra con su entrada -------------------------
{
  const child = spawn(join(root, "bin/n-ein-previewer"), ["serve", "--stdio"], { env: process.env, stdio: ["pipe", "pipe", "pipe"] });
  const lines: string[] = [];
  let buffer = "";
  child.stdout.on("data", (chunk: Buffer) => {
    buffer += chunk.toString("utf8");
    const parts = buffer.split("\n");
    buffer = parts.pop() ?? "";
    lines.push(...parts);
  });
  child.stdin.write(`${JSON.stringify({ id: 1, op: "find", project: repo })}\n`);
  child.stdin.write(`${JSON.stringify({ id: 2, op: "view", session: session.id })}\n`);
  child.stdin.end();
  const code = await new Promise<number | null>((done) => child.once("close", done));
  assert.equal(code, 0);
  const [found, shown] = lines.map((line) => JSON.parse(line));
  assert.deepEqual(found, { id: 1, ok: true, result: { session: session.id, name: "feat/clip", repo } });
  assert.equal(shown.ok, true);
  assert.equal(shown.result.findings.length, 3);
}

console.log("previewer view: OK");
