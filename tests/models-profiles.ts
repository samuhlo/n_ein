import { strict as assert } from "node:assert";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  activateProfile, deleteProfile, loadModels, otherProfiles, renameProfile, saveModelChoice, saveProfileAs, validProfileName,
} from "../pi-package/models.ts";
import { openModels } from "../pi-package/extensions/models.ts";
import { visible } from "../pi-package/extensions/brand.ts";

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
  // El mismo fichero lo leen los tests de Go (go/internal/models).
  process.env.N_EIN_MODELS_FILE = shared;
  const read = loadModels(root);
  assert.equal(read.profile, "todo claude");
  assert.deepEqual(read.profiles, { chatgpt: { principal: solHigh }, "todo claude": { principal: fable, riesgo: fableHigh } });
  assert.deepEqual([read.principal, read.routing.riesgo], [fable, fableHigh], "la tabla efectiva sigue saliendo de agents");
  // A qué se puede pasar desde el perfil activo: los otros guardados y el paquete, con su tabla completa.
  const others = otherProfiles(root);
  assert.deepEqual(others.map((other) => other.name), ["chatgpt", "paquete"]);
  assert.deepEqual([others[0]!.principal, others[0]!.routing.riesgo], [solHigh, { model: "openai-codex/gpt-6.2-sol", thinking: "high" }]);
  assert.deepEqual([others[1]!.principal.model, others[1]!.routing.mecanico.model], ["nein/auto", "openai-codex/gpt-6-luna"]);
  process.env.N_EIN_MODELS_FILE = modelsFile;
  assert.deepEqual(otherProfiles(root), [], "sin ajustes ni perfiles, el paquete ya es lo que hay");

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
  assert.equal(statSync(modelsFile).mode & 0o777, 0o600, "solo lo lee su dueño");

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
  // --- El panel /nein:models: el perfil va en el título; p cambia, g guarda como, n renombra, x borra.
  const KEYS: Record<string, string> = { up: "\x1b[A", down: "\x1b[B", enter: "\r", escape: "\x1b", "ctrl+s": "\x13", backspace: "\x7f" };
  const kit = { matchesKey: (data: string, key: string) => KEYS[key] === data, truncateToWidth: (text: string) => text, visibleWidth: visible };
  let notices: string[] = [];
  let renders: string[] = [];
  let sessions: string[][] = [];
  let names: string[] = [];
  const ctx = {
    hasUI: true,
    modelRegistry: { async getAvailable() { return [{ provider: "openai-codex", id: "gpt-6.2-sol" }]; } },
    ui: {
      async custom(factory: any) {
        const keys = sessions.shift() ?? [KEYS.escape];
        return await new Promise((resolveResult) => {
          const panel = factory({ requestRender() {} }, {}, {}, resolveResult);
          renders.push(panel.render(110).join("\n").replace(/\x1b\[[0-9;]*m/g, ""));
          for (const data of keys) { panel.handleInput(data); renders.push(panel.render(110).join("\n").replace(/\x1b\[[0-9;]*m/g, "")); }
        });
      },
      async input() { return names.shift(); },
      notify(message: string) { notices.push(message); },
    },
  } as any;
  const run = async (keys: string[][], typed: string[] = []): Promise<void> => {
    notices = []; renders = []; sessions = keys; names = typed;
    await openModels(ctx, kit);
    assert.deepEqual([sessions, names], [[], []], "el panel pidió todo lo previsto");
  };
  const opus = { model: "claude-bridge/claude-opus-5-5", thinking: "high" };

  // Una tabla con ajustes y sin perfil no tiene nombre; guardarla como perfil no escribe hasta guardar.
  writeFileSync(modelsFile, JSON.stringify({ schema: 1, agents: { abierto: opus } }));
  await run([["g"], [KEYS.escape]], ["mixto"]);
  assert.ok(renders[0]!.includes("// 000  MODELOS  perfil sin nombre") && !renders[0]!.includes("n renombra"), renders[0]);
  assert.ok(renders.at(-2)!.includes("perfil mixto •") && renders.at(-2)!.includes("n renombra · x borra"), renders.at(-2));
  assert.deepEqual(written(), { schema: 1, agents: { abierto: opus } }, "cancelar no escribe");
  await run([["g"], [KEYS["ctrl+s"]]], ["mixto"]);
  assert.deepEqual(written(), { schema: 1, agents: { abierto: opus }, profiles: { mixto: { abierto: opus } }, profile: "mixto" });
  assert.deepEqual(notices, ["perfil: mixto (clases en el próximo encargo; principal al reiniciar Pi)"], "se anuncia el perfil, no cada fila");

  // Un nombre que no vale avisa y el panel vuelve como estaba.
  await run([["g"], [KEYS.escape]], ["paquete"]);
  assert.ok(notices.some((notice) => notice.includes("nombre de perfil inválido")), notices.join("\n"));
  assert.ok(renders.at(-2)!.includes("perfil mixto") && !renders.at(-2)!.includes("•"));

  // Guardar como no pisa otro perfil: para sustituirlo hay que activarlo y editarlo, o borrarlo.
  copyFileSync(shared, modelsFile);
  await run([["g"], [KEYS.escape]], ["chatgpt"]);
  assert.ok(notices.some((notice) => notice.includes("ya hay un perfil «chatgpt»")), notices.join("\n"));
  assert.ok(renders.at(-2)!.includes("perfil todo claude") && !renders.at(-2)!.includes("•"));

  // p recorre paquete, los guardados y vuelta; activar otro cambia la tabla efectiva entera.
  copyFileSync(shared, modelsFile);
  await run([["p", "p", KEYS["ctrl+s"]]]);
  assert.ok(renders[1]!.includes("perfil paquete •") && renders[2]!.includes("perfil chatgpt •"), renders[2]);
  let saved = loadModels(root);
  assert.deepEqual([saved.profile, saved.overridden, saved.principal], ["chatgpt", ["principal"], solHigh]);
  assert.deepEqual(saved.profiles["todo claude"], { principal: fable, riesgo: fableHigh }, "el otro perfil queda como estaba");
  assert.deepEqual(notices, ["perfil: chatgpt (clases en el próximo encargo; principal al reiniciar Pi)"]);

  // Editar con un perfil activo edita ese perfil, y lo editado sigue ahí tras pasar por los otros.
  await run([[KEYS.down, "e", "p", "p", "p", KEYS["ctrl+s"]]]);
  saved = loadModels(root);
  assert.equal(saved.profile, "chatgpt");
  assert.deepEqual(saved.profiles.chatgpt, { principal: solHigh, mecanico: { model: "openai-codex/gpt-6-luna", thinking: "xhigh" } });
  assert.deepEqual(saved.routing.mecanico, { model: "openai-codex/gpt-6-luna", thinking: "xhigh" });

  // Renombrar no pisa otro perfil; borrar el activo deja la tabla sin nombre, con sus modelos.
  await run([["n"], ["n"], [KEYS["ctrl+s"]]], ["todo claude", "gpt"]);
  assert.ok(notices.some((notice) => notice.includes("ya hay un perfil «todo claude»")), notices.join("\n"));
  saved = loadModels(root);
  assert.deepEqual([saved.profile, Object.keys(saved.profiles).sort()], ["gpt", ["gpt", "todo claude"]]);
  await run([["x", KEYS["ctrl+s"]]]);
  assert.ok(renders[1]!.includes("perfil sin nombre •"), renders[1]);
  saved = loadModels(root);
  assert.deepEqual([saved.profile, Object.keys(saved.profiles), saved.principal], [null, ["todo claude"], solHigh]);

  // La tabla sin nombre no se pierde al asomarse a un perfil: la rueda vuelve a ella.
  await run([["p", "p", "p", KEYS["ctrl+s"]]]);
  assert.ok(renders[3]!.includes("perfil sin nombre") && !renders[3]!.includes("•"), renders[3]);
  assert.deepEqual(notices, ["Sin cambios."]);

  console.log("models-profiles: guardar, activar, renombrar y borrar perfiles con el formato que comparte Go, y desde el panel");
} finally {
  for (const [key, env] of [["N_EIN_MODELS_FILE", previous.file], ["N_EIN_CHANNEL", previous.channel]] as const) {
    if (env === undefined) delete process.env[key]; else process.env[key] = env;
  }
  rmSync(temp, { recursive: true, force: true });
}
