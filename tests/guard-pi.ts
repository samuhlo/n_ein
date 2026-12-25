import { strict as assert } from "node:assert";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { piBinary } from "./pi-runtime.ts";

// Pi real sin interfaz: la guarda detiene lo destructivo y deja pasar lo regenerable.
const root = resolve("."),
  area = mkdtempSync(join(tmpdir(), "nein-guard-pi-"));
function run(name: string, command: string, extra: Record<string, string> = {}): string {
  const cwd = join(area, name);
  mkdirSync(join(cwd, "victima"), { recursive: true });
  mkdirSync(join(cwd, "node_modules"), { recursive: true });
  const result = spawnSync(
    piBinary,
    [
      "--mode", "json", "-p", "--no-session", "--no-extensions", "--no-skills", "--no-themes",
      "--no-prompt-templates", "--no-context-files",
      "-e", join(root, "pi-package/extensions/guard.ts"),
      "-e", join(root, "tests/fixtures/guard-provider.ts"),
      "--model", "guard-test/model", "--thinking", "off", "run it",
    ],
    {
      cwd,
      encoding: "utf8",
      timeout: 20_000,
      env: { ...process.env, PI_CODING_AGENT_DIR: join(cwd, "agent"), PI_OFFLINE: "1", PI_SKIP_VERSION_CHECK: "1", N_EIN_TEST_COMMAND: command, ...extra },
    },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes("GUARD_DONE"), result.stderr + result.stdout.slice(-2000));
  return cwd;
}

const stopped = run("destructivo", "rm -rf victima");
assert.ok(existsSync(join(stopped, "victima")), "la guarda debía impedir el borrado");
const allowed = run("regenerable", "rm -rf node_modules");
assert.ok(!existsSync(join(allowed, "node_modules")), "node_modules se regenera: debía borrarse");
// [FLOW] Con la carpeta temporal de la sesión como TMPDIR, el resto del temporal del sistema sigue
// siendo temporal (N_EIN_SYSTEM_TMPDIR) y el proyecto sigue protegido.
const system = join(area, "sistema");
mkdirSync(join(system, "n-ein-pi.sesion"), { recursive: true });
mkdirSync(join(system, "otra-prueba"));
const session = { TMPDIR: join(system, "n-ein-pi.sesion"), N_EIN_SYSTEM_TMPDIR: system };
run("temporal", `rm -rf ${join(system, "otra-prueba")}`, session);
assert.ok(!existsSync(join(system, "otra-prueba")), "el temporal del sistema debía poder borrarse");
const project = run("proyecto-sesion", "rm -rf victima", session);
assert.ok(existsSync(join(project, "victima")), "la guarda debía seguir protegiendo el proyecto");
// [FLOW] Con interfaz, en automático lo marcado lo decide el modelo de la clase mecánica, sin preguntar.
async function guarded(name: string, opinion: string, ...extra: string[]): Promise<{ cwd: string; out: string }> {
  const cwd = join(area, name);
  mkdirSync(join(cwd, "victima"), { recursive: true });
  writeFileSync(join(cwd, "models.json"), JSON.stringify({ schema: 1, agents: { mecanico: { model: "guard-test/judge", thinking: "off" } } }));
  const child = spawn(piBinary, [
    "--mode", "rpc", "--no-session", "--no-extensions", "--no-skills", "--no-themes", "--no-prompt-templates", "--no-context-files",
    "-e", join(root, "pi-package/extensions/guard.ts"), "-e", join(root, "tests/fixtures/guard-provider.ts"), "--model", "guard-test/model", "--thinking", "off", ...extra,
  ], { cwd, stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, PI_CODING_AGENT_DIR: join(cwd, "agent"), N_EIN_MODELS_FILE: join(cwd, "models.json"), N_EIN_LANG_FILE: join(cwd, "lang.json"), PI_OFFLINE: "1", PI_SKIP_VERSION_CHECK: "1", N_EIN_TEST_COMMAND: "rm -rf victima", N_EIN_TEST_OPINION: opinion } });
  let out = "", answered = false;
  child.stdout.on("data", (chunk) => {
    out += chunk.toString();
    const request = out.split("\n").filter((line) => line.includes('"method":"select"')).map((line) => JSON.parse(line))[0];
    if (request && !answered) {
      answered = true;
      child.stdin.write(`${JSON.stringify({ type: "extension_ui_response", id: request.id, cancelled: true })}\n`);
    }
    if (out.includes('"type":"agent_settled"')) child.stdin.end();
  });
  const timer = setTimeout(() => child.kill("SIGTERM"), 20_000);
  child.stdin.write(`${JSON.stringify({ type: "prompt", message: "run it" })}\n`);
  await new Promise((done) => child.once("close", done));
  clearTimeout(timer);
  assert.ok(out.includes("GUARD_DONE"), out.slice(-2000));
  return { cwd, out };
}
const approved = await guarded("revisado-si", '{"allow": true, "reason": "ok"}');
assert.ok(!existsSync(join(approved.cwd, "victima")), "lo que aprueba quien revisa se ejecuta");
assert.ok(!approved.out.includes('"method":"select"'), "y no se pregunta");
assert.match(approved.out, /"statusText":"\/\/ AUTOMÁTICO"/);
const refused = await guarded("revisado-no", '{"allow": false, "reason": "It deletes victima."}');
assert.ok(existsSync(join(refused.cwd, "victima")), "lo que bloquea no se ejecuta");
assert.match(refused.out, /Blocked by auto mode: It deletes victima/);
const unclear = await guarded("revisado-mal", "no sé");
assert.ok(existsSync(join(unclear.cwd, "victima")) && unclear.out.includes("Comando destructivo"), "sin una opinión clara se pregunta");
const byHand = await guarded("manual", '{"allow": true, "reason": "ok"}', "--permission-mode", "manual");
assert.ok(existsSync(join(byHand.cwd, "victima")) && byHand.out.includes("Comando destructivo"), "en manual no decide el modelo");
const open = await guarded("sin-permisos", '{"allow": false, "reason": ""}', "--dangerously-skip-permissions");
assert.ok(!existsSync(join(open.cwd, "victima")) && !open.out.includes('"method":"select"'), "sin permisos no pregunta ni revisa");
console.log("guard Pi: automático revisa con el modelo de la tabla; sin interfaz se detiene rm -rf del proyecto y pasa node_modules y el temporal del sistema");
