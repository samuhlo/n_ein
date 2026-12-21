import { strict as assert } from "node:assert";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  activateProfile, deleteProfile, loadModels, renameProfile, saveModelChoice, saveProfileAs, validProfileName,
} from "../pi-package/models.ts";

const root = resolve(import.meta.dir, "..");
const temp = mkdtempSync(join(tmpdir(), "n-ein-profiles-"));
const modelsFile = join(temp, "models.json");
const shared = join(root, "tests/fixtures/models-profiles.json");
const previous = { file: process.env.N_EIN_MODELS_FILE, channel: process.env.N_EIN_CHANNEL };
process.env.N_EIN_MODELS_FILE = modelsFile;
process.env.N_EIN_CHANNEL = "dev";

const fable = { model: "claude-bridge/claude-fable-5-2", thinking: "medium" };
const fableHigh = { model: "claude-bridge/claude-fable-5-2", thinking: "high" };
const solHigh = { model: "openai-codex/gpt-6.2-sol", thinking: "high" };
const written = (): unknown => JSON.parse(readFileSync(modelsFile, "utf8"));

try {
  // El mismo fichero lo leen y lo reproducen los tests de Go (go/internal/models).
  process.env.N_EIN_MODELS_FILE = shared;
  const read = loadModels(root);
  assert.equal(read.profile, "todo claude");
  assert.deepEqual(read.profiles, { chatgpt: { principal: solHigh }, "todo claude": { principal: fable, riesgo: fableHigh } });
  assert.deepEqual([read.principal, read.routing.riesgo], [fable, fableHigh], "la tabla efectiva sigue saliendo de agents");
  process.env.N_EIN_MODELS_FILE = modelsFile;

  assert.equal(loadModels(root).profile, null, "sin fichero no hay perfil activo");
  assert.deepEqual(loadModels(root).profiles, {});

  // Lo que hay se guarda con un nombre y ese perfil queda activo; editar la tabla edita el perfil activo.
  saveModelChoice(root, "principal", solHigh);
  saveProfileAs(root, "chatgpt");
  // Otro juego se empieza desde el paquete: cambiar la tabla con «chatgpt» activo lo cambiaría a él.
  activateProfile(root, null);
  saveModelChoice(root, "principal", fable);
  saveProfileAs(root, "todo claude");
  saveModelChoice(root, "riesgo", fableHigh);
  assert.deepEqual(written(), JSON.parse(readFileSync(shared, "utf8")), "Pi escribe lo que Go lee");

  // Activar cambia la tabla efectiva y no toca el otro perfil.
  activateProfile(root, "chatgpt");
  let effective = loadModels(root);
  assert.equal(effective.profile, "chatgpt");
  assert.deepEqual(effective.principal, solHigh);
  assert.deepEqual(effective.routing.riesgo, { model: "openai-codex/gpt-6.2-sol", thinking: "high" }, "lo que el perfil no fija vale lo del paquete");
  assert.deepEqual(effective.overridden, ["principal"]);
  assert.deepEqual(effective.profiles["todo claude"], { principal: fable, riesgo: fableHigh });

  renameProfile(root, "chatgpt", "gpt");
  effective = loadModels(root);
  assert.deepEqual([effective.profile, Object.keys(effective.profiles).sort()], ["gpt", ["gpt", "todo claude"]]);

  // Borrar el activo conserva la tabla: deja de tener nombre, no de valer.
  deleteProfile(root, "gpt");
  effective = loadModels(root);
  assert.deepEqual([effective.profile, effective.principal], [null, solHigh]);

  // El paquete es el perfil sin nombre ni ajustes.
  activateProfile(root, "todo claude");
  activateProfile(root, null);
  effective = loadModels(root);
  assert.deepEqual([effective.profile, effective.overridden, effective.principal.model], [null, [], "nein/auto"]);
  assert.deepEqual(effective.profiles["todo claude"], { principal: fable, riesgo: fableHigh });
  deleteProfile(root, "todo claude");
  assert.deepEqual(written(), { schema: 1, agents: {} }, "sin perfiles, el fichero es el de antes de los perfiles");

  // Rechazos: nada cambia en el fichero.
  copyFileSync(shared, modelsFile);
  const before = readFileSync(modelsFile, "utf8");
  assert.throws(() => activateProfile(root, "otro"), /no hay ningún perfil/);
  assert.throws(() => saveProfileAs(root, "  "), /nombre de perfil inválido/);
  assert.throws(() => saveProfileAs(root, "Paquete"), /nombre de perfil inválido/);
  assert.throws(() => saveProfileAs(root, "a/b"), /nombre de perfil inválido/);
  assert.throws(() => saveProfileAs(root, "a".repeat(25)), /nombre de perfil inválido/);
  assert.throws(() => renameProfile(root, "chatgpt", "todo claude"), /ya hay un perfil/);
  assert.throws(() => renameProfile(root, "otro", "nuevo"), /no hay ningún perfil/);
  assert.throws(() => deleteProfile(root, "otro"), /no hay ningún perfil/);
  assert.equal(readFileSync(modelsFile, "utf8"), before);
  assert.ok(validProfileName("mixto 2") && validProfileName("día-a-día"));

  for (const [name, content] of Object.entries({
    "perfil con modelo inválido": '{"schema":1,"agents":{},"profiles":{"a":{"riesgo":{"model":"bad model","thinking":"high"}}}}',
    "profiles lista": '{"schema":1,"agents":{},"profiles":[]}',
    "activo que no existe": '{"schema":1,"agents":{},"profile":"a","profiles":{}}',
    "activo que no es texto": '{"schema":1,"agents":{},"profile":3}',
    "nombre inválido": '{"schema":1,"agents":{},"profiles":{"a/b":{}}}',
  })) {
    writeFileSync(modelsFile, content);
    assert.throws(() => loadModels(root), /models.json inválido/, name);
  }

  // Una versión sin perfiles cambió la tabla con un perfil activo: manda la tabla, y guardar los iguala.
  writeFileSync(modelsFile, '{"schema":1,"agents":{"riesgo":{"model":"a/b","thinking":"low"}},"profile":"p","profiles":{"p":{"riesgo":{"model":"c/d","thinking":"high"}}},"nuevo":[1]}');
  assert.equal(loadModels(root).routing.riesgo.model, "a/b");
  saveModelChoice(root, "abierto", solHigh);
  assert.deepEqual(written(), {
    schema: 1,
    agents: { riesgo: { model: "a/b", thinking: "low" }, abierto: solHigh },
    profile: "p",
    profiles: { p: { riesgo: { model: "a/b", thinking: "low" }, abierto: solHigh } },
    nuevo: [1],
  }, "las claves que esta versión no conoce sobreviven");

  // Volver al paquete sin nada guardado no crea el fichero.
  rmSync(modelsFile);
  activateProfile(root, null);
  assert.equal(existsSync(modelsFile), false);
  console.log("models-profiles: guardar, activar, renombrar y borrar perfiles con el formato que comparte Go");
} finally {
  for (const [key, env] of [["N_EIN_MODELS_FILE", previous.file], ["N_EIN_CHANNEL", previous.channel]] as const) {
    if (env === undefined) delete process.env[key]; else process.env[key] = env;
  }
  rmSync(temp, { recursive: true, force: true });
}
