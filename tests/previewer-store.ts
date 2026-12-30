import { strict as assert } from "node:assert";
import { mkdtempSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Finding } from "../previewer/src/finding.ts";
import { identityOf } from "../previewer/src/process.ts";
import { ReviewStore, storePath } from "../previewer/src/store.ts";
import { probeState } from "../previewer/src/probe-result.ts";

const sample = (title: string): Finding => ({
  kind: "bug",
  severity: "high",
  title,
  plain: "explicación llana",
  condition: "si el texto lleva tildes",
  consequence: "se corta a mitad de letra",
  citations: [{ ref: "src/a.ts@abc:L3", path: "src/a.ts", sha: "abc", start: 3, end: 3, text: "slice(0, 10)" }],
  probe: null,
  verification: "",
});

// El almacén vive en el hogar del canal, no en el repositorio revisado.
const home = mkdtempSync(join(tmpdir(), "nein-previewer-home-"));
process.env.N_EIN_HOME = home;
process.env.N_EIN_CHANNEL = "dev";
assert.equal(storePath("/no/importa"), join(home, "dev/previewer/previewer.db"));

const path = join(mkdtempSync(join(tmpdir(), "nein-previewer-")), "nested/previewer.db");
let store = new ReviewStore(path);
const session = store.openSession({ repo: "/repo", branch: "feat/x" });
assert.equal(store.openSession({ repo: "/repo", branch: "feat/x", prUrl: "https://example.test/pr/1" }).id, session.id, "una sesión por rama");
assert.equal(store.session(session.id)?.prUrl, "https://example.test/pr/1");

// Primera revisión con dos hallazgos.
const first = store.startRun({ sessionId: session.id, baseSha: "base", headSha: "h1", model: "openai-codex/gpt-6-sol", thinking: "high" });
assert.equal(first.status, "running");
const [a, b] = store.finishRun(first.id, { status: "done", summary: "resumen", findings: [sample("A"), sample("B")], usage: { input: 1, output: 2, cacheRead: 3, usd: 0.5 } });
assert.ok(a && b);
assert.deepEqual(a.citations[0]?.ref, "src/a.ts@abc:L3");
assert.equal(a.current, true);
assert.equal(store.session(session.id)?.headSha, "h1");
assert.throws(() => store.finishRun(first.id, { status: "done" }), /ya terminó/);

// Valoración y selección.
store.rate(a.id, "vale", "  lo vi también  ");
assert.equal(store.finding(a.id)?.rating?.reason, "lo vi también");
store.select(a.id, true);
store.select(b.id, true);
assert.deepEqual(store.selection(session.id).map((f) => f.title), ["A", "B"]);
store.rate(b.id, "descartar");
assert.deepEqual(store.selection(session.id).map((f) => f.title), ["A"], "descartar lo saca de la selección");
assert.throws(() => store.select(b.id, true), /descartado/);
assert.throws(() => store.rate("nope", "vale"), /desconocido/);

// Un fallo no cambia el head vigente ni añade hallazgos.
const failed = store.startRun({ sessionId: session.id, baseSha: "base", headSha: "h2", model: "m/x", thinking: "high" });
store.finishRun(failed.id, { status: "failed", error: "timeout", findings: [sample("C")] });
assert.equal(store.session(session.id)?.headSha, "h1");
assert.equal(store.findings(session.id).length, 2);
assert.equal(store.run(failed.id)?.error, "timeout");

// Segunda revisión buena: lo anterior sigue listado, no vigente, y conserva su valoración.
const second = store.startRun({ sessionId: session.id, baseSha: "base", headSha: "h3", model: "m/x", thinking: "high" });
store.finishRun(second.id, { status: "done", findings: [sample("D")] });
const all = store.findings(session.id);
assert.deepEqual(all.map((f) => [f.title, f.current]), [["D", true], ["A", false], ["B", false]]);
assert.equal(all.find((f) => f.title === "A")?.rating?.verdict, "vale", "volver a analizar no toca la valoración");
assert.equal(store.runs(session.id).length, 3);

// Dos revisiones a la vez: la que empezó antes y termina después no recupera la vigencia.
const slow = store.startRun({ sessionId: session.id, baseSha: "base", headSha: "h4", model: "m/x", thinking: "high" });
const fast = store.startRun({ sessionId: session.id, baseSha: "base", headSha: "h5", model: "m/x", thinking: "high" });
store.finishRun(fast.id, { status: "done", findings: [sample("E")] });
store.finishRun(slow.id, { status: "done", findings: [sample("F")] });
assert.equal(store.session(session.id)?.headSha, "h5");
assert.deepEqual(store.findings(session.id).filter((f) => f.current).map((f) => f.title), ["E"]);

// Persistencia entre aperturas.
store.close();
store = new ReviewStore(path);
assert.equal(store.findings(session.id).length, 5);
assert.equal(store.selection(session.id).length, 1);
store.close();

// --- Segunda revisión: hilos que siguen, se resuelven o quedan sin comprobar --------------
{
  const threads = new ReviewStore(":memory:");
  const branch = threads.openSession({ repo: "/repo", branch: "feat/hilos" });
  const r1 = threads.startRun({ sessionId: branch.id, baseSha: "base", headSha: "h1", model: "m/x", thinking: "high" });
  const [keep, fixed, idle, dismissed] = threads.finishRun(r1.id, { status: "done", findings: [sample("Sigue"), sample("Arreglado"), sample("Callado"), sample("Falsa alarma")] });
  assert.ok(keep && fixed && idle && dismissed);
  assert.deepEqual([keep.status, keep.thread], ["new", keep.id]);
  threads.rate(keep.id, "vale", "pasa de verdad");
  threads.select(keep.id, true);
  threads.select(fixed.id, true);
  threads.select(idle.id, true);
  threads.rate(dismissed.id, "descartar");

  const r2 = threads.startRun({ sessionId: branch.id, baseSha: "base", headSha: "h2", model: "m/x", thinking: "high" });
  const probe = { command: "bash p.sh", file: "p.sh", source: "exit 0", exitCode: 0, output: "", reproduced: false };
  threads.finishRun(r2.id, {
    status: "done",
    findings: [{ ...sample("Sigue, con otras palabras"), thread: keep.thread }, { ...sample("Hilo ajeno"), thread: "no-existe" }, sample("Nuevo")],
    checks: [{ thread: fixed.thread, outcome: "resolved", note: "ya no recorta", probe }],
  });
  const byTitle = new Map(threads.findings(branch.id).map((item) => [item.title, item]));
  assert.equal(threads.findings(branch.id).length, 6, "un hilo que sigue no se lista dos veces");
  const still = byTitle.get("Sigue, con otras palabras");
  assert.deepEqual([still?.status, still?.thread, still?.current], ["persists", keep.thread, true]);
  assert.equal(still?.rating?.reason, "pasa de verdad", "el hilo hereda la valoración");
  assert.equal(still?.selected, true, "y la selección");
  assert.equal(byTitle.get("Hilo ajeno")?.status, "new", "un hilo desconocido abre uno propio");
  const done = byTitle.get("Arreglado");
  assert.deepEqual([done?.status, done?.current, done?.check?.note, done?.check?.probe?.exitCode], ["resolved", false, "ya no recorta", 0]);
  assert.deepEqual([byTitle.get("Callado")?.status, byTitle.get("Callado")?.current], ["unchecked", false]);
  assert.equal(threads.finding(keep.id)?.title, "Sigue, con otras palabras", "por cualquier id se llega a la última aparición");
  assert.deepEqual(threads.selection(branch.id).map((item) => item.title).sort(), ["Callado", "Sigue, con otras palabras"], "lo resuelto sale de la selección; lo no comprobado se queda");

  // El mismo head otra vez: lo que no se vuelve a ver deja de estar vigente, y lo resuelto sigue resuelto.
  const r3 = threads.startRun({ sessionId: branch.id, baseSha: "base", headSha: "h2", model: "m/x", thinking: "high" });
  threads.finishRun(r3.id, { status: "done", findings: [], checks: [{ thread: idle.thread, outcome: "persists", note: "la sonda sigue fallando", probe: null }] });
  const again = new Map(threads.findings(branch.id).map((item) => [item.title, item]));
  assert.deepEqual([again.get("Sigue, con otras palabras")?.status, again.get("Sigue, con otras palabras")?.current], ["unchecked", false]);
  assert.equal(again.get("Arreglado")?.status, "resolved");
  assert.deepEqual([again.get("Callado")?.status, again.get("Callado")?.current], ["persists", true], "una sonda que sigue fallando lo mantiene vigente");
  threads.close();
}

// --- Migración desde el esquema 1 ------------------------------------------------------------
{
  const v1 = join(mkdtempSync(join(tmpdir(), "nein-previewer-v1-")), "previewer.db");
  const { Database } = await import("bun:sqlite");
  const old = new Database(v1, { create: true });
  old.run("CREATE TABLE sessions (id TEXT PRIMARY KEY, repo TEXT NOT NULL, branch TEXT NOT NULL, pr_url TEXT, base_sha TEXT, head_sha TEXT, created TEXT NOT NULL, UNIQUE (repo, branch))");
  old.run("CREATE TABLE runs (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), base_sha TEXT NOT NULL, head_sha TEXT NOT NULL, model TEXT NOT NULL, thinking TEXT NOT NULL, status TEXT NOT NULL, error TEXT, summary TEXT NOT NULL DEFAULT '', gaps TEXT NOT NULL DEFAULT '[]', rejected TEXT NOT NULL DEFAULT '[]', usage TEXT, started TEXT NOT NULL, ended TEXT)");
  old.run("CREATE TABLE findings (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), run_id TEXT NOT NULL REFERENCES runs(id), head_sha TEXT NOT NULL, kind TEXT NOT NULL, severity TEXT NOT NULL, title TEXT NOT NULL, plain TEXT NOT NULL, condition TEXT NOT NULL, consequence TEXT NOT NULL, citations TEXT NOT NULL, probe TEXT, verification TEXT NOT NULL, position INTEGER NOT NULL)");
  old.run("CREATE TABLE ratings (finding_id TEXT PRIMARY KEY REFERENCES findings(id), verdict TEXT NOT NULL, reason TEXT, at TEXT NOT NULL)");
  old.run("CREATE TABLE selection (finding_id TEXT PRIMARY KEY REFERENCES findings(id), selected INTEGER NOT NULL, at TEXT NOT NULL)");
  old.run("INSERT INTO sessions VALUES ('s', '/repo', 'feat/v1', NULL, 'b', 'h', 'ayer')");
  old.run("INSERT INTO runs (id, session_id, base_sha, head_sha, model, thinking, status, started) VALUES ('r', 's', 'b', 'h', 'm/x', 'high', 'done', 'ayer')");
  old.run("INSERT INTO findings VALUES ('f', 's', 'r', 'h', 'bug', 'high', 'Antiguo', 'a', 'b', 'c', '[]', NULL, '', 0)");
  old.run("INSERT INTO ratings VALUES ('f', 'vale', NULL, 'ayer')");
  old.run("PRAGMA user_version = 1");
  old.close();
  const migrated = new ReviewStore(v1);
  const backups = readdirSync(join(v1, "..", "backups"));
  assert.equal(backups.length, 1);
  const copy = new Database(join(v1, "..", "backups", backups[0]!), { readonly: true });
  assert.equal((copy.query("PRAGMA user_version").get() as { user_version: number }).user_version, 1);
  assert.equal((copy.query("SELECT verdict FROM ratings WHERE finding_id='f'").get() as { verdict: string }).verdict, "vale");
  assert.equal(statSync(join(v1, "..", "backups", backups[0]!)).mode & 0o777, 0o600);
  copy.close();
  const [kept] = migrated.findings("s");
  assert.deepEqual([kept?.title, kept?.thread, kept?.status, kept?.rating?.verdict], ["Antiguo", "f", "new", "vale"]);
  assert.deepEqual(migrated.run("r")?.tour, [], "una revisión anterior al recorrido queda sin él");
  migrated.close();
}

// La actualización semántica conserva las decisiones y no convierte un exit antiguo en prueba explícita.
{
  const path = join(mkdtempSync(join(tmpdir(), "nein-previewer-v3-")), "previewer.db");
  const old = new ReviewStore(path);
  const session = old.openSession({ repo: "/old", branch: "change" });
  const run = old.startRun({ sessionId: session.id, baseSha: "b", headSha: "h", model: "m/x", thinking: "high" });
  const [item] = old.finishRun(run.id, { status: "done", findings: [{ ...sample("Histórico"), probe: {
    command: "exit 1", file: null, source: null, exitCode: 1, output: "old assertion", reproduced: true,
  } }] });
  old.rate(item!.id, "vale", "decisión anterior"); old.select(item!.id, true);
  old.db.run("DROP TABLE chain_runs"); old.db.run("DROP TABLE chain_revisions"); old.db.run("DROP TABLE chains");
  for (const column of ["spec", "skipped", "screenshots", "fallback", "owner", "risk", "suite", "author", "since"]) old.db.run(`ALTER TABLE runs DROP COLUMN ${column}`);
  old.db.run("ALTER TABLE sessions DROP COLUMN queued");
  for (const column of ["security", "preexisting"]) old.db.run(`ALTER TABLE findings DROP COLUMN ${column}`);
  old.db.run("PRAGMA user_version = 3");
  // Mantener la conexión abierta deja los commits recientes en WAL al hacer la copia.
  const upgraded = new ReviewStore(path);
  const { Database } = await import("bun:sqlite");
  const backups = readdirSync(join(path, "..", "backups"));
  assert.equal(backups.length, 1);
  const backup = new Database(join(path, "..", "backups", backups[0]!), { readonly: true });
  assert.equal((backup.query("SELECT selected FROM selection WHERE finding_id=?").get(item!.id) as { selected: number }).selected, 1);
  assert.equal((backup.query("PRAGMA user_version").get() as { user_version: number }).user_version, 3);
  backup.close();
  const kept = upgraded.finding(item!.id)!;
  assert.equal(kept.rating?.reason, "decisión anterior");
  assert.equal(kept.selected, true);
  assert.equal(probeState(kept.probe!), "inconclusive");
  assert.equal(kept.probe?.reproduced, false, "también la API y el traspaso JSON reciben la semántica nueva");
  assert.equal(JSON.parse((upgraded.db.query("SELECT probe FROM findings WHERE id=?").get(item!.id) as { probe: string }).probe).reproduced, true,
    "la evidencia histórica original permanece guardada");
  assert.equal((upgraded.db.query("PRAGMA user_version").get() as { user_version: number }).user_version, 11,
    "un lector v3 rechaza los nuevos datos en vez de llamar arreglo a not_applicable + exit 0");
  upgraded.close();
  old.close();
}

// La v6 añade a cada revisión la procedencia de la especificación; lo anterior queda sin ella.
{
  const path = join(mkdtempSync(join(tmpdir(), "nein-previewer-v5-")), "previewer.db");
  const old = new ReviewStore(path);
  const session = old.openSession({ repo: "/old", branch: "spec" });
  const before = old.startRun({ sessionId: session.id, baseSha: "b", headSha: "h", model: "m/x", thinking: "high" });
  old.finishRun(before.id, { status: "done", summary: "anterior", gaps: ["algo"] });
  for (const column of ["spec", "skipped", "screenshots", "fallback", "owner", "risk", "suite", "author", "since"]) old.db.run(`ALTER TABLE runs DROP COLUMN ${column}`);
  old.db.run("ALTER TABLE sessions DROP COLUMN queued");
  for (const column of ["security", "preexisting"]) old.db.run(`ALTER TABLE findings DROP COLUMN ${column}`);
  old.db.run("PRAGMA user_version = 5");
  const upgraded = new ReviewStore(path);
  assert.equal(readdirSync(join(path, "..", "backups")).length, 1, "copia antes de migrar");
  assert.deepEqual([upgraded.run(before.id)?.summary, upgraded.run(before.id)?.gaps, upgraded.run(before.id)?.spec, upgraded.run(before.id)?.skipped, upgraded.run(before.id)?.screenshots], ["anterior", ["algo"], null, [], []]);
  const after = upgraded.startRun({ sessionId: session.id, baseSha: "b", headSha: "h2", model: "m/x", thinking: "high" });
  const spec = { source: "worktree" as const, path: "WORK.md", modified: "2026-11-02 13:16 +01:00", note: "fuera de git" };
  upgraded.finishRun(after.id, { status: "done", spec, skipped: ["1 prueba solo de Windows"] });
  assert.deepEqual(upgraded.run(after.id)?.spec, spec);
  assert.deepEqual(upgraded.run(after.id)?.skipped, ["1 prueba solo de Windows"]);
  upgraded.close();
  old.close();
}

// La v7 guarda qué modelo se pidió cuando revisó el de respaldo; lo anterior queda sin esa nota.
{
  const path = join(mkdtempSync(join(tmpdir(), "nein-previewer-v6-")), "previewer.db");
  const old = new ReviewStore(path);
  const session = old.openSession({ repo: "/old", branch: "model" });
  const before = old.startRun({ sessionId: session.id, baseSha: "b", headSha: "h", model: "openai-codex/gpt-6.1-sol", thinking: "high" });
  old.finishRun(before.id, { status: "done", summary: "anterior" });
  old.finishRun(old.startRun({ sessionId: session.id, baseSha: "b", headSha: "h", model: "m/x", thinking: "high" }).id, { status: "done", findings: [sample("De antes")] });
  for (const column of ["fallback", "owner", "risk", "suite", "author", "since"]) old.db.run(`ALTER TABLE runs DROP COLUMN ${column}`);
  old.db.run("ALTER TABLE sessions DROP COLUMN queued");
  old.db.run("ALTER TABLE findings DROP COLUMN security");
  old.db.run("ALTER TABLE findings DROP COLUMN preexisting");
  old.db.run("PRAGMA user_version = 6");
  const upgraded = new ReviewStore(path);
  assert.equal(readdirSync(join(path, "..", "backups")).length, 1, "copia antes de migrar");
  assert.equal((upgraded.db.query("PRAGMA user_version").get() as { user_version: number }).user_version, 11);
  assert.deepEqual([upgraded.run(before.id)?.model, upgraded.run(before.id)?.summary, upgraded.run(before.id)?.fallback], ["openai-codex/gpt-6.1-sol", "anterior", null]);
  const after = upgraded.startRun({ sessionId: session.id, baseSha: "b", headSha: "h2", model: "claude-bridge/claude-fable-5-2", thinking: "high" });
  upgraded.fallBack(after.id, { model: "openai-codex/gpt-6.2-sol", thinking: "high" }, "el puente de Claude no está instalado");
  assert.deepEqual([upgraded.run(after.id)?.model, upgraded.run(after.id)?.thinking, upgraded.run(after.id)?.fallback],
    ["openai-codex/gpt-6.2-sol", "high", { requested: "claude-bridge/claude-fable-5-2", reason: "el puente de Claude no está instalado" }]);
  // Los hallazgos de antes no eran de seguridad; los nuevos guardan lo que dijo el revisor.
  const stored = upgraded.finishRun(after.id, { status: "done", findings: [{ ...sample("Clave en el log"), security: true }, { ...sample("Ya estaba"), security: true, preexisting: true }, sample("Corriente")] });
  assert.deepEqual(stored.map((item) => [item.security, item.preexisting]), [[true, false], [true, true], [false, false]]);
  assert.deepEqual(upgraded.findings(session.id).filter((item) => item.title === "De antes").map((item) => [item.security, item.preexisting]), [[false, false]]);
  assert.throws(() => upgraded.fallBack(after.id, { model: "x/y", thinking: "high" }, "tarde"), /ya terminó/, "una revisión terminada no cambia de modelo");
  upgraded.close();
  old.close();
}

// --- Revisiones huérfanas -------------------------------------------------------------------
{
  const path = join(mkdtempSync(join(tmpdir(), "nein-previewer-orphan-")), "previewer.db");
  const first = new ReviewStore(path);
  const session = first.openSession({ repo: "/repo", branch: "feat/x" });
  const start = (headSha: string) => first.startRun({ sessionId: session.id, baseSha: "b", headSha, model: "m/x", thinking: "high" });
  const own = start("h1"), dead = start("h2"), reused = start("h3"), unknown = start("h4"), old = start("h5");
  const owner = (id: string, value: string | null): void => { first.db.query("UPDATE runs SET owner=? WHERE id=?").run(value, id); };
  owner(dead.id, JSON.stringify({ pid: 999999999, identity: null }));
  // Dentro del aislamiento del sistema no se puede ejecutar `ps`, y sin él un pid reutilizado no se distingue.
  const identified = identityOf(process.pid) !== null;
  if (!identified) console.log("[PEND] :: REUSED_PID_TEST :: reason: ps no se puede ejecutar aquí");
  owner(reused.id, JSON.stringify({ pid: identified ? process.pid : 999999999, identity: "Thu Jan  1 00:00:00 1970" }));
  // De antes del esquema 8: no se sabe de quién es, así que solo la edad la da por perdida.
  owner(unknown.id, null);
  owner(old.id, null);
  first.db.query("UPDATE runs SET started=? WHERE id=?").run(new Date(Date.now() - 4 * 3_600_000).toISOString(), old.id);
  const next = new ReviewStore(path);
  const status = (id: string) => next.run(id)?.status;
  assert.deepEqual([own, dead, reused, unknown, old].map(({ id }) => status(id)), ["running", "failed", "failed", "running", "failed"]);
  assert.match(next.run(dead.id)?.error ?? "", /^interrumpida/, "dice qué pasó, no un fallo del modelo");
  assert.ok(next.run(dead.id)?.ended);
  assert.equal(next.running(session.id)?.id, unknown.id, "la última que sigue en marcha");
  assert.equal(next.session(session.id)?.headSha, null, "una interrumpida no mueve el head revisado");

  // Una sola por rama; la interrumpida no estorba para repetirla.
  assert.throws(() => first.startRun({ sessionId: session.id, baseSha: "b", headSha: "h6", model: "m/x", thinking: "high", alone: true }), /ya hay una revisión en marcha/);
  for (const { id } of [own, unknown]) next.finishRun(id, { status: "cancelled" });
  owner(start("h7").id, JSON.stringify({ pid: 999999999, identity: null }));
  assert.equal(first.startRun({ sessionId: session.id, baseSha: "b", headSha: "h7", model: "m/x", thinking: "high", alone: true }).status, "running");
  first.close();
  next.close();
}

console.log("previewer store: OK");
