import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  CLASSES,
  classify,
  DEFAULT_ROUTING,
  ROUTE_QUERY,
  SESSION_ROUTING,
  parseOverride,
  type JobClass,
} from "../pi-package/router.ts";
import registerRouter, {
  nextState,
  type RouterState,
} from "../pi-package/extensions/router.ts";

const root = resolve(import.meta.dir, "..");
// El paquete usa un solo modelo: para ver que cada clase va al suyo, la tabla del test tiene varios.
process.env.N_EIN_MODELS_FILE = join(root, "tests/fixtures/models-by-class.json");
const BY_CLASS = JSON.parse(readFileSync(process.env.N_EIN_MODELS_FILE, "utf8")).agents;
type Labeled = { id: string | number; peticion: string; clase: JobClass };
const load = (name: string): Labeled[] =>
  JSON.parse(readFileSync(join(root, "evals/reserved/router", name), "utf8"))
    .peticiones;
const cheap = (c: JobClass) => c === "mecanico" || c === "ordinario";
const costly = (c: JobClass) => c === "riesgo" || c === "abierto";

assert.equal(
  classify("Documenta el cambio y arregla los permisos").clase,
  "riesgo",
  "documentar no oculta una modificación de permisos",
);
assert.equal(
  classify("Actualiza el README; migra las cuentas existentes").clase,
  "riesgo",
);
assert.equal(
  classify("Document the change and fix authentication").clase,
  "riesgo",
);
assert.equal(
  classify(
    "Documenta los permisos existentes. Es solo documentación: no cambies código.",
  ).clase,
  "mecanico",
  "explicar un riesgo no lo modifica",
);
assert.equal(
  classify("Cambia el color y añade validación al formulario").clase,
  "ordinario",
  "presentación y lógica no es un encargo mecánico",
);
assert.equal(
  classify("Implementa el parser y escribe su documentación").clase,
  "ordinario",
  "documentar una implementación no la convierte en mecánica",
);
assert.equal(
  classify("Change permissions and update the README").clase,
  "riesgo",
  "el idioma inglés conserva el riesgo de los permisos",
);
assert.equal(
  classify("Change the public contract and update the README").clase,
  "riesgo",
);
assert.equal(
  classify("Document the permissions and update authentication").clase,
  "riesgo",
);
assert.equal(
  classify("Document the database migrations. Do not change code.").clase,
  "mecanico",
  "documentación inglesa sin cambios de código sigue siendo mecánica",
);

// «Sesión» es también una conversación con el agente: solo es riesgo cuando habla de entrar, salir o caducar.
for (const text of [
  "Las sesiones de nein tui salen repetidas en el launcher", "Añade un buscador a la lista de sesiones", "Al retomar una sesión se pierde el borrador", "Mejora el resumen de la sesión anterior",
]) assert.notEqual(classify(text).clase, "riesgo", text);
for (const text of [
  "El inicio de sesión falla con acentos", "Al iniciar sesión sale un error", "Cierra la sesión a los 30 minutos", "La sesión caduca demasiado pronto", "Que las sesiones expiren al cambiar la clave", "Guarda la cookie de sesión como httpOnly", "Invalida las sesiones abiertas", "Revoca todas las sesiones de una persona",
]) assert.equal(classify(text).clase, "riesgo", text);

// Peticiones reales etiquetadas: nunca un encargo de riesgo o abierto a un modelo barato.
for (const [name, minimum] of [
  ["peticiones.json", 1],
  ["peticiones-control.json", 0.8],
] as const) {
  const set = load(name);
  let hits = 0;
  for (const p of set) {
    const got = classify(p.peticion).clase;
    if (got === p.clase) hits++;
    assert.ok(
      !(costly(p.clase) && cheap(got)),
      `${name} #${p.id}: un encargo de ${p.clase} no puede ir a ${got}: ${p.peticion}`,
    );
  }
  assert.ok(
    hits / set.length >= minimum,
    `${name}: acierto ${hits}/${set.length} por debajo de ${minimum}`,
  );
}

// Anulación al principio del mensaje.
assert.deepEqual(parseOverride("[luna] cambia el título"), {
  clase: "mecanico",
  route: { model: "openai-codex/gpt-6-luna", thinking: "high" },
  rest: "cambia el título",
});
assert.deepEqual(parseOverride("[sol high] migra la tabla"), {
  clase: "riesgo", route: { model: "openai-codex/gpt-6.2-sol", thinking: "high" }, rest: "migra la tabla",
});
assert.deepEqual(parseOverride("[riesgo] migra la tabla"), { clase: "riesgo", rest: "migra la tabla" }, "una clase deja el modelo a la tabla");
assert.deepEqual(parseOverride("sin prefijo"), { rest: "sin prefijo" });

assert.deepEqual(JSON.parse(readFileSync(join(root, "runtime.json"), "utf8")).routing, DEFAULT_ROUTING, "la tabla de partida y la de runtime.json dicen lo mismo");

// Pegajoso dentro del encargo, solo sube de clase, y el escalado y /nein:modo mandan sobre las reglas.
const user = (text: string) => [{ role: "user", content: text }] as never;
const mech: RouterState = { clase: "mecanico", motivo: "x", fuente: "regla" };
assert.equal(
  nextState(
    { reason: "user", state: undefined, messages: user("Documenta el README") },
    {},
  ).clase,
  "mecanico",
);
assert.equal(
  nextState(
    {
      reason: "continuation",
      state: mech,
      messages: user("migra la base de datos"),
    },
    {},
  ),
  mech,
  "las continuaciones no reclasifican",
);
assert.equal(
  nextState(
    {
      reason: "user",
      state: mech,
      messages: user("ahora migra la base de datos"),
    },
    {},
  ).clase,
  "riesgo",
  "una petición nueva sube de clase",
);
const selected: RouterState = {
  clase: "ordinario",
  motivo: "explicit",
  fuente: "usuario",
};
assert.equal(
  nextState(
    {
      reason: "user",
      state: selected,
      messages: user("También cambia permisos dentro de este encargo"),
    },
    {},
  ),
  selected,
  "an explicit model class stays selected while this job continues",
);
assert.equal(
  nextState(
    { reason: "continuation", state: selected, messages: user("x") },
    { escalate: "permissions" },
  ),
  selected,
  "automatic escalation does not override the user's model class",
);
assert.equal(
  nextState(
    { reason: "continuation", state: selected, messages: user("x") },
    { choice: { clase: "riesgo", transition: "reassess", reason: "risk" } },
  ),
  selected,
);
assert.equal(
  nextState(
    {
      reason: "user",
      state: selected,
      messages: user("[sol high] Ahora sí, usa más capacidad"),
    },
    {},
  ).clase,
  "riesgo",
);
assert.equal(
  nextState(
    {
      reason: "user",
      state: selected,
      messages: user("Otra cosa: corrige la errata"),
    },
    {},
  ).clase,
  "mecanico",
);
const risk: RouterState = { clase: "riesgo", motivo: "x", fuente: "regla" };
assert.equal(
  nextState(
    {
      reason: "user",
      state: risk,
      messages: user("corrige una errata del README"),
    },
    {},
  ),
  risk,
  "nunca baja sola",
);
assert.equal(
  nextState(
    { reason: "continuation", state: mech, messages: user("x") },
    { escalate: "toca permisos" },
  ).clase,
  "riesgo",
);
assert.equal(
  nextState(
    { reason: "continuation", state: risk, messages: user("x") },
    { force: "mecanico" },
  ).clase,
  "mecanico",
);
assert.equal(
  nextState(
    {
      reason: "user",
      state: risk,
      messages: user("Cambia el color del botón"),
    },
    { newJob: true },
  ).clase,
  "mecanico",
  "un nuevo encargo no arrastra el riesgo anterior",
);
assert.equal(
  nextState(
    {
      reason: "continuation",
      state: risk,
      messages: user("Cambia el color del botón"),
    },
    { newJob: true },
  ),
  risk,
  "la frontera espera a una petición del usuario",
);
assert.equal(
  nextState(
    {
      reason: "user",
      state: risk,
      messages: user("Otra cosa: corrige una errata del README"),
    },
    {},
  ).clase,
  "mecanico",
  "otro encargo en lenguaje normal puede elegir un modelo más barato",
);
assert.equal(
  nextState(
    {
      reason: "user",
      state: risk,
      messages: user("Otra cosa del mismo encargo: corrige el texto"),
    },
    {},
  ),
  risk,
  "una corrección del encargo conserva la clase",
);
assert.equal(
  nextState(
    {
      reason: "user",
      state: risk,
      messages: user("New task: fix a typo in README"),
    },
    {},
  ).clase,
  "mecanico",
);
assert.equal(classify("Ayúdame a diseñar esta idea").clase, "abierto");
assert.equal(
  nextState(
    {
      reason: "user",
      state: risk,
      messages: user("Otra cosa, corrige una errata del README"),
    },
    {},
  ).clase,
  "mecanico",
);
assert.equal(
  nextState(
    {
      reason: "user",
      state: risk,
      messages: user("Ahora otra cosa: corrige una errata del README"),
    },
    {},
  ).clase,
  "mecanico",
);
assert.equal(
  nextState(
    {
      reason: "user",
      state: risk,
      messages: user("Otra cosa del mismo encargo, corrige el texto"),
    },
    {},
  ),
  risk,
);
const open: RouterState = {
  clase: "abierto",
  motivo: "diseño",
  fuente: "regla",
};
const choice = {
  clase: "ordinario" as const,
  transition: "start_implementation" as const,
  reason: "el alcance está acordado",
};
assert.equal(
  nextState(
    { reason: "continuation", state: open, messages: user("Vale, hazlo") },
    { choice },
  ).clase,
  "ordinario",
  "diseño acordado permite elegir la capacidad para construir",
);
assert.equal(
  nextState(
    { reason: "continuation", state: risk, messages: user("Continúa") },
    { choice },
  ),
  risk,
  "aclarar no rebaja un trabajo de riesgo que ya se ejecuta",
);

// La extensión registra nein/auto, la herramienta de escalado y /nein:modo, y enruta al modelo físico de la clase.
let virtual: any,
  tool: any,
  taskTool: any,
  command: any,
  newJob: any,
  sessionStart: any;
const sent: string[] = [];
const taskRoot = tmpdir();
registerRouter({
  events: { on() { return () => {}; }, emit() {} },
  on(name: string, handler: unknown) {
    if (name === "session_start") sessionStart = handler;
  },
  sendUserMessage(message: string) {
    sent.push(message);
  },
  registerVirtualModel(v: unknown) {
    virtual = v;
  },
  registerTool(t: any) {
    if (t.name === "nein_escalate") tool = t;
    else if (t.name === "nein_set_task") taskTool = t;
  },
  registerCommand(name: string, c: unknown) {
    if (name === "nein:modo") command = c;
    if (name === "nein:nuevo") newJob = c;
  },
} as never);
assert.equal(`${virtual.provider}/${virtual.id}`, "nein/auto");
const ctx = {
  modelRegistry: { find: (provider: string, id: string) => ({ provider, id }) },
} as never;
const first = await virtual.route(
  {
    reason: "user",
    state: undefined,
    messages: user(
      "Documenta los scripts en el README. Es solo documentación.",
    ),
    thinkingLevel: "medium",
  },
  ctx,
);
assert.deepEqual(
  [first.model.id, first.thinkingLevel, first.state.clase],
  ["gpt-6-luna", "high", "mecanico"],
);
const again = await virtual.route(
  {
    reason: "continuation",
    state: first.state,
    messages: user("x"),
    thinkingLevel: "medium",
  },
  ctx,
);
assert.equal(
  again.state,
  undefined,
  "sin cambio de clase no se reescribe el estado",
);
assert.equal(again.model.id, "gpt-6-luna");
await tool.execute("t", { reason: "toca permisos de usuarios" });
const escalated = await virtual.route(
  {
    reason: "continuation",
    state: first.state,
    messages: user("x"),
    thinkingLevel: "medium",
  },
  ctx,
);
assert.deepEqual(
  [escalated.model.id, escalated.thinkingLevel, escalated.state.clase],
  ["gpt-6.2-sol", "high", "riesgo"],
);
const compaction = await virtual.route(
  { reason: "direct", messages: [], thinkingLevel: "medium" },
  ctx,
);
assert.equal(
  compaction.model.id,
  "gpt-6-luna",
  "la compactación va al modelo barato",
);
const notes: string[] = [];
await command.handler("luna", { ui: { notify: (m: string) => notes.push(m) } });
const forced = await virtual.route(
  {
    reason: "continuation",
    state: escalated.state,
    messages: user("x"),
    thinkingLevel: "medium",
  },
  ctx,
);
assert.equal(forced.model.id, "gpt-6-luna", "/nein:modo manda sobre la clase");
assert.match(notes[0]!, /mecanico/);

assert.equal(
  (
    await tool.execute("keep", { reason: "new risk" }, undefined, undefined, {
      model: { provider: "nein", id: "auto" },
    })
  ).isError,
  true,
);
const stillSelected = await virtual.route(
  {
    reason: "user",
    state: forced.state,
    messages: user("También toca permisos"),
  },
  ctx,
);
assert.equal(stillSelected.model.id, "gpt-6-luna");
await command.handler("sol", { ui: { notify() {} } });
const explicitSol = await virtual.route(
  { reason: "continuation", state: forced.state, messages: user("x") },
  ctx,
);
const selectedCompaction = await virtual.route(
  { reason: "direct", state: explicitSol.state, messages: [] },
  ctx,
);
assert.equal(
  selectedCompaction.model.id,
  "gpt-6.2-sol",
  "auxiliary requests also respect an explicit model class",
);

sessionStart();
const restoredDirect = await virtual.route(
  { reason: "direct", messages: [] },
  {
    ...ctx,
    sessionManager: {
      getBranch: () => [
        {
          type: "custom",
          customType: "pi.virtual-model-state",
          data: { provider: "nein", modelId: "auto", state: explicitSol.state },
        },
      ],
    },
  },
);
assert.equal(
  restoredDirect.model.id,
  "gpt-6.2-sol",
  "Pi direct requests omit state: recover the explicit choice from the native session after resume",
);

let idle = false;
await newJob.handler("Cambia el color del botón", {
  cwd: taskRoot,
  waitForIdle: async () => {
    idle = true;
  },
  ui: { notify: (m: string) => notes.push(m) },
});
assert.ok(idle);
assert.deepEqual(sent, ["Cambia el color del botón"]);
await virtual.route(
  { reason: "direct", messages: [], thinkingLevel: "medium" },
  ctx,
);
const fresh = await virtual.route(
  {
    reason: "user",
    state: escalated.state,
    messages: user(sent[0]!),
    thinkingLevel: "medium",
  },
  ctx,
);
assert.equal(
  fresh.model.id,
  "gpt-6-luna",
  "compactar no consume el comienzo del nuevo encargo",
);
await command.handler("luna", { ui: { notify() {} } });
sessionStart();
const resumed = await virtual.route(
  {
    reason: "continuation",
    state: escalated.state,
    messages: user("x"),
    thinkingLevel: "medium",
  },
  ctx,
);
assert.equal(
  resumed.model.id,
  "gpt-6.2-sol",
  "una orden pendiente de otra sesión no altera el estado restaurado",
);

const taskContext = {
  cwd: taskRoot,
  model: { provider: "nein", id: "auto" },
  sessionManager: {
    getBranch: () => [
      { type: "message", message: { role: "user", content: "Vale, hazlo" } },
    ],
  },
};
assert.equal(
  (
    await taskTool.execute(
      "t",
      { ...choice, request: "otra cosa" },
      undefined,
      undefined,
      taskContext,
    )
  ).isError,
  true,
);
assert.notEqual(
  (
    await taskTool.execute(
      "t",
      { ...choice, request: "Vale, hazlo" },
      undefined,
      undefined,
      taskContext,
    )
  ).isError,
  true,
);
const built = await virtual.route(
  { reason: "continuation", state: open, messages: user("Vale, hazlo") },
  ctx,
);
assert.deepEqual(
  [built.model.id, built.thinkingLevel, built.state.clase],
  ["gpt-6.2-sol", "medium", "ordinario"],
);
assert.equal(
  (
    await taskTool.execute(
      "t",
      { ...choice, request: "Vale, hazlo" },
      undefined,
      undefined,
      { ...taskContext, model: { provider: "openai", id: "gpt-6-sol" } },
    )
  ).isError,
  true,
  "no promete cambiar un modelo manual con un estado virtual inactivo",
);
assert.equal(
  (
    await tool.execute("t", { reason: "risk" }, undefined, undefined, {
      model: { provider: "openai", id: "gpt-6-sol" },
    })
  ).isError,
  true,
);

// El selector promete aplicar sus cambios al siguiente encargo, conservando el modelo del actual.
const dir = mkdtempSync(join(tmpdir(), "nein-routing-settings-"));
try {
  process.env.N_EIN_MODELS_FILE = join(dir, "models.json");
  writeFileSync(
    process.env.N_EIN_MODELS_FILE,
    JSON.stringify({ schema: 1, agents: {} }),
  );
  let live: any;
  registerRouter({
    events: { on() { return () => {}; }, emit() {} },
    on() {},
    registerTool() {},
    registerCommand() {},
    registerVirtualModel(value: any) {
      live = value;
    },
  } as never);
  const initial = await live.route(
    { reason: "user", messages: user("Documenta el README") },
    ctx,
  );
  writeFileSync(
    process.env.N_EIN_MODELS_FILE,
    JSON.stringify({
      schema: 1,
      agents: { mecanico: { model: "openai/gpt-6-sol", thinking: "medium" } },
    }),
  );
  const continuing = await live.route(
    {
      reason: "continuation",
      state: initial.state,
      messages: user("Continúa"),
    },
    ctx,
  );
  assert.equal(continuing.model.id, "claude-opus-5-6");
  const another = await live.route(
    {
      reason: "user",
      state: initial.state,
      messages: user("Otra cosa: documenta el README"),
    },
    ctx,
  );
  assert.equal(
    another.model.provider,
    "openai",
    "un encargo nuevo carga la tabla guardada sin reiniciar Pi",
  );
  assert.equal(another.model.id, "gpt-6-sol");
  assert.equal(
    (
      await live.route(
        {
          reason: "continuation",
          state: another.state,
          messages: user("Continúa"),
        },
        ctx,
      )
    ).model.id,
    "gpt-6-sol",
  );
  writeFileSync(process.env.N_EIN_MODELS_FILE, "{}");
  assert.throws(
    () =>
      live.route(
        {
          reason: "user",
          state: another.state,
          messages: user("Otra cosa: documenta el README"),
        },
        ctx,
      ),
    /models.json inválido/,
  );
} finally {
  process.env.N_EIN_MODELS_FILE = join(root, "no-existe", "models.json");
  rmSync(dir, { recursive: true, force: true });
}

// Con un solo modelo para todo, como el paquete, pedir otro por su nombre lleva a ese y se mantiene en el encargo.
{
  let route: any, mode: any;
  registerRouter({
    events: { on() { return () => {}; }, emit() {} }, on() {}, sendUserMessage() {}, registerTool() {},
    registerVirtualModel(v: any) { route = (request: any) => v.route(request, ctx); },
    registerCommand(name: string, c: any) { if (name === "nein:modo") mode = c; },
  } as never, DEFAULT_ROUTING);
  const seen = ({ model, thinkingLevel }: any): string => `${model.provider}/${model.id} ${thinkingLevel}`;
  const opus = "claude-bridge/claude-opus-5-6 medium", sol = "openai-codex/gpt-6.2-sol high";
  assert.equal(seen(route({ reason: "user", state: undefined, messages: user("Corrige el parser") })), opus);
  const named = route({ reason: "user", state: undefined, messages: user("[sol high] Migra la tabla") });
  assert.deepEqual([seen(named), named.state.clase], [sol, "riesgo"]);
  assert.equal(seen(route({ reason: "continuation", state: named.state, messages: user("x") })), sol);
  assert.equal(seen(route({ reason: "user", state: named.state, messages: user("Ahora el índice") })), sol, "sigue en el mismo encargo");
  assert.equal(seen(route({ reason: "direct", state: named.state, messages: [] })), sol);
  assert.equal(seen(route({ reason: "user", state: named.state, messages: user("Otra cosa: corrige el parser") })), opus, "otro encargo vuelve a la tabla");
  // Pedir una clase es volver a la tabla, también la misma clase a la que iba el modelo por su nombre.
  for (const [name, clase] of [["sol high", "riesgo"], ["sol", "ordinario"], ["luna", "mecanico"]]) {
    const before = route({ reason: "user", state: undefined, messages: user(`[${name}] Corrige el parser`) });
    const after = route({ reason: "user", state: before.state, messages: user(`[${clase}] Sigue`) });
    assert.deepEqual([seen(after), after.state.route.model], [opus, "claude-bridge/claude-opus-5-6"], `[${name}] y después [${clase}]`);
    assert.equal(seen(route({ reason: "continuation", state: after.state, messages: user("x") })), opus);
  }
  const notes: string[] = [];
  await mode.handler("luna", { ui: { notify: (text: string) => notes.push(text) } });
  assert.match(notes[0]!, /gpt-6-luna \(high\)/);
  const forced = route({ reason: "user", state: undefined, messages: user("Corrige el parser") });
  assert.equal(seen(forced), "openai-codex/gpt-6-luna high");
  await mode.handler("riesgo", { ui: { notify() {} } });
  assert.equal(seen(route({ reason: "user", state: forced.state, messages: user("x") })), opus, "una clase vuelve al modelo de la tabla");
}

console.log(
  "router: clasificación sin riesgo a modelos baratos, encargo pegajoso, escalado y /nein:modo",
);

const explicitJob = {
  ...taskContext,
  model: { provider: "openai", id: "gpt-6-sol" },
  sessionManager: {
    getBranch: () => [
      {
        type: "message",
        message: {
          role: "user",
          content: "Ahora otro encargo: documenta el CLI",
        },
      },
    ],
  },
};
assert.notEqual(
  (
    await taskTool.execute(
      "new",
      {
        clase: "mecanico",
        transition: "new_job",
        request: "otro encargo",
        reason: "different goal",
      },
      undefined,
      undefined,
      explicitJob,
    )
  ).isError,
  true,
);

// Opus como cabeza pensante: abierto va al puente de Claude y «hazlo» pasa la obra a Sol.
{
  const thinkingRouter = () => {
    const instance: { route?: any; task?: any; escalate?: any; sent: Array<[string, unknown]> } = { sent: [] };
    registerRouter(
      {
        events: { on() { return () => {}; }, emit() {} },
        on() {},
        sendUserMessage(text: string, options: unknown) { instance.sent.push([text, options]); },
        registerVirtualModel(v: any) { instance.route = (request: any, ctx: unknown) => v.route(request, ctx); },
        registerTool(t: any) {
          if (t.name === "nein_set_task") instance.task = t;
          if (t.name === "nein_escalate") instance.escalate = t;
        },
        registerCommand() {},
      } as never,
      { ...BY_CLASS, abierto: { model: "claude-bridge/claude-opus-5-5", thinking: "high" } },
    );
    return instance;
  };
  const design = user("¿Cómo lo planteamos? Quiero exportar los pedidos a CSV");
  const withBridge = { modelRegistry: { find: (provider: string, id: string) => ({ provider, id }) } } as never;
  const withoutBridge = {
    modelRegistry: { find: (provider: string, id: string) => (provider === "claude-bridge" ? undefined : { provider, id }) },
  } as never;
  const bridge = { model: { provider: "claude-bridge", id: "claude-opus-5-5" }, thinkingLevel: "high" };
  const authorized = {
    cwd: taskRoot,
    model: { provider: "nein", id: "auto" },
    sessionManager: { getBranch: () => [{ type: "message", message: { role: "user", content: "Hazlo" } }] },
  };

  const thinking = thinkingRouter();
  assert.throws(
    () => thinking.route({ reason: "user", state: undefined, messages: design, thinkingLevel: "medium" }, withoutBridge),
    /claude-bridge\/claude-opus-5-5[\s\S]*\[sol high\][\s\S]*\/nein:models/,
    "sin el puente o sin login, el error dice cómo seguir con Sol",
  );
  const opus = thinking.route({ reason: "user", state: undefined, messages: design, thinkingLevel: "medium" }, withBridge);
  assert.deepEqual([opus.model.provider, opus.model.id, opus.thinkingLevel, opus.state.clase], ["claude-bridge", "claude-opus-5-5", "high", "abierto"]);
  const result = await thinking.task.execute("t", { ...choice, request: "Hazlo" }, undefined, undefined, authorized);
  assert.notEqual(result.isError, true);
  assert.match(result.content[0].text, /end this turn/i, "Opus cierra su mensaje: la obra empieza en el turno siguiente");
  // El puente espera los resultados de las herramientas que pidió: cambiar a mitad de la ejecución deja su consulta huérfana.
  const held = thinking.route({ reason: "continuation", state: opus.state, previous: bridge, messages: user("Hazlo"), thinkingLevel: "medium" }, withBridge);
  assert.deepEqual([held.model.provider, held.thinkingLevel, held.state], ["claude-bridge", "high", undefined]);
  await thinking.task.execute("t2", { ...choice, request: "Hazlo" }, undefined, undefined, authorized);
  assert.equal(thinking.sent.length, 1, "n_ein deja en cola un solo turno que arranca la obra, aunque Opus repita la llamada");
  assert.deepEqual(thinking.sent[0]![1], { deliverAs: "followUp" });
  assert.match(thinking.sent[0]![0], /Hazlo/);
  const build = thinking.route({ reason: "user", state: opus.state, previous: bridge, messages: user(thinking.sent[0]![0]), thinkingLevel: "medium" }, withBridge);
  assert.deepEqual([build.model.provider, build.model.id, build.thinkingLevel, build.state.clase], ["openai-codex", "gpt-6.2-sol", "medium", "ordinario"]);

  // Escalar mientras piensa Opus: sigue en el puente hasta que acaba la ejecución; después, riesgo en Sol high.
  const risky = thinkingRouter();
  const opus2 = risky.route({ reason: "user", state: undefined, messages: design, thinkingLevel: "medium" }, withBridge);
  await risky.escalate.execute("e", { reason: "toca permisos" }, undefined, undefined, { model: { provider: "nein", id: "auto" } });
  const stays = risky.route({ reason: "continuation", state: opus2.state, previous: bridge, messages: design, thinkingLevel: "medium" }, withBridge);
  assert.equal(stays.model.provider, "claude-bridge");
  const next = risky.route({ reason: "user", state: opus2.state, previous: bridge, messages: user("Sigue"), thinkingLevel: "medium" }, withBridge);
  assert.deepEqual([next.model.id, next.thinkingLevel, next.state.clase], ["gpt-6.2-sol", "high", "riesgo"]);
  assert.equal(risky.sent.length, 0, "escalar no inventa mensajes del usuario");

  // Un reintento tras un fallo del puente no se queda en él.
  const failing = thinkingRouter();
  const opus3 = failing.route({ reason: "user", state: undefined, messages: design, thinkingLevel: "medium" }, withBridge);
  await failing.escalate.execute("e", { reason: "cuota" }, undefined, undefined, { model: { provider: "nein", id: "auto" } });
  const retried = failing.route({ reason: "retry", state: opus3.state, previous: bridge, messages: design, thinkingLevel: "medium" }, withBridge);
  assert.equal(retried.model.provider, "openai-codex");
}

// Un perfil elegido tras el límite de uso vale solo para esta sesión: el encargo sigue en su clase
// con el modelo de ese perfil, y una sesión nueva vuelve a la tabla del canal.
{
  const listeners = new Map<string, (data: unknown) => void>();
  let route: any, start: any;
  registerRouter(
    {
      events: { on(name: string, fn: (data: unknown) => void) { listeners.set(name, fn); return () => {}; }, emit() {} },
      on(name: string, handler: unknown) { if (name === "session_start") start = handler; },
      registerVirtualModel(v: any) { route = (request: any) => v.route(request, { modelRegistry: { find: (provider: string, id: string) => ({ provider, id }) } }); },
      registerTool() {},
      registerCommand() {},
    } as never,
    BY_CLASS,
  );
  const asked: { clase?: string } = {};
  listeners.get(ROUTE_QUERY)!(asked);
  assert.equal(asked.clase, undefined, "sin encargo en curso no hay clase que decir");
  const first = route({ reason: "user", state: undefined, messages: user("Migra la tabla de usuarios"), thinkingLevel: "medium" });
  assert.deepEqual([first.model.id, first.state.clase], ["gpt-6.2-sol", "riesgo"]);
  listeners.get(ROUTE_QUERY)!(asked);
  assert.equal(asked.clase, "riesgo", "la extensión de cuota pregunta la clase del encargo");

  const claude = Object.fromEntries(CLASSES.map((clase) => [clase, { model: "claude-bridge/claude-opus-5-5", thinking: clase === "mecanico" ? "low" : "high" }]));
  listeners.get(SESSION_ROUTING)!({ routing: { ...claude, riesgo: { model: "bad model", thinking: "high" } } });
  const kept = route({ reason: "user", state: first.state, messages: user("Sigue"), thinkingLevel: "medium" });
  assert.equal(kept.model.id, "gpt-6.2-sol", "una tabla que no vale no cambia nada");
  listeners.get(SESSION_ROUTING)!({ routing: claude });
  const switched = route({ reason: "user", state: first.state, messages: user("Continúa donde lo dejaste."), thinkingLevel: "medium" });
  assert.deepEqual([switched.model.provider, switched.model.id, switched.thinkingLevel, switched.state.clase, switched.state.route.model],
    ["claude-bridge", "claude-opus-5-5", "high", "riesgo", "claude-bridge/claude-opus-5-5"], "misma clase, modelo del perfil");
  const another = route({ reason: "user", state: undefined, messages: user("Otra cosa: documenta el README") , thinkingLevel: "medium" });
  assert.deepEqual([another.model.id, another.thinkingLevel], ["claude-opus-5-5", "low"], "otro encargo de la sesión sigue en el perfil");
  start();
  const fresh = route({ reason: "user", state: undefined, messages: user("Documenta el README"), thinkingLevel: "medium" });
  assert.equal(fresh.model.id, "gpt-6-luna", "una sesión nueva vuelve a la tabla del canal");
}
