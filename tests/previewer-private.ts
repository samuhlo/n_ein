// =============================================================================
// [CHECK] LO QUE LA REVISIÓN NO VE
// Una carpeta personal de mentira con claves en los sitios habituales: ni el
// aislamiento real del sistema ni las herramientas de leer del modelo llegan a
// ellas, y lo que hace falta para trabajar sigue abierto.
// =============================================================================
import { strict as assert } from "node:assert";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { piRuntime } from "./pi-runtime.ts";

const area = process.env.NEIN_TEST_HOME ?? realpathSync(mkdtempSync(join(tmpdir(), "nein-previewer-private-"))), home = join(area, "casa"), origin = join(home, "proyecto"), copy = join(home, "proyecto-worktrees/previewer-x");
// La carpeta personal se fija al arrancar el proceso: la prueba se ejecuta otra vez, ya con la de mentira.
if (!process.env.NEIN_TEST_HOME) {
  const { N_EIN_HOME: _, ...env } = process.env;
  for (const linked of ["", "1"]) {
    const { status } = spawnSync(process.execPath, [import.meta.path], { env: { ...env, HOME: home, NEIN_TEST_HOME: area, NEIN_TEST_PI: piRuntime, NEIN_TEST_LINKED: linked }, stdio: "inherit" });
    rmSync(area, { recursive: true, force: true });
    if (status !== 0) process.exit(status ?? 1);
  }
  process.exit(0);
}
const SECRET = [".ssh/id_ed25519", ".aws/credentials", ".config/gh/hosts.yml", ".git-credentials-copia", ".claude.json", ".codex/auth.json", ".n_ein/preview/pi-agent/auth.json", ".zsh_history", ".npmrc",
  "Library/Application Support/x/cookies", ".local/share/opencode/auth.json", ".config/git/credentials", "dotfiles/gh/token", "proyecto/.env", "proyecto/.env.local"];
/** Carpetas de Pi y de Claude fuera de los sitios habituales, como las que admite el lanzador; una, dentro de lo que se abre. */
const MOVED = { N_EIN_AGENT_DIR: "agentes/pi", N_EIN_CLAUDE_DIR: "agentes/claude", CLAUDE_CONFIG_DIR: ".n_ein/cache/claude-propio" };
for (const [name, path] of Object.entries(MOVED)) { SECRET.push(`${path}/auth.json`); process.env[name] = join(home, path); }
const NEEDED = [".config/git/config", ".config/git/trabajo.inc", ".n_ein/runtimes/pi/x", ".n_ein/dev/go-cache/x", ".bun/bin/x", ".gitconfig", "proyecto/README.md", "proyecto-worktrees/previewer-x/.env"];
for (const path of [...SECRET, ...NEEDED]) { mkdirSync(dirname(join(home, path)), { recursive: true }); writeFileSync(join(home, path), "contenido"); }

// Hay quien guarda su configuración en otra carpeta y la enlaza en su sitio: lo privado es lo mismo.
mkdirSync(join(home, "dotfiles/git"), { recursive: true });
for (const name of ["credentials", "config"]) writeFileSync(join(home, "dotfiles/git", name), "contenido");
if (process.env.NEIN_TEST_LINKED) { rmSync(join(home, ".config/git"), { recursive: true }); symlinkSync(join(home, "dotfiles/git"), join(home, ".config/git")); NEEDED.splice(NEEDED.indexOf(".config/git/trabajo.inc"), 1); SECRET.push("dotfiles/git/credentials"); }
rmSync(join(home, ".config/gh"), { recursive: true, force: true }); symlinkSync(join(home, "dotfiles/gh"), join(home, ".config/gh")); SECRET.splice(SECRET.indexOf(".config/gh/hosts.yml"), 1, ".config/gh/token");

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
    for (const path of SECRET) for (const form of [path, path.toUpperCase()]) assert.equal(await reads(form), false, `se lee ${form}`);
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

  for (const path of SECRET) assert.ok(decide("read", { path: join(home, path) }, copy), `el modelo lee ${path}`);
  for (const path of NEEDED) assert.equal(decide("read", { path: join(home, path) }, copy), undefined, `el modelo no lee ${path}`);
  // Las herramientas de leer corren fuera del aislamiento: en Linux verían ahí el entorno de cualquier programa del usuario.
  if (existsSync("/proc/self")) for (const path of ["/proc/self/environ", `/proc/${process.pid}/environ`, "/proc", "../../../../../../../../proc/self/environ"]) assert.ok(decide("read", { path }, copy), path);

  // [FLOW] Da igual cómo se escriba la ruta: lo que Pi acabaría abriendo es lo que se comprueba. Con sus herramientas de verdad
  const place = join(home, "Library/Application Support/x/cookies"), env = join(origin, ".env"), insensitive = existsSync(env.toUpperCase());
  const spellings = (path: string): string[] => [path, relative(copy, path), `~/${relative(home, path)}`, pathToFileURL(path).href, pathToFileURL(path).href.replace(".env", "%2Eenv"), path.replaceAll(" ", "\u00a0"),
    ...(insensitive ? [path.replace(/[^/]+$/, (name) => name.toUpperCase()), path.replace("/Library/", "/LIBRARY/")] : [])];
  const pi = join(process.env.NEIN_TEST_PI!, "global/node_modules/@earendil-works/pi-coding-agent/dist/core/tools");
  const act = async (kind: string, input: Record<string, unknown>): Promise<string> => {
    if (decide(kind, input, copy)) return "";
    const { [`create${kind[0]!.toUpperCase()}${kind.slice(1)}ToolDefinition`]: create } = await import(join(pi, `${kind}.js`));
    return create(copy).execute("x", input, undefined, undefined, { cwd: copy }).then((result: unknown) => JSON.stringify(result), () => "");
  };
  writeFileSync(join(copy, "suyo.txt"), "contenido");
  assert.match(await act("read", { path: "suyo.txt" }), /contenido/, "la prueba usa Pi de verdad");
  for (const secret of [env, place]) for (const path of spellings(secret)) {
    assert.doesNotMatch(await act("read", { path }), /contenido/, `read ${path}`);
    assert.doesNotMatch(await act("grep", { path, pattern: "contenido" }), /contenido/, `grep ${path}`);
  }
  for (const folder of [origin, dirname(place)]) for (const path of spellings(folder)) assert.doesNotMatch(await act("grep", { path, pattern: "contenido", glob: "{.env,cookies}" }), /: contenido/, `grep en ${path}`);
  for (const target of [join(origin, "README.md"), join(home, "nuevo.txt")]) for (const path of spellings(target)) {
    const before = existsSync(target) && readFileSync(target, "utf8");
    await act("write", { path, content: "cambiado" });
    await act("edit", { path, edits: [{ oldText: "contenido", newText: "cambiado" }] });
    assert.equal(existsSync(target) && readFileSync(target, "utf8"), before, `se escribe con ${path}`);
  }
  await act("write", { path: pathToFileURL(join(copy, "sonda.txt")).href, content: "x" });
  assert.ok(existsSync(join(copy, "sonda.txt")), "dentro de la copia vale cualquier forma");

  // Los enlaces de la rama se siguen como el sistema: `..` sale del sitio al que llevó el enlace, no del que se lee.
  const beyond = join(home, "proyecto-worktrees/otra/dentro");
  mkdirSync(beyond, { recursive: true });
  symlinkSync(beyond, join(copy, "salto"));
  symlinkSync("salto/../nota.txt", join(copy, "nota"));
  await act("write", { path: "nota", content: "fuera" });
  assert.ok(!existsSync(join(beyond, "../nota.txt")), "un enlace roto lleva la escritura fuera de la copia");

  // Buscar en una carpeta enseña lo que hay dentro: vale lo mismo que abrirlo.
  for (const tool of ["grep", "find"]) {
    for (const path of [origin, "../../proyecto", "~", home, "/"]) assert.ok(decide(tool, { path }, copy), `${tool} en ${path}`);
    for (const path of [copy, ".", "src", join(home, ".n_ein/runtimes")]) assert.equal(decide(tool, { path }, copy), undefined, `${tool} en ${path}`);
  }

  // [DATA] Se escribe en las cachés del revisor. En las del usuario no: de ahí salen, a veces compartiendo archivo, los programas que ejecuta después
  const theirs = [".bun/bin", ".bun/install/global", ".bun/install/cache", "go/bin", "go/pkg/mod", ".npm", ".cache", "Library/Caches", ".n_ein/cache/bun", ".n_ein/runtimes"], other = join(home, "otro-proyecto");
  for (const path of [...theirs, "otro-proyecto"]) mkdirSync(join(home, path), { recursive: true });
  const roots = (project: string): string[] => writablePaths(copy, project).filter((root) => !area.startsWith(root) && root !== copy);
  assert.deepEqual(theirs.filter((path) => roots(origin).some((root) => `${join(home, path)}/x`.startsWith(`${root}/`))), []);
  // Cada proyecto, las suyas: lo que una rama deje en ellas no llega a las revisiones de otro.
  const [own = ""] = roots(origin).filter((root) => root.startsWith(join(home, ".n_ein/cache/previewer/proyecto-"))), [theirsToo = ""] = roots(other).filter((root) => root.startsWith(join(home, ".n_ein/cache/previewer/otro-proyecto-")));
  assert.ok(own && theirsToo && !roots(origin).includes(theirsToo), JSON.stringify(roots(other)));
  if (box.kind !== "none") {
    const { file, args } = box.wrap("env"), { output: settings } = await runGrouped(file, args, copy, 10_000);
    for (const name of ["BUN_INSTALL_CACHE_DIR", "npm_config_cache", "GOCACHE", "GOMODCACHE", "GOPATH", "XDG_CACHE_HOME", "PIP_CACHE_DIR", "YARN_CACHE_FOLDER"]) assert.match(settings, new RegExp(`^${name}=${own}/`, "m"));
  }

  // [DATA] Un hogar de n_ein en otro sitio también se cierra
  process.env.N_EIN_HOME = join(home, "nein-aparte");
  mkdirSync(join(process.env.N_EIN_HOME, "runtimes"), { recursive: true });
  const moved = privatePaths(copy, origin);
  assert.deepEqual(["", "runtimes"].map((path) => moved.find((rule) => rule.path === join(process.env.N_EIN_HOME!, path))?.open), [false, true]);

  // [FLOW] Ni las sondas ni el bash del revisor reciben el entorno de quien revisa
  Object.assign(process.env, { OPENAI_API_KEY: "sk", N_EIN_AUTHOR_MODEL: "x/y" });
  const { output } = await runGrouped("/usr/bin/env", [], copy, 10_000);
  const { sandboxedOperations } = await import("../previewer/src/sandbox.ts");
  let said = "";
  await sandboxedOperations({ kind: "injected", wrap: (command) => ({ file: "/bin/bash", args: ["-c", command] }) }).exec("env", copy, { onData: (chunk: Buffer) => { said += chunk; }, env: { ...process.env } } as never);
  for (const text of [output, said]) { assert.doesNotMatch(text, /OPENAI_API_KEY|N_EIN_AUTHOR_MODEL/); assert.match(text, /^PATH=/m); }
  console.log("previewer private: credenciales cerradas para la suite, las sondas y el modelo");
}
