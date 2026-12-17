import { strict as assert } from "node:assert";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { mkdirSync, mkdtempSync, symlinkSync } from "node:fs";
import { dangerous } from "../pi-package/extensions/guard-core.ts";
import { Jobs, ownJobs, stopSessionJobs } from "../pi-package/extensions/jobs-core.ts";

const cwd = "/repo/app";
const scratch = [tmpdir(), "/tmp"];
const check = (command: string) => dangerous(command, { cwd, scratch, home: homedir() });
const asks = (command: string, kind: string) => {
  const found = check(command);
  assert.ok(found, `debería pedir confirmación: ${command}`);
  assert.equal(found.kind, kind, command);
  assert.ok(found.reason.length > 0 && found.label.length > 0, command);
};
const passes = (command: string) => assert.equal(check(command), undefined, `no debería parar: ${command}`);

// Historia publicada y ramas.
asks("git push --force origin main", "git");
asks("git push -f", "git");
asks("git push -uf origin feat", "git");
asks("git push --force-with-lease origin feat", "git");
asks("git push origin +feat", "git");
asks("git push origin --delete feat", "git");
asks("git push origin :feat", "git");
asks("git -C ../otro push --force", "git");
asks("git reset --hard HEAD~1", "git");
asks("git clean -fd", "git");
asks("git clean --force -x", "git");
asks("git branch -D vieja", "git");
asks("git branch -d vieja", "git");
asks("git branch --delete vieja", "git");
asks("git checkout -- src/app.ts", "git");
asks("git checkout .", "git");
asks("git restore src/app.ts", "git");
asks("git stash drop", "git");
asks("git stash clear", "git");
asks("git filter-branch --tree-filter 'rm x' HEAD", "git");
asks("git switch -f main", "git");
asks("git switch --discard-changes main", "git");
asks("git switch -C main origin/main", "git");
asks("cd /repo && git reset --hard", "git");
asks("bun test && git push --force", "git");
asks("FOO=1 sudo git reset --hard", "git");
asks("echo $(git reset --hard)", "git");

passes("git push origin feat");
passes("git push -u origin feat");
passes("git reset --soft HEAD~1");
passes("git reset HEAD file.ts");
passes("git clean -n");
passes("git clean -nd");
passes("git branch -vv");
passes("git branch nueva");
passes("git checkout -b nueva");
passes("git checkout main");
passes("git switch main");
passes("git switch -c nueva");
passes("git restore --staged src/app.ts");
passes("git stash");
passes("git stash pop");
passes("git status --short");
passes("git log --format='%h reset --hard'");

// Borrado recursivo: el temporal y lo que se regenera dentro del proyecto pasan.
asks("rm -rf src", "archivos");
asks("rm -r ../otro", "archivos");
asks("rm -rf /", "archivos");
asks("rm -rf ~", "archivos");
asks(`rm -rf ${homedir()}/proyectos`, "archivos");
asks("rm -rf .", "archivos");
asks("rm -rf *", "archivos");
asks('rm -rf "$DESTINO"', "archivos");
asks("rm -rf ../otro/node_modules", "archivos");
asks("find . -name '*.log' | xargs rm -rf", "archivos");
asks("rm --recursive --force docs", "archivos");
asks('rm -rf "$TMPDIR/../../etc"', "archivos");
passes(`rm -rf ${join(tmpdir(), "n-ein-test")}`);
passes("rm -rf /tmp/n-ein-x");
passes('rm -rf "$TMPDIR/n-ein-x"');
passes("rm -rf node_modules dist");
passes("rm -rf ./coverage");
passes("rm -f archivo.txt");
passes("rm archivo.txt");

// Un proyecto dentro del temporal: el temporal no vuelve seguro el propio proyecto.
const inScratch = { cwd: join(tmpdir(), "proyecto"), scratch, home: homedir() };
assert.equal(dangerous("rm -rf victima", inScratch)?.kind, "archivos");
assert.equal(dangerous("rm -rf .", inScratch)?.kind, "archivos");
assert.equal(dangerous("rm -rf node_modules", inScratch), undefined);
assert.equal(dangerous("rm -rf ../otro-temporal", inScratch), undefined);

// Datos.
asks('psql "$DATABASE_URL" -c "DROP TABLE users"', "datos");
asks("sqlite3 app.db 'truncate table pedidos'", "datos");
asks('mysql -e "DELETE FROM pedidos;"', "datos");
asks("psql <<SQL\nDROP SCHEMA public CASCADE;\nSQL", "datos");
asks("dropdb produccion", "datos");
asks("redis-cli FLUSHALL", "datos");
passes('psql -c "SELECT count(*) FROM users"');
passes('psql -c "DELETE FROM pedidos WHERE id = 3"');

// El texto no es un comando.
passes("echo 'git reset --hard'");
passes('printf "rm -rf /\\n"');
passes("cat <<'EOF' > notas.md\ngit push --force\nrm -rf /\nEOF");
passes('git commit -m "evitar git push --force y rm -rf"');
passes("rg 'DROP TABLE' docs");

// Con interfaz decide el usuario; los procesos en segundo plano pasan por la misma guarda.
const { default: registerGuard } = await import("../pi-package/extensions/guard.ts");
let handler: (event: unknown, ctx: unknown) => Promise<{ block?: boolean; reason?: string } | undefined>;
type Hook = typeof handler;
const hooks = new Map<string, Hook>();
const commands = new Map<string, Hook>();
registerGuard({
  on(name: string, fn: Hook): void { hooks.set(name, fn); },
  registerCommand(name: string, spec: { handler: Hook }): void { commands.set(name, spec.handler); },
  registerShortcut(): void {},
  events: { emit(): void {} },
} as never);
handler = hooks.get("tool_call")!;
const asked: string[] = [];
let status = "";
const project = mkdtempSync(join(tmpdir(), "permisos-"));
mkdirSync(join(project, "dist"));
assert.equal(Bun.spawnSync(["git", "init", "-q"], { cwd: project }).exitCode, 0);
await Bun.write(join(project, "dist/tracked"), "source");
assert.equal(Bun.spawnSync(["git", "add", "-f", "dist/tracked"], { cwd: project }).exitCode, 0);
symlinkSync(project, join(project, "dist/otra"));
const withUI = (answer: boolean | number) => ({
  cwd: project, hasUI: true, isIdle: (): boolean => true,
  sessionManager: { getSessionId: (): string => "test" },
  ui: {
    notify(): void {},
    select: async (title: string, options: string[]): Promise<string | undefined> => {
      asked.push(title);
      return options[Number(answer)];
    },
    setStatus(_key: string, label: string): void { status = label; },
  },
});
assert.equal(await handler!({ toolName: "bash", input: { command: "git reset --hard" } }, withUI(true)), undefined);
assert.match(asked[0]!, /git reset --hard/);
const declined = await handler!({ toolName: "nein_job", input: { action: "start", command: "git push --force" } }, withUI(false));
assert.equal(declined?.block, true);
assert.match(declined!.reason!, /declined/);
assert.equal(await handler!({ toolName: "bash", input: { command: "git status" } }, withUI(false)), undefined);
assert.equal(await handler!({ toolName: "read", input: { path: "x" } }, withUI(false)), undefined);
assert.equal(asked.length, 2);
const bash = (command: string, choice = 0): ReturnType<Hook> => handler({ toolName: "bash", input: { command } }, withUI(choice));
assert.equal(await bash("rm -rf src", 2), undefined);
assert.equal(await bash("rm -rf src"), undefined, "el permiso exacto se conserva");
assert.equal((await bash("rm -rf src2"))?.block, true);
assert.equal((await handler({ toolName: "bash", input: { command: "rm -rf src" } }, { ...withUI(false), cwd }))?.block, true);
assert.equal(await bash("rm -rf dist/old", 3), undefined);
assert.match(status, /automático/);
assert.equal(await bash("rm -rf dist/next"), undefined);
for (const command of ["rm -rf src2", "rm -rf dist", "rm -rf dist/tracked", "rm -rf dist/otra/src", "rm -rf dist/otra/build", "rm -rf dist/../src", "rm -rf dist/*", "rm -rf dist/old; git reset --hard", "dropdb prod", "git push --force"]) {
  assert.equal((await bash(command))?.block, true, command);
}
await hooks.get("session_start")!({}, withUI(false));
assert.equal((await bash("rm -rf dist/next"))?.block, true);
assert.equal((await bash("rm -rf src"))?.block, true);
assert.equal((await bash("rm -rf src", -1))?.block, true, "cancelar no ejecuta");

const selectMode = commands.get("permisos")!;
assert.ok(selectMode, "falta /permisos");
const jobs = new Jobs(join(project, "logs"), async (_cmd, _cwd, { signal }) => {
  if (!signal.aborted) await new Promise<void>((done) => signal.addEventListener("abort", () => done()));
  return { exitCode: null };
}, () => {});
ownJobs("test", jobs);
jobs.start("fixture", project, "trabajo activo", 5);
await selectMode("", withUI(2));
assert.doesNotMatch(status, /solo lectura/);
await stopSessionJobs("test");
await selectMode("", withUI(2));
assert.match(status, /solo lectura/);
for (const toolName of ["edit", "write", "nein_job", "nein_handoff", "nein_team", "powershell", "otra"]) {
  assert.equal((await handler({ toolName, input: {} }, withUI(true)))?.block, true, toolName);
}
for (const command of ["git diff --output=x", "git status; touch x", "git status > x", "git reset --hard", "rm -rf dist", "git diff\necho x"]) {
  assert.equal((await bash(command, 1))?.block, true, command);
}
for (const toolName of ["read", "grep", "codegraph_explore", "nein_ask"]) {
  assert.equal(await handler({ toolName, input: {} }, withUI(false)), undefined);
}
// El git del entorno de quien abrió n_ein, no el de /usr/bin: en macOS ese es un lanzador de Xcode
// que puede tardar o pedir instalar las herramientas de línea de comandos.
const ownGit = join(project, "own bin");
mkdirSync(ownGit);
symlinkSync(Bun.which("git")!, join(ownGit, "git"));
const path = process.env.PATH;
process.env.PATH = `${ownGit}:${path}`;
for (const command of ["git status", "git status --short", "git diff", "git diff --cached", "git diff --stat"]) {
  const input = { command };
  assert.equal(await handler({ toolName: "bash", input }, withUI(false)), undefined);
  assert.match(input.command, /--no-optional-locks/);
  assert.ok(input.command.includes(`'${join(ownGit, "git")}' --no-pager`), input.command);
  assert.equal(Bun.spawnSync(["bash", "-c", input.command], { cwd: project }).exitCode, 0);
}
process.env.PATH = path;
assert.equal(Bun.spawnSync(["git", "config", "filter.custom.clean", "false"], { cwd: project }).exitCode, 0);
assert.equal((await bash("git status"))?.block, true);
await selectMode("", withUI(-1));
assert.match(status, /solo lectura/);
await selectMode("", withUI(1));
assert.equal(await bash("rm -rf dist/next"), undefined);
await selectMode("", withUI(0));
assert.equal((await bash("rm -rf dist/next"))?.block, true);
console.log("guard: permiso exacto, automático local y consultas en solo lectura");
