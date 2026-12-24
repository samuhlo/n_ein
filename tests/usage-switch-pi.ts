import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { piBinary } from "./pi-runtime.ts";

// Pi real en RPC: la cuota corta el turno, el selector ofrece otro perfil y, al elegirlo, la sesión
// continúa en el modelo de ese perfil. models.json no cambia: vale solo para esta sesión.
const root = resolve(".");
const off = (id: string) => ({ model: `switch-test/${id}`, thinking: "off" });
const everyClass = (id: string) => Object.fromEntries(["mecanico", "ordinario", "riesgo", "abierto"].map((clase) => [clase, off(id)]));

async function run(name: string, settings: object, args: string[]): Promise<{ calls: { model: string; last: string }[]; offer: { title: string; options: string[] }; text: string; settings: string }> {
  const area = mkdtempSync(join(tmpdir(), `nein-switch-${name}-`));
  const models = join(area, "models.json");
  const log = join(area, "calls.jsonl");
  writeFileSync(models, JSON.stringify(settings));
  writeFileSync(log, "");
  const child = spawn(
    piBinary,
    [
      "--mode", "rpc", "--no-session", "--no-extensions", "--no-skills", "--no-themes", "--no-prompt-templates", "--no-context-files",
      "-e", join(root, "pi-package/extensions/usage.ts"),
      "-e", join(root, "tests/fixtures/switch-provider.ts"),
      ...args, "--thinking", "off",
    ],
    { cwd: area, env: { ...process.env, PI_CODING_AGENT_DIR: join(area, "agent"), PI_OFFLINE: "1", PI_SKIP_VERSION_CHECK: "1", N_EIN_MODELS_FILE: models, N_EIN_USAGE_FILE: join(area, "usage.json"), N_EIN_TEST_LOG: log }, stdio: ["pipe", "pipe", "pipe"] },
  );
  let text = "", errors = "", offer: { id: string; title: string; options: string[] } | undefined, closing = false;
  child.stdout.on("data", (chunk) => {
    text += chunk.toString();
    const request = text.split("\n").filter((line) => line.includes('"method":"select"')).map((line) => JSON.parse(line))[0];
    if (request && !offer) {
      offer = request;
      const change = request.options.find((option: string) => option.startsWith("Cambiar al perfil «otro»"));
      child.stdin.write(JSON.stringify({ type: "extension_ui_response", id: request.id, ...(change ? { value: change } : { cancelled: true }) }) + "\n");
    }
    // El turno de la continuación acaba: dos finales de turno después del corte.
    if (offer && !closing && text.includes("SWITCH_DONE otro") && text.split('"type":"agent_settled"').length >= 3) {
      closing = true;
      child.stdin.end();
    }
  });
  child.stderr.on("data", (chunk) => (errors += chunk.toString()));
  const timer = setTimeout(() => child.kill("SIGTERM"), 20_000);
  child.stdin.write(JSON.stringify({ type: "prompt", message: "Arregla el cálculo del total" }) + "\n");
  await new Promise((done) => child.once("close", done));
  clearTimeout(timer);
  assert.ok(offer, `${name}: no llegó el selector\n${errors}${text.slice(-2000)}`);
  assert.ok(closing, `${name}: la sesión no continuó en el otro modelo\n${errors}${text.slice(-3000)}`);
  const calls = readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  return { calls, offer, text, settings: readFileSync(models, "utf8") };
}

// Sesión con un modelo fijo: el perfil trae otro principal y la sesión pasa a él.
{
  const settings = { schema: 1, agents: {}, profiles: { otro: { principal: off("otro") } } };
  const { calls, offer, settings: after } = await run("fijo", settings, ["--model", "switch-test/agotado"]);
  assert.match(offer.title, /Límite de uso de Codex alcanzado.*cambio de modelos.*sin caché/);
  assert.match(offer.options[0]!, /^Continuar (?:el \S+ \d+ )?a las /);
  assert.equal(offer.options[1], "Cambiar al perfil «otro» y seguir ahora (otro · off)");
  assert.deepEqual(calls.map((call) => call.model), ["agotado", "otro"]);
  assert.match(calls[1]!.last, /Continúa donde lo dejaste\./);
  assert.equal(after, JSON.stringify(settings), "el perfil activo del canal no cambia");
}

// Sesión con nein/auto: el encargo sigue en su clase, con la tabla del perfil.
{
  const settings = { schema: 1, agents: everyClass("agotado"), profiles: { otro: everyClass("otro") } };
  const { calls, text, settings: after } = await run("auto", settings, ["-e", join(root, "pi-package/extensions/router.ts"), "--model", "nein/auto"]);
  assert.deepEqual(calls.map((call) => call.model), ["agotado", "otro"]);
  assert.match(calls[1]!.last, /Continúa donde lo dejaste\./);
  assert.match(text, /ordinario → switch-test\/otro \(off\)/, "el enrutador anuncia el modelo nuevo de la misma clase");
  assert.equal(after, JSON.stringify(settings));
}

console.log("usage switch Pi: tras el límite, la sesión continúa en el perfil elegido, con modelo fijo y con nein/auto");
