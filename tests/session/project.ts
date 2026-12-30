// =============================================================================
// [CHECK] LO QUE CAMBIA EN EL ÁRBOL Y EN LA RAMA
// Repositorios reales: lo hecho sigue a la vista después de un commit, lo que
// trae la rama principal no se le apunta a la rama, y cada fichero enseña su
// diff contra lo que toca, también si se movió, se borró o es un binario.
// =============================================================================
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { diffOf, survey } from "../../session/src/project.ts";

const area = realpathSync(mkdtempSync(join(tmpdir(), "nein-session-project-"))), repo = join(area, "p");
mkdirSync(repo);
const git = (...args: string[]): string => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const write = (path: string, content: string | Buffer): void => { mkdirSync(dirname(join(repo, path)), { recursive: true }); writeFileSync(join(repo, path), content); };
const commit = (text: string): string => { git("add", "-A"); git("commit", "-qm", text); return git("rev-parse", "HEAD"); };
const look = () => survey(repo, []);
const long = Array.from({ length: 20 }, (_, index) => `línea ${index}`).join("\n") + "\n";

try {
  assert.equal((await survey(area, [])).own, undefined, "sin repositorio no hay rama");
  git("init", "-q", "-b", "main");
  write("a.txt", "uno\n"); write("vieja/larga.txt", long); write("sobra.txt", "adiós\n");
  const base = commit("base");

  // [FLOW] En la principal, o en una rama recién creada, solo hay lo que está sin commit
  write("a.txt", "uno\ndos\n");
  assert.deepEqual([(await look()).changes, (await look()).own], [[{ path: "a.txt", added: 1, removed: 0 }], undefined]);
  git("switch", "-qc", "feat/x");
  assert.equal((await look()).own, undefined);

  // [FLOW] Tras el commit deja de estar pendiente y sigue en la rama
  commit("dos");
  let seen = await look();
  assert.deepEqual([seen.changes, seen.own], [[], { base, changes: [{ path: "a.txt", added: 1, removed: 0 }] }]);

  // [FLOW] La rama suma lo confirmado, lo modificado y lo nuevo; lo que está sin commit va delante
  write("b.txt", "b\n");
  commit("b");
  write("z.txt", "nuevo\nentero\n"); write("b.txt", "b\nmás\n");
  seen = await look();
  assert.deepEqual(seen.changes, [{ path: "b.txt", added: 1, removed: 0 }, { path: "z.txt", added: 2, removed: 0 }]);
  assert.deepEqual(seen.own?.changes, [{ path: "b.txt", added: 2, removed: 0 }, { path: "z.txt", added: 2, removed: 0 }, { path: "a.txt", added: 1, removed: 0 }]);
  const text = async (path: string, from?: string): Promise<string[]> => (await diffOf(repo, { path }, from)).filter((row) => row.kind !== "hunk").map((row) => `${row.kind} ${row.text}`);
  assert.deepEqual([await text("b.txt"), await text("b.txt", base)], [["same b", "added más"], ["added b", "added más"]]);
  assert.deepEqual([await text("z.txt"), await text("z.txt", base)], [["added nuevo", "added entero"], ["added nuevo", "added entero"]]);

  // [DATA] Un movimiento es un fichero, con su nombre nuevo y solo lo que cambió; borrar y los binarios también se ven
  mkdirSync(join(repo, "nueva"));
  git("mv", "vieja/larga.txt", "nueva/larga ñ.txt");
  write("nueva/larga ñ.txt", `${long}final\n`);
  rmSync(join(repo, "sobra.txt")); write("foto.png", Buffer.from([137, 80, 78, 71, 0, 1, 2, 0, 255]));
  commit("mueve");
  const { own } = await look(), of = (path: string) => own?.changes.find((change) => change.path === path);
  assert.deepEqual(of("nueva/larga ñ.txt"), { path: "nueva/larga ñ.txt", from: "vieja/larga.txt", added: 1, removed: 0 });
  assert.equal(of("vieja/larga.txt"), undefined);
  assert.deepEqual((await diffOf(repo, of("nueva/larga ñ.txt")!, base)).filter((row) => row.kind === "added").map((row) => row.text), ["final"]);
  assert.deepEqual([of("sobra.txt"), await text("sobra.txt", base)], [{ path: "sobra.txt", added: 0, removed: 1 }, ["removed adiós"]]);
  assert.deepEqual([of("foto.png"), await text("foto.png", base)], [{ path: "foto.png", added: 0, removed: 0 }, []], "un binario no se pinta como texto");

  // [FLOW] Lo que la rama trae de la principal no es suyo, aunque la copia local de main se haya quedado atrás
  git("switch", "-q", "main");
  write("ajeno.txt", "de otro\n");
  const ahead = commit("ajeno");
  git("update-ref", "refs/remotes/origin/main", ahead);
  git("reset", "-q", "--hard", base);
  git("switch", "-q", "feat/x");
  git("merge", "-q", "--no-edit", "origin/main");
  seen = await look();
  assert.deepEqual([seen.own?.base, seen.own?.changes.some(({ path }) => path === "ajeno.txt")], [ahead, false]);

  // [FLOW] Fusionada la rama, no queda nada propio que enseñar
  git("update-ref", "refs/remotes/origin/main", git("rev-parse", "HEAD"));
  assert.equal((await look()).own, undefined);

  // [FLOW] El encargo aguanta el cambio de rama, el cierre y la fusión, y solo cede ante otro abierto
  git("switch", "-qc", "feat/y");
  const doc = (title: string, branch: string, status: string): string => `# ${title}\n\nEstado: ${status} · Rama: ${branch}\nObjetivo: ${title}.\n\n## Tareas\n\n- [x] T1 · hecha\n`;
  write("docs/work/y.md", doc("yo", "feat/y", "activo"));
  commit("encargo");
  let job = await look();
  assert.deepEqual([job.objective, job.closed], ["yo.", false]);
  git("switch", "-q", "main");
  assert.equal((await look()).doc, false, "main todavía no tiene el documento");
  job = await survey(repo, [], job);
  assert.deepEqual([job.doc, job.objective, job.tasks.length], [true, "yo.", 1], "se queda lo último que se supo");
  git("switch", "-q", "feat/y");
  mkdirSync(join(repo, "docs/work/closed"));
  git("mv", "docs/work/y.md", "docs/work/closed/y.md");
  write("docs/work/closed/y.md", doc("yo", "feat/y", "cerrado"));
  commit("cierra");
  job = await survey(repo, [], job);
  assert.deepEqual([job.objective, job.closed], ["yo.", true]);
  git("switch", "-q", "main"); git("merge", "-q", "feat/y");
  job = await survey(repo, [], job);
  assert.deepEqual([job.objective, job.closed, (await look()).objective], ["yo.", true, "yo."], "también en una sesión nueva");
  git("switch", "-qc", "feat/z");
  write("docs/work/z.md", doc("otro", "feat/z", "activo"));
  assert.deepEqual([(await survey(repo, [], job)).objective, (await survey(repo, [], job)).closed], ["otro.", false]);
  console.log("sesión: cambios sin commit y de toda la rama, con su diff");
} finally {
  rmSync(area, { recursive: true, force: true });
}
