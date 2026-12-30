// =============================================================================
// [CHECK] REVISAR SOLO LO NUEVO
// Una rama ya revisada se vuelve a revisar desde donde se quedó: el revisor
// recibe lo posterior, lo que quedó abierto y lo pendiente, y el recorrido
// conserva el resto de la rama. Entera, si se pide o si no se puede comparar.
// =============================================================================
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { review, type ReviewOptions } from "../previewer/src/engine.ts";
import { ReviewStore } from "../previewer/src/store.ts";

for (const name of ["N_EIN_AUTHOR_MODEL", "CLAUDECODE"]) delete process.env[name];
const area = mkdtempSync(join(tmpdir(), "nein-previewer-followup-")), repo = join(area, "p");
process.env.N_EIN_HOME = join(area, "home");
mkdirSync(repo);
const git = (...args: string[]): string => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const commit = (text: string, files: Record<string, string>): string => {
  for (const [path, content] of Object.entries(files)) writeFileSync(join(repo, path), content);
  git("add", "-A"); git("commit", "-qm", text);
  return git("rev-parse", "HEAD");
};
const store = new ReviewStore(join(area, "previewer.db"));
const step = (title: string, ...files: string[]) => ({ title, plain: `${title}.`, why: "", files });
type Said = { tour?: ReturnType<typeof step>[]; findings?: object[]; gaps?: string[] };

async function look(said: Said = {}, options: Partial<ReviewOptions> = {}) {
  let prompt = "";
  const outcome = await review({
    packageRoot: resolve("."), cwd: repo, store, model: "test/reviewer", log: () => {}, sandbox: { kind: "none", wrap: () => { throw new Error("no ejecuta"); } },
    runner: async (request) => {
      prompt = request.prompt;
      return { text: `\`\`\`json\n${JSON.stringify({ summary: "x", tour: [], findings: [], gaps: [], ...said })}\n\`\`\``, usage: { input: 0, output: 0, cacheRead: 0, usd: 0 }, error: null };
    }, ...options,
  });
  return { ...outcome, prompt, tour: outcome.run.tour.map(({ title, files, earlier }) => [title, files.join(" "), earlier === true]) };
}

try {
  git("init", "-q", "-b", "main");
  commit("base", { "base.txt": "base\n" });
  git("switch", "-qc", "feat/x");
  const one = commit("feat: primero", { "a.txt": "PRIMERO_A\n", "b.txt": "PRIMERO_B\n" });

  // [FLOW] La primera vez se revisa la rama entera
  const first = await look({ tour: [step("La A", "a.txt"), step("La B", "b.txt")], gaps: ["falta probar en Linux"],
    findings: [{ kind: "bug", severity: "high", title: "Falla la A", plain: "x", condition: "siempre", consequence: "falta", citations: [`a.txt@${one}:L1`], verification: "" }] });
  assert.equal(first.run.since, null);
  assert.doesNotMatch(first.prompt, /follow-up/i);

  // [FLOW] Una revisión que no acabó no cuenta como revisada
  const two = commit("fix: la A", { "a.txt": "ARREGLO_A\n", "c.txt": "NUEVO_C\n" });
  const failed = await look({}, { runner: async () => { throw new Error("caída"); } });
  assert.deepEqual([failed.run.status, failed.run.since], ["failed", one]);

  // [FLOW] Después de un arreglo, el revisor recibe lo nuevo, lo abierto y lo que quedó pendiente
  const second = await look({ tour: [step("El arreglo", "a.txt", "c.txt")] });
  assert.equal(second.run.since, one);
  assert.match(second.prompt, new RegExp(`follow-up review[^]*${one}`));
  assert.match(second.prompt, /\+ARREGLO_A[^]*\+NUEVO_C/);
  assert.doesNotMatch(second.prompt, /\+PRIMERO_B/, "lo ya revisado no vuelve a ir en el diff");
  assert.match(second.prompt, /^P1\. Falla la A$/m);
  assert.match(second.prompt, /falta probar en Linux/);
  assert.match(second.prompt, /feat: primero/, "los commits de antes siguen diciendo la intención");
  assert.deepEqual(second.tour, [["El arreglo", "a.txt c.txt", false], ["La B", "b.txt", true]], "lo nuevo delante y el resto de la rama detrás");

  // [FLOW] La siguiente parte de esta, y el recorrido no pierde nada de la rama
  commit("más", { "d.txt": "OTRO_D\n" });
  const third = await look();
  assert.equal(third.run.since, two);
  assert.deepEqual(third.tour, [["Archivos sin explicar", "d.txt", false], ["El arreglo", "a.txt c.txt", true], ["La B", "b.txt", true]]);

  // [FLOW] Entera si se pide, y si se repiten los mismos commits: no hay nada nuevo que mirar
  const four = commit("y más", { "e.txt": "E\n" });
  const whole = await look({}, { full: true });
  assert.equal(whole.run.since, null);
  assert.match(whole.prompt, /\+PRIMERO_B/);
  assert.ok(whole.tour.every(([, , earlier]) => !earlier));
  assert.equal((await look()).run.since, null);

  // [DATA] Un archivo que la rama deja como estaba en la base ya no sale entre lo revisado antes
  git("rm", "-q", "b.txt"); git("commit", "-qm", "quita la B");
  const removed = await look();
  assert.deepEqual([removed.run.since, removed.tour.filter(([, files]) => String(files).split(" ").includes("b.txt")).map(([, , earlier]) => earlier)], [four, [false]]);

  // [FLOW] Con la historia reescrita se busca una revisión que siga dentro de la rama; con otra base, entera
  git("commit", "-q", "--amend", "-m", "quita la B, dicho de otra manera");
  assert.equal((await look()).run.since, four, "lo último revisado ya no está en la rama; lo anterior, sí");
  git("switch", "-q", "main"); commit("main avanza", { "otro.txt": "otro\n" });
  git("switch", "-q", "feat/x"); git("merge", "-q", "--no-edit", "main");
  assert.equal((await look()).run.since, null, "lo que se trajo de main no se revisa como propio");
  console.log("previewer followup: lo nuevo, lo abierto y el resto de la rama OK");
} finally {
  store.close();
  rmSync(area, { recursive: true, force: true });
}
