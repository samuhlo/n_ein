// =============================================================================
// [CHECK] LO QUE LA REVISIÓN NO VE
// Una carpeta personal de mentira con claves en los sitios habituales: ni el
// aislamiento real del sistema ni las herramientas de leer del modelo llegan a
// ellas, y lo que hace falta para trabajar sigue abierto.
// =============================================================================
import { strict as assert } from "node:assert";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const area = process.env.NEIN_TEST_HOME ?? realpathSync(mkdtempSync(join(tmpdir(), "nein-previewer-private-"))), home = join(area, "casa"), origin = join(home, "proyecto"), copy = join(home, "proyecto-worktrees/previewer-x");
// La carpeta personal se fija al arrancar el proceso: la prueba se ejecuta otra vez, ya con la de mentira.
if (!process.env.NEIN_TEST_HOME) {
  const { N_EIN_HOME: _, ...env } = process.env;
  const { status } = spawnSync(process.execPath, [import.meta.path], { env: { ...env, HOME: home, NEIN_TEST_HOME: area }, stdio: "inherit" });
  rmSync(area, { recursive: true, force: true });
  process.exit(status ?? 1);
}
const SECRET = [".ssh/id_ed25519", ".aws/credentials", ".config/gh/hosts.yml", ".git-credentials-copia", ".claude.json", ".codex/auth.json", ".n_ein/preview/pi-agent/auth.json", ".zsh_history", ".npmrc",
  "Library/Application Support/x/cookies", ".local/share/opencode/auth.json", "proyecto/.env", "proyecto/.env.local"];
/** Carpetas de Pi y de Claude fuera de los sitios habituales, como las que admite el lanzador. */
const MOVED = { N_EIN_AGENT_DIR: "agentes/pi", N_EIN_CLAUDE_DIR: "agentes/claude", CLAUDE_CONFIG_DIR: "agentes/otro-claude" };
for (const [name, path] of Object.entries(MOVED)) { SECRET.push(`${path}/auth.json`); process.env[name] = join(home, path); }
const NEEDED = [".config/git/config", ".n_ein/runtimes/pi/x", ".n_ein/dev/go-cache/x", ".bun/bin/x", ".gitconfig", "proyecto/README.md", "proyecto-worktrees/previewer-x/.env"];
for (const path of [...SECRET, ...NEEDED]) { mkdirSync(dirname(join(home, path)), { recursive: true }); writeFileSync(join(home, path), "contenido"); }

const { privatePaths } = await import("../previewer/src/private.ts");
const { sandboxFor, writablePaths } = await import("../previewer/src/sandbox.ts");
const { reviewGuard } = await import("../previewer/src/guard-rules.ts");
const { runGrouped } = await import("../previewer/src/grouped.ts");
{
  // [FLOW] El aislamiento real: lo privado no se lee, lo necesario sí
  const box = sandboxFor(copy, origin);
  const reads = async (path: string): Promise<boolean> => {
    const { file, args } = box.wrap(`grep -q contenido '${join(home, path)}'`);
    return (await runGrouped(file, args, copy, 10_000)).exitCode === 0;
  };
  // Dentro de otro aislamiento (una revisión de esta rama) no se puede anidar: lo dice y sigue.
  // En la CI (N_EIN_REQUIRE_SANDBOX=1) saltárselo sería dar por probado lo que no se ha ejecutado.
  if (box.kind === "none" && process.env.N_EIN_REQUIRE_SANDBOX === "1") assert.fail("aislamiento obligatorio y no utilizable");
  if (box.kind === "none") console.log("[PEND] :: PRIVATE_SANDBOX :: reason: no usable OS sandbox here");
  else {
    for (const path of SECRET) assert.equal(await reads(path), false, `se lee ${path}`);
    for (const path of NEEDED) assert.equal(await reads(path), true, `no se lee ${path}`);
    if (box.kind === "sandbox-exec") {
      // Sin permiso para hablar con el llavero, `security` no puede ni preparar la búsqueda.
      const { file, args } = box.wrap("security find-generic-password -s nein-no-existe");
      assert.match((await runGrouped(file, args, copy, 10_000)).output, /SearchCreateFromAttributes/, "el llavero está cerrado");
    }

    // [FLOW] Las claves de otro programa abierto por la misma persona tampoco se ven
    const other = spawn(process.execPath, ["-e", "console.log(1); await Bun.sleep(30_000)"], { env: { CLAVE_AJENA: "marca-ajena" }, stdio: ["ignore", "pipe", "ignore"] });
    await new Promise((ready) => other.stdout.once("data", ready));
    writeFileSync(join(copy, "mira.ts"), `import { dlopen, FFIType as t, ptr } from "bun:ffi";
      import { readFileSync } from "node:fs";
      let seen = "";
      if (process.platform === "linux") try { seen = readFileSync("/proc/${other.pid}/environ", "latin1"); } catch {}
      else {
        const { symbols } = dlopen("libSystem.dylib", { sysctl: { args: [t.ptr, t.u32, t.ptr, t.ptr, t.ptr, t.u64], returns: t.i32 } });
        const name = new Int32Array([1, 49, ${other.pid}]), size = new BigUint64Array([1048576n]), into = new Uint8Array(1048576);
        if (symbols.sysctl(ptr(name), 3, ptr(into), ptr(size), null, 0n) === 0) seen = Buffer.from(into).toString("latin1");
      }
      console.log(seen.includes("marca-ajena") ? "visto" : "nada");`);
    const look = async (shell: { file: string; args: string[] }): Promise<string> => (await runGrouped(shell.file, shell.args, copy, 10_000)).output;
    assert.equal(await look({ file: process.execPath, args: ["mira.ts"] }), "visto", "sin aislamiento se ve: la prueba mide algo");
    assert.equal(await look(box.wrap(`'${process.execPath}' mira.ts`)), "nada", "el entorno de otro proceso está a la vista");
    other.kill();
  }

  // [FLOW] El modelo tampoco las abre con sus herramientas de leer
  const decide = reviewGuard(copy, origin);
  for (const tool of ["read", "grep", "find", "ls"]) {
    assert.ok(decide(tool, { path: "~/.ssh/id_ed25519" }, copy), `${tool} en .ssh`);
    assert.ok(decide(tool, { path: join(origin, ".env") }, copy));
    assert.equal(decide(tool, { path: ".env" }, copy), undefined, "lo de la copia es lo que se revisa");
    assert.equal(decide(tool, { path: join(home, ".n_ein/runtimes/pi/x") }, copy), undefined);
    assert.equal(decide(tool, {}, copy), undefined);
  }

  // Buscar en una carpeta enseña lo que hay dentro: vale lo mismo que abrirlo.
  for (const tool of ["grep", "find"]) {
    for (const path of [origin, "../../proyecto", "~", home, "/"]) assert.ok(decide(tool, { path }, copy), `${tool} en ${path}`);
    for (const path of [copy, ".", "src", join(home, ".n_ein/runtimes")]) assert.equal(decide(tool, { path }, copy), undefined, `${tool} en ${path}`);
  }

  // [DATA] Se escribe en las cachés de las herramientas, no donde viven los programas que instalan
  for (const path of [".bun/install/cache", ".bun/install/global", "go/bin", "go/pkg/mod"]) mkdirSync(join(home, path), { recursive: true });
  const writes = (path: string): boolean => writablePaths(copy).filter((root) => !area.startsWith(root)).some((root) => join(home, path, "x").startsWith(`${root}/`));
  assert.deepEqual([".bun/bin", ".bun/install/global", "go/bin", ".bun/install/cache", "go/pkg/mod"].filter(writes), [".bun/install/cache", "go/pkg/mod"]);

  // [DATA] Un hogar de n_ein en otro sitio también se cierra
  process.env.N_EIN_HOME = join(home, "nein-aparte");
  mkdirSync(join(process.env.N_EIN_HOME, "runtimes"), { recursive: true });
  const moved = privatePaths(copy, origin);
  assert.ok(moved.closed.includes(process.env.N_EIN_HOME) && moved.open.includes(join(process.env.N_EIN_HOME, "runtimes")));

  // [FLOW] Ni las sondas ni el bash del revisor reciben el entorno de quien revisa
  Object.assign(process.env, { OPENAI_API_KEY: "sk", N_EIN_AUTHOR_MODEL: "x/y" });
  const { output } = await runGrouped("/usr/bin/env", [], copy, 10_000);
  const { sandboxedOperations } = await import("../previewer/src/sandbox.ts");
  let said = "";
  await sandboxedOperations({ kind: "injected", wrap: (command) => ({ file: "/bin/bash", args: ["-c", command] }) }).exec("env", copy, { onData: (chunk: Buffer) => { said += chunk; }, env: { ...process.env } } as never);
  for (const text of [output, said]) { assert.doesNotMatch(text, /OPENAI_API_KEY|N_EIN_AUTHOR_MODEL/); assert.match(text, /^PATH=/m); }
  console.log("previewer private: credenciales cerradas para la suite, las sondas y el modelo");
}
