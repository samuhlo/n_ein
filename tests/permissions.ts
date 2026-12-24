import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { available, decide, modeNamed, nextMode, type Mode } from "../pi-package/extensions/permission-core.ts";
import { readOnly } from "../pi-package/extensions/read-commands.ts";

// Un proyecto fuera del temporal que declara la guarda, con un enlace que sale de él.
const area = realpathSync(mkdtempSync(join(tmpdir(), "modos-")));
const cwd = join(area, "proyecto"), scratch = [join(area, "tmp")];
for (const dir of ["src", ".git", "docs"]) mkdirSync(join(cwd, dir), { recursive: true });
mkdirSync(scratch[0]!);
mkdirSync(join(area, "fuera"));
writeFileSync(join(cwd, "src/a.ts"), "");
symlinkSync(join(area, "fuera"), join(cwd, "enlace"));
symlinkSync(join(cwd, ".git"), join(cwd, "disfraz"));

const MODES = ["manual", "edits", "plan", "auto", "bypass", "dontAsk"] as const satisfies readonly Mode[];
const row = (tool: string, input: Record<string, unknown>, ...expected: string[]): void => {
  const got = MODES.map((mode) => decide(mode, { tool, input }, { cwd, scratch, home: homedir() }).kind);
  assert.deepEqual(got, expected, `${tool} ${JSON.stringify(input)} · ${MODES.join(" ")}`);
};
const bash = (command: string, ...expected: string[]): void => row("bash", { command }, ...expected);

// La tabla de Claude Code:                    manual  edits   plan      auto      bypass  dontAsk
bash("git status && ls -la src",              "pass", "pass", "pass",   "pass",   "pass", "pass");
bash("bun test",                              "ask",  "ask",  "review", "pass",   "pass", "deny");
bash("mkdir -p src/nuevo && mv src/a.ts src/nuevo/", "ask", "pass", "review", "pass", "pass", "deny");
bash("cp src/a.ts ../fuera/",                 "ask",  "ask",  "review", "pass",   "pass", "deny");
bash("rm src/a.ts",                           "ask",  "pass", "review", "pass",   "pass", "deny");
bash("touch .git/hooks/pre-commit",           "ask",  "ask",  "review", "pass",   "pass", "deny");
bash("cp src/a.ts disfraz/x",                 "ask",  "ask",  "review", "pass",   "pass", "deny");
bash("cp src/a.ts enlace/x",                  "ask",  "ask",  "review", "pass",   "pass", "deny");
bash("cd .. && rm src/a.ts",                  "ask",  "ask",  "review", "pass",   "pass", "deny");
bash("sed -i '' 's/a/b/' src/a.ts",           "ask",  "pass", "review", "pass",   "pass", "deny");
bash("cp src/a.ts .ENVRC",                    "ask",  "ask",  "review", "pass",   "pass", "deny");
bash("mv .git otra",                          "ask",  "ask",  "review", "pass",   "pass", "deny");
bash("cp --target-directory=/etc src/a.ts",   "ask",  "ask",  "review", "pass",   "pass", "deny");
bash("sed -n 's/a/b/w fuera.txt' src/a.ts",   "ask",  "ask",  "review", "pass",   "pass", "deny");
bash("sed -i '' 's|a|b|e' src/a.ts",           "ask",  "ask",  "review", "pass",   "pass", "deny");
bash("rm -rf src",                            "ask",  "ask",  "review", "review", "pass", "deny");
bash("git push --force",                      "ask",  "ask",  "review", "review", "pass", "deny");
bash("git reset --hard",                      "ask",  "ask",  "review", "review", "pass", "deny");
bash("npm publish",                           "ask",  "ask",  "review", "review", "pass", "deny");
bash("gh pr view 1",                          "ask",  "ask",  "review", "pass",   "pass", "deny");
bash("rm -rf /",                              "ask",  "ask",  "ask",    "ask",    "ask",  "deny");
bash("rm -rf ~",                              "ask",  "ask",  "ask",    "ask",    "ask",  "deny");
bash("",                                      "pass", "pass", "pass",   "pass",   "pass", "pass");
row("nein_job", { action: "start", command: "bun run build" }, "ask", "ask", "review", "pass", "pass", "deny");
row("nein_job", { action: "list" },           "pass", "pass", "pass",   "pass",   "pass", "pass");
row("edit", { path: "src/a.ts" },             "ask",  "pass", "deny",   "pass",   "pass", "deny");
row("write", { path: join(scratch[0]!, "nota.md") }, "ask", "pass", "pass", "pass", "pass", "deny");
row("write", { path: "../fuera/b.ts" },       "ask",  "ask",  "deny",   "pass",   "pass", "deny");
row("write", { path: "enlace/b.ts" },         "ask",  "ask",  "deny",   "pass",   "pass", "deny");
row("edit", { path: ".git/config" },          "ask",  "ask",  "deny",   "review", "pass", "deny");
row("edit", { path: "disfraz/config" },       "ask",  "ask",  "deny",   "review", "pass", "deny");
row("edit", { path: "~/.zshrc" },             "ask",  "ask",  "deny",   "review", "pass", "deny");
row("read", { path: "/etc/hosts" },           "pass", "pass", "pass",   "pass",   "pass", "pass");
row("nein_ask", {},                           "pass", "pass", "pass",   "pass",   "pass", "pass");
row("nein_plan", {},                          "pass", "pass", "pass",   "pass",   "pass", "pass");
row("herramienta_ajena", {},                  "ask",  "ask",  "ask",    "pass",   "pass", "deny");
row("nein_team", {},                          "ask",  "ask",  "deny",   "pass",   "pass", "deny");

// Lo que se deja leer sin preguntar, y lo que parece una lectura y no lo es.
for (const command of [
  "ls", "rg -n 'a > b' src | head -5", "git -C ../otro log --oneline -3", "git diff --stat 2>/dev/null", "cat a.txt 2>&1 | wc -l", "find . -name '*.ts'",
  "git branch -a", "git branch --merged main", "git tag -l 'v*'", "git remote -v", "git stash list", "git config --get user.name", "echo '$(rm x)'", "sort a.txt | uniq -c",
]) assert.ok(readOnly(command), `solo lee: ${command}`);
for (const command of [
  "ls > lista.txt", "echo hola >> a", "find . -delete", "find . -exec rm {} \\;", "sort -o a.txt a.txt", "rg --pre ./x a", "git branch nueva", "git branch -v nueva", "git tag v1", "git stash",
  "git remote add x y", "git config user.name x", "git -c core.pager=./x log", "git diff --output=x", "git diff --ext-diff", "echo $(rm x)", "echo \"$(rm x)\"", "echo `rm x`",
  "cat <(rm x)", "PAGER=./x git log", "ls; rm x", "cat a | sh", "uniq a b", "env ls", "node -e 1", "cat <<E\nx\nE", "git branch -D x", "git fetch", "/tmp/ls", "find . $X", "find *", "sort *", "date 0101", "git ls-remote ext::sh", "echo ${x@P}",
]) assert.ok(!readOnly(command), `no solo lee: ${command}`);

// shift+tab da la vuelta como en Claude Code; saltarse los permisos solo entra si se abrió así.
const turn = (bypass: boolean): Mode[] => { let mode: Mode = "auto"; return available(bypass).map(() => (mode = nextMode(mode, bypass))); };
assert.deepEqual(turn(false), ["manual", "edits", "plan", "auto"]);
assert.deepEqual(turn(true), ["manual", "edits", "plan", "bypass", "auto"]);
assert.equal(nextMode("dontAsk", false), "manual");
assert.deepEqual(["auto", "default", "manual", "acceptEdits", "plan", "bypassPermissions", "dontAsk", "automático", "otro"].map(modeNamed),
  ["auto", "manual", "manual", "edits", "plan", "bypass", "dontAsk", "auto", undefined]);
console.log("permisos: los modos de Claude Code, lecturas y ficheros protegidos");
