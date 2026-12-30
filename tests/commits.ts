// =============================================================================
// [CHECK] LO QUE SE DICE AL HACER COMMIT
// Repositorios reales: qué orden hace un commit y dónde, cuándo se rechaza uno
// con marcas de conflicto y cuánto lleva la rama. Al final, Pi de verdad.
// =============================================================================
import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { branchSize, commitsIn, leftovers } from "../pi-package/extensions/commits-core.ts";
import { piBinary } from "./pi-runtime.ts";

const area = realpathSync(mkdtempSync(join(tmpdir(), "nein-commits-")));
process.env.N_EIN_HOME = join(area, "home");
let made = 0;
function repository() {
  const dir = join(area, `p${++made}`);
  mkdirSync(dir);
  const git = (...args: string[]): string => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const write = (path: string, content: string): void => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), content); };
  git("init", "-q", "-b", "main"); git("config", "user.name", "t"); git("config", "user.email", "t@t"); git("config", "commit.gpgsign", "false");
  write("a.ts", "uno\ndos\n"); git("add", "."); git("commit", "-qm", "base");
  return { dir, git, write };
}
const CONFLICT = "uno\n<<<<<<< HEAD\nmío\n=======\nsuyo\n>>>>>>> otra\n";
const lines = (count: number): string => Array.from({ length: count }, (_, index) => `línea ${index}\n`).join("");

try {
  // [DATA] Qué órdenes hacen un commit, dónde, y si meten en él algo que aún no está en el índice
  const found = (command: string) => commitsIn(command, "/p").map(({ dir, wide, edited }) => [dir, wide, edited].join(" "));
  for (const [command, ...want] of [
    ["git commit -m x", "/p false false"], ["git commit -qam x", "/p true false"], ["git commit -ma", "/p false false"], ["git commit --all -m x", "/p true false"], ["git commit -m x -- a.ts", "/p true false"],
    ["git add -A && git commit -m 'git commit -a'", "/p true false"], ["cd sub && git commit -m x", "/p/sub false false"], ["git -C ../q -c a=b commit -m x", "/q false false"],
    ["git status; git diff && git commit -m x", "/p false false"], ["python3 arregla.py && git commit -am x", "/p true true"], ["git commit -m x && bun test", "/p false false"],
    ["git add a.ts && git rebase --continue", "/p true false"], ["git merge --continue", "/p false false"], ["git rebase main"], ["git commit --dry-run -m x"], ["git log --grep commit"], ["echo git commit"], ["git show commit"],
  ] as const) assert.deepEqual(found(command!), want, command);

  // [FLOW] Las marcas que entrarían en el commit se nombran; las que ya estaban, las sueltas y las de otros ficheros, no
  {
    const { dir, git, write } = repository();
    assert.deepEqual(leftovers(dir, true), []);
    write("a.ts", CONFLICT); write("nuevo ñ.ts", CONFLICT);
    assert.deepEqual(leftovers(dir, false), [], "aún no está en el índice");
    assert.deepEqual(leftovers(dir, true).sort(), ["a.ts:2", "nuevo ñ.ts:2"]);
    git("add", "a.ts");
    assert.deepEqual(leftovers(dir, false), ["a.ts:2"]);
    git("commit", "-qm", "con marcas");
    assert.deepEqual(leftovers(dir, false, "HEAD"), ["a.ts:2"], "también en un commit ya hecho");
    write("a.ts", `${CONFLICT}tres\n`);
    git("add", "a.ts");
    assert.deepEqual(leftovers(dir, false), [], "ya estaban en la rama");
    write("titulo.md", "Título\n=======\n\ntexto\n"); write("cita.md", ">>>>>>> una cita\n"); git("add", ".");
    assert.deepEqual(leftovers(dir, false), ["nuevo ñ.ts:2"], "un título subrayado o una cita no son un conflicto");
    write(".gitattributes", "*.ts conflict-marker-size=32\n"); git("add", ".");
    assert.deepEqual(leftovers(dir, false), [], "un fichero que las lleva a propósito se declara en .gitattributes");
  }

  // [DATA] Cuánto lleva la rama: desde donde salió, sin documentación ni lockfiles
  {
    const { dir, git, write } = repository();
    assert.equal(branchSize(dir), null, "en la principal no se cuenta");
    git("switch", "-qc", "feat/x");
    assert.equal(branchSize(dir), null, "sin commits propios tampoco");
    write("a.ts", "uno\n"); write("b.ts", lines(10)); write("docs/x.md", lines(500)); write("README.md", lines(50)); write("bun.lock", lines(900)); write("sub/package-lock.json", lines(900));
    git("add", "."); git("commit", "-qm", "x");
    assert.deepEqual(branchSize(dir), { base: "main", lines: 11, files: 2 });
    write("c.ts", lines(5)); git("add", "."); git("commit", "-qm", "y");
    assert.deepEqual([branchSize(dir)?.lines, branchSize(dir, "HEAD~1")?.lines], [16, 11]);
    git("update-ref", "refs/remotes/origin/main", "HEAD~1");
    assert.equal(branchSize(dir)?.lines, 5, "con main local atrasada vale la más cercana");
    assert.equal(branchSize(area), null, "fuera de Git no falla");
  }

  // [FLOW] Pi de verdad: el commit con marcas no se hace, y el que se hace dice cuánto lleva la rama
  const run = (dir: string, command: string): { output: string; error: boolean } => {
    const result = spawnSync(piBinary, ["--mode", "json", "-p", "--no-session", "--no-extensions", "--no-skills", "--no-themes", "--no-prompt-templates", "--no-context-files",
      "-e", resolve("pi-package/extensions/commits.ts"), "-e", resolve("tests/fixtures/guard-provider.ts"), "--model", "guard-test/model", "--thinking", "off", "run it"],
      { cwd: dir, encoding: "utf8", timeout: 20_000, env: { ...process.env, PI_CODING_AGENT_DIR: join(area, "agent"), PI_OFFLINE: "1", PI_SKIP_VERSION_CHECK: "1", N_EIN_TEST_COMMAND: command } });
    const end = result.stdout.split("\n").filter((line) => line.includes('"tool_execution_end"')).map((line) => JSON.parse(line))[0];
    assert.ok(end, result.stderr + result.stdout.slice(-1500));
    return { output: end.result.content.map((block: { text?: string }) => block.text ?? "").join("\n"), error: end.isError };
  };
  {
    const { dir, git, write } = repository();
    git("switch", "-qc", "feat/x");
    write("a.ts", CONFLICT);
    const refused = run(dir, "git add -A && git commit -qm x");
    assert.ok(refused.error); assert.match(refused.output, /Not committed[^]*a\.ts:2/);
    assert.equal(git("rev-list", "--count", "main..HEAD"), "0");
    // Lo que va antes en la misma orden puede haberlas quitado: se mira el commit ya hecho.
    assert.doesNotMatch(run(dir, "printf 'uno\\ntres\\n' > a.ts; git commit -qam x").output, /\[n_ein\]/, "un commit normal no dice nada");
    write("b.ts", CONFLICT);
    assert.match(run(dir, "true; git add -A; git commit -qm x").output, /conflict markers[^]*b\.ts:2/i, "y si seguían ahí, se dice");
    write("b.ts", lines(700));
    assert.doesNotMatch(run(dir, "git add -A && git commit -qm x").output, /\[n_ein\]/);
    write("b.ts", lines(800));
    assert.match(run(dir, "git commit -qam x").output, /just passed 777 changed lines \(802 in 2 files since main/);
    write("b.ts", lines(900));
    assert.doesNotMatch(run(dir, "git commit -qam x").output, /\[n_ein\]/, "se avisa una vez, al pasar");
  }

  // [FLOW] El límite se cambia y se apaga hablando con Pi, y se conserva
  {
    const { dir, git, write } = repository();
    git("switch", "-qc", "feat/x");
    const told = (text: string): string => {
      const result = spawnSync(piBinary, ["--mode", "rpc", "--no-session", "--no-extensions", "--no-skills", "--no-themes", "--no-prompt-templates", "--no-context-files", "-e", resolve("pi-package/extensions/commits.ts"), "-e", resolve("tests/fixtures/guard-provider.ts"), "--model", "guard-test/model", "--thinking", "off"],
        { cwd: dir, encoding: "utf8", timeout: 20_000, input: `${JSON.stringify({ type: "prompt", message: text })}\n`, env: { ...process.env, PI_CODING_AGENT_DIR: join(area, "agent"), PI_OFFLINE: "1", PI_SKIP_VERSION_CHECK: "1" } });
      return result.stdout.split("\n").filter((line) => line.includes('"method":"notify"')).map((line) => String(JSON.parse(line).message)).join("\n");
    };
    assert.match(told("/limite"), /pasa de 777 líneas/);
    assert.match(told("/limite mucho"), /escribe un número/);
    assert.match(told("/limite 20"), /pasa de 20 líneas/);
    write("b.ts", lines(30));
    assert.match(run(dir, "git add -A && git commit -qm x").output, /just passed 20 changed lines/);
    assert.match(told("/limite no"), /apagado/);
    assert.match(told("/limite"), /apagado/);
    git("switch", "-qc", "feat/y", "main"); write("c.ts", lines(2_000));
    assert.doesNotMatch(run(dir, "git add -A && git commit -qm x").output, /\[n_ein\]/);
  }
  console.log("commits: marcas de conflicto y tamaño de la rama OK");
} finally {
  rmSync(area, { recursive: true, force: true });
}
