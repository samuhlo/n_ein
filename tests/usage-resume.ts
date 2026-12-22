// [FLOW] CUOTA AGOTADA — cuenta atrás viva y continuación tras el reinicio, con reloj simulado.
import { strict as assert } from "node:assert";
import { createUsage } from "../pi-package/extensions/usage.ts";
import { alternatives, limitStop, whenText, type Reading, type Remembered } from "../pi-package/extensions/usage-core.ts";
import type { ProfileTable } from "../pi-package/models.ts";
import { CLASSES, ROUTE_QUERY, SESSION_ROUTING, type JobClass, type RoutingTable } from "../pi-package/router.ts";

const base = new Date(2026, 11, 17, 12, 25, 0).getTime();
const codex = (percent: number, resetsAt: number, reached = percent >= 100): Reading => ({ provider: "Codex", windows: [{ label: "5h", percent, resetsAt }], reached, overage: false });
const failed = (errorMessage: string, provider = "openai-codex") => ({ role: "assistant", stopReason: "error", errorMessage, provider });

// [DATA] Detección y hora del reinicio.
const readings = new Map([["Codex", codex(100, base + 2 * 3600_000)]] as const);
assert.deepEqual(limitStop(failed("Codex error: The usage limit has been reached"), readings, base), { provider: "Codex", resetsAt: base + 2 * 3600_000 });
assert.deepEqual(limitStop(failed("You have hit your ChatGPT usage limit (plus plan). Try again in ~42 min."), new Map(), base), { provider: "Codex", resetsAt: base + 42 * 60_000 });
assert.deepEqual(limitStop(failed("The usage limit has been reached"), new Map(), base), { provider: "Codex", resetsAt: undefined });
assert.equal(limitStop(failed("connection reset"), new Map(), base), undefined, "otro error no es de cuota");
assert.equal(limitStop(failed("request rejected by the content filter", "claude-bridge"), new Map(), base), undefined, "un rechazo sin cuota agotada no ofrece esperar");
assert.equal(limitStop({ ...failed("usage limit"), stopReason: "aborted" }, readings, base), undefined);
// Codex puede declarar el límite antes del 100 %: manda la ventana más llena con reinicio futuro.
const both: Reading = { provider: "Claude", reached: true, overage: false, windows: [{ label: "5h", percent: 40, resetsAt: base + 3600_000 }, { label: "sem", percent: 100, resetsAt: base + 3 * 86_400_000 }] };
assert.deepEqual(limitStop(failed("rejected", "claude-bridge"), new Map([["Claude", both]]), base), { provider: "Claude", resetsAt: base + 3 * 86_400_000 });
assert.equal(whenText(base + 2 * 3600_000 + 10 * 60_000, base), "a las 14:35 (en 2h 10m)");
assert.match(whenText(base + 3 * 86_400_000, base), /^el dom 20 a las 12:25 \(en 3d 0h\)$/);

// [FLOW] Extensión con un Pi falso y un reloj que avanza a mano.
type Handler = (event: unknown, ctx: unknown) => unknown;
type Setup = { tables?: ProfileTable[]; model?: string; clase?: JobClass; missing?: string[]; refuses?: boolean; slow?: boolean; disk?: Remembered[] };
function harness(answer: number | undefined, setup: Setup = {}) {
  const disk = setup.disk ?? [];
  let now = base;
  const session = { model: setup.model ?? "nein/auto", thinking: "", routing: undefined as RoutingTable | undefined };
  const find = (provider: string, id: string) => (setup.missing?.includes(`${provider}/${id}`) ? undefined : { provider, id });
  const hooks = new Map<string, Handler[]>();
  const ticks: (() => void)[] = [];
  let stopped = 0;
  const sent: string[] = [];
  const status = new Map<string, string | undefined>();
  const notices: string[] = [];
  const asked: { title: string; options: string[] }[] = [];
  let idle = true;
  const pi = {
    on(name: string, fn: Handler): void { hooks.set(name, [...(hooks.get(name) ?? []), fn]); },
    async sendUserMessage(text: string): Promise<void> { sent.push(text); },
    async setModel(model: { provider: string; id: string }): Promise<boolean> {
      if (setup.refuses) return false;
      session.model = `${model.provider}/${model.id}`;
      return true;
    },
    setThinkingLevel(level: string): void { session.thinking = level; },
    // El enrutador de verdad contesta la clase del encargo y recibe la tabla de la sesión.
    events: {
      on(): () => void { return () => {}; },
      emit(name: string, data: unknown): void {
        if (name === ROUTE_QUERY && setup.clase) (data as { clase?: JobClass }).clase = setup.clase;
        if (name === SESSION_ROUTING) session.routing = (data as { routing: RoutingTable }).routing;
      },
    },
  };
  const ctx = {
    hasUI: true,
    get model() { const [provider, id] = session.model.split("/"); return { provider, id }; },
    modelRegistry: { find },
    isIdle: (): boolean => idle,
    ui: {
      setStatus(key: string, text: string | undefined): void { status.set(key, text); },
      notify(text: string): void { notices.push(text); },
      async select(title: string, options: string[]): Promise<string | undefined> {
        asked.push({ title, options });
        // El usuario tarda en contestar: da tiempo a que pase otra cosa mientras el selector sigue abierto.
        if (setup.slow) await new Promise((done) => setTimeout(done, 5));
        return answer === undefined ? undefined : options[answer];
      },
    },
  };
  createUsage(pi as never, {
    now: () => now,
    every(fn: () => void): () => void { ticks.push(fn); return () => { stopped++; }; },
  }, () => setup.tables ?? [], {
    load: () => [...disk],
    save(entry: Remembered): void { disk.splice(0, disk.length, ...disk.filter((kept) => kept.reading.provider !== entry.reading.provider), entry); },
  });
  const emit = async (name: string, event: unknown = {}): Promise<void> => {
    for (const fn of hooks.get(name) ?? []) await fn(event, ctx);
  };
  return {
    emit, sent, status, notices, asked, session,
    advance(ms: number): void { now += ms; for (const tick of ticks) tick(); },
    set busy(value: boolean) { idle = !value; },
    get stopped(): number { return stopped; },
    async limit(message = "Codex error: The usage limit has been reached"): Promise<void> {
      await emit("agent_end", { messages: [failed(message)] });
      await emit("agent_settled");
      await new Promise((done) => setTimeout(done, 0));
    },
  };
}
const codexEvent = (percent: number, minutes: number) => ({ data: { type: "codex.rate_limits", rate_limits: { limit_reached: percent >= 100, primary: { used_percent: percent, window_minutes: 300, reset_at: (base + minutes * 60_000) / 1000 } } } });

// La cuenta atrás avanza sin respuestas nuevas y la ventana reiniciada vuelve a 0 %.
{
  const h = harness(undefined);
  await h.emit("session_start");
  await h.emit("provider_stream_event", codexEvent(80, 125));
  assert.equal(h.status.get("nein-usage"), "Codex 5h 80% (2h 5m)");
  h.advance(65 * 60_000);
  assert.equal(h.status.get("nein-usage"), "Codex 5h 80% (1h 0m)");
  h.advance(61 * 60_000);
  assert.equal(h.status.get("nein-usage"), "Codex 5h 0%");
  await h.emit("session_shutdown");
  assert.equal(h.stopped, 1, "cerrar la sesión para el reloj");
}

// La última lectura se recuerda: otra sesión la enseña al abrir, antes de la primera respuesta,
// y recoge la que otra sesión abierta deje mientras tanto.
{
  const disk: Remembered[] = [];
  const first = harness(undefined, { disk });
  await first.emit("session_start");
  assert.equal(first.status.get("nein-usage"), undefined, "sin nada guardado no hay línea");
  await first.emit("provider_stream_event", codexEvent(40, 125));
  assert.deepEqual(disk, [{ reading: codex(40, base + 125 * 60_000), at: base }]);
  const second = harness(undefined, { disk });
  await second.emit("session_start");
  assert.equal(second.status.get("nein-usage"), "Codex 5h 40% (2h 5m)");
  // Claude responde en la segunda; la primera lo ve en su siguiente vuelta de reloj.
  await second.emit("after_provider_response", { headers: { "anthropic-ratelimit-unified-5h-utilization": "0.08", "anthropic-ratelimit-unified-5h-reset": String((base + 3600_000) / 1000) } });
  assert.equal(second.status.get("nein-usage"), "Codex 5h 40% (2h 5m) │ Claude 5h 8% (1h 0m)");
  first.advance(60_000);
  assert.equal(first.status.get("nein-usage"), "Codex 5h 40% (2h 4m) │ Claude 5h 8% (59m)");
  // Lo guardado más viejo que lo que la sesión ya midió no lo pisa.
  await first.emit("provider_stream_event", codexEvent(55, 125));
  disk.splice(0, disk.length, { reading: codex(41, base + 125 * 60_000), at: base });
  first.advance(30_000);
  assert.match(first.status.get("nein-usage") ?? "", /^Codex 5h 55%/);
}

// Un límite recordado de otra sesión no avisa ni pregunta por sí solo en esta.
{
  const h = harness(0, { disk: [{ reading: codex(100, base + 3600_000), at: base - 60_000 }] });
  await h.emit("session_start");
  assert.equal(h.status.get("nein-usage"), "Codex 5h 100% (1h 0m)");
  assert.deepEqual(h.notices, []);
  assert.equal(h.asked.length, 0);
}

// Aceptar: pregunta una vez y continúa un minuto después del reinicio, no antes.
{
  const h = harness(0);
  await h.emit("session_start");
  await h.emit("provider_stream_event", codexEvent(100, 130));
  await h.limit();
  assert.equal(h.asked.length, 1);
  assert.match(h.asked[0]!.title, /Codex/);
  assert.equal(h.asked[0]!.options[0], "Continuar a las 14:36 (en 2h 11m)");
  assert.match(h.status.get("nein-resume") ?? "", /^continúa a las 14:36/);
  h.advance(130 * 60_000);
  assert.deepEqual(h.sent, [], "aún dentro del margen");
  h.advance(60_000);
  assert.deepEqual(h.sent, ["Continúa donde lo dejaste: el límite de uso se ha restablecido."]);
  assert.equal(h.status.get("nein-resume"), undefined);
  h.advance(10 * 60_000);
  assert.equal(h.sent.length, 1, "una sola continuación");
  // El turno enviado vuelve a chocar: se pregunta otra vez.
  await h.emit("input", { source: "extension" });
  await h.emit("provider_stream_event", codexEvent(100, 300));
  await h.limit();
  assert.equal(h.asked.length, 2);
}

// Rechazar, escribir antes de la hora u ocupar la sesión no envía nada.
for (const cancel of ["rechaza", "escribe", "ocupada"] as const) {
  const h = harness(cancel === "rechaza" ? 1 : 0);
  await h.emit("session_start");
  await h.emit("provider_stream_event", codexEvent(100, 30));
  await h.limit();
  if (cancel === "escribe") await h.emit("input", { source: "interactive" });
  if (cancel === "ocupada") h.busy = true;
  h.advance(40 * 60_000);
  assert.deepEqual(h.sent, [], cancel);
  assert.equal(h.status.get("nein-resume"), undefined, cancel);
}

// Sin hora conocida no se puede programar: se dice y no se pregunta.
{
  const h = harness(0);
  await h.emit("session_start");
  await h.limit();
  assert.equal(h.asked.length, 0);
  assert.match(h.notices.join("\n"), /no se sabe cuándo/);
}

// Un error que no es de cuota no pregunta.
{
  const h = harness(0);
  await h.emit("session_start");
  await h.emit("provider_stream_event", codexEvent(40, 30));
  await h.limit("connection reset");
  assert.equal(h.asked.length, 0);
}

// [FLOW] Cambiar de perfil en vez de esperar.
const choice = (model: string, thinking = "high") => ({ model, thinking });
const table = (name: string, principal: string, route: string): ProfileTable => ({
  name, principal: choice(principal, "medium"),
  routing: Object.fromEntries(CLASSES.map((clase) => [clase, choice(route, clase === "riesgo" ? "xhigh" : "high")])) as RoutingTable,
});
const tables = [
  table("gpt barato", "nein/auto", "openai-codex/gpt-6-luna"),
  table("mixto", "nein/auto", "claude-bridge/claude-opus-5-5"),
  table("todo claude", "claude-bridge/claude-fable-5-2", "claude-bridge/claude-fable-5-2"),
];

// Solo sirven los perfiles que responden con otra suscripción, y que no esté agotada también.
assert.deepEqual(alternatives(tables, "riesgo", "Codex", new Map(), base).map((option) => [option.profile.name, option.target]), [
  ["mixto", choice("claude-bridge/claude-opus-5-5", "xhigh")],
  ["todo claude", choice("claude-bridge/claude-fable-5-2", "medium")],
]);
assert.deepEqual(alternatives(tables, "riesgo", "Claude", new Map(), base).map((option) => option.profile.name), ["gpt barato"]);
const claudeOut: Reading = { provider: "Claude", reached: true, overage: false, windows: [{ label: "5h", percent: 100, resetsAt: base + 3600_000 }] };
assert.deepEqual(alternatives(tables, "riesgo", "Codex", new Map([["Claude", claudeOut]]), base), [], "con las dos agotadas no hay a dónde ir");
assert.equal(alternatives(tables, "riesgo", "Codex", new Map([["Claude", claudeOut]]), base + 2 * 3600_000).length, 2, "una lectura agotada cuya ventana ya pasó no cuenta");

// Con nein/auto, el encargo sigue en su clase con la tabla del perfil: el modelo de la sesión no cambia.
{
  const h = harness(1, { tables, clase: "riesgo" });
  await h.emit("session_start");
  await h.emit("provider_stream_event", codexEvent(100, 130));
  await h.limit();
  assert.deepEqual(h.asked[0]!.options, [
    "Continuar a las 14:36 (en 2h 11m)",
    "Cambiar al perfil «mixto» y seguir ahora (claude-opus-5-5 · xhigh)",
    "Cambiar al perfil «todo claude» y seguir ahora (claude-fable-5-2 · medium)",
    "No, lo retomo yo",
  ]);
  assert.match(h.asked[0]!.title, /relee la conversación sin caché/);
  assert.deepEqual([h.session.model, h.session.routing?.riesgo], ["nein/auto", choice("claude-bridge/claude-opus-5-5", "xhigh")]);
  assert.deepEqual(h.sent, ["Continúa donde lo dejaste."]);
  assert.equal(h.status.get("nein-profile"), "perfil «mixto» en esta sesión");
  assert.match(h.notices.at(-1) ?? "", /perfil «mixto».*El perfil activo no cambia/s);
  h.advance(200 * 60_000);
  assert.equal(h.sent.length, 1, "cambiar de perfil no programa además la continuación");
  // El aviso dura mientras la sesión siga con el principal del perfil: elegir otro modelo a mano lo retira.
  await h.emit("model_select", { model: { provider: "nein", id: "auto" } });
  assert.equal(h.status.get("nein-profile"), "perfil «mixto» en esta sesión");
  await h.emit("model_select", { model: { provider: "openai-codex", id: "gpt-6-luna" } });
  assert.equal(h.status.get("nein-profile"), undefined);
}

// Un perfil con modelo fijo cambia el modelo de la sesión, con su esfuerzo.
{
  const h = harness(2, { tables, clase: "riesgo" });
  await h.emit("session_start");
  await h.emit("provider_stream_event", codexEvent(100, 130));
  await h.limit();
  assert.deepEqual([h.session.model, h.session.thinking, h.session.routing], ["claude-bridge/claude-fable-5-2", "medium", undefined]);
  assert.deepEqual(h.sent, ["Continúa donde lo dejaste."]);
}

// Una sesión con modelo fijo que pasa a un perfil de nein/auto: entra el enrutador con la tabla del perfil.
{
  const h = harness(1, { tables, model: "openai-codex/gpt-6.2-sol" });
  await h.emit("session_start");
  await h.emit("provider_stream_event", codexEvent(100, 130));
  await h.limit();
  assert.equal(h.asked[0]!.options[1], "Cambiar al perfil «mixto» y seguir ahora (claude-opus-5-5 · high)", "sin encargo enrutado cuenta la clase ordinaria");
  assert.deepEqual([h.session.model, h.session.routing?.ordinario.model], ["nein/auto", "claude-bridge/claude-opus-5-5"]);
  assert.deepEqual(h.sent, ["Continúa donde lo dejaste."]);
}

// Sin hora conocida ya no solo se avisa: se puede cambiar, aunque no programar.
{
  const h = harness(0, { tables, clase: "ordinario" });
  await h.emit("session_start");
  await h.limit();
  assert.deepEqual(h.asked[0]!.options.map((option) => option.slice(0, 21)), ["Cambiar al perfil «mi", "Cambiar al perfil «to", "No, lo retomo yo"]);
  assert.match(h.asked[0]!.title, /no se sabe cuándo se restablece/);
  assert.deepEqual(h.sent, ["Continúa donde lo dejaste."]);
}

// Rechazar o escribir mientras se pregunta no cambia nada; esperar sigue funcionando con perfiles a la vista.
for (const [answer, typed] of [[3, false], [1, true], [0, false]] as const) {
  const h = harness(answer, { tables, clase: "riesgo", slow: typed });
  await h.emit("session_start");
  await h.emit("provider_stream_event", codexEvent(100, 30));
  if (typed) {
    await h.emit("agent_end", { messages: [failed("Codex error: The usage limit has been reached")] });
    await h.emit("agent_settled");
    await h.emit("input", { source: "interactive" });
    await new Promise((done) => setTimeout(done, 20));
  } else await h.limit();
  assert.deepEqual([h.session.model, h.session.routing, h.status.get("nein-profile")], ["nein/auto", undefined, undefined], String(answer));
  h.advance(40 * 60_000);
  assert.deepEqual(h.sent, answer === 0 ? ["Continúa donde lo dejaste: el límite de uso se ha restablecido."] : [], String(answer));
}

// Un modelo fuera del catálogo, o que Pi no acepta, se dice y no se envía nada.
for (const setup of [{ missing: ["claude-bridge/claude-fable-5-2"] }, { refuses: true }, { missing: ["claude-bridge/claude-opus-5-5"], pick: 1 }]) {
  const h = harness(setup.pick ?? 2, { tables, clase: "riesgo", ...setup });
  await h.emit("session_start");
  await h.emit("provider_stream_event", codexEvent(100, 30));
  await h.limit();
  assert.match(h.notices.at(-1) ?? "", /No puedo pasar a claude-bridge\/claude-(fable-5-2|opus-5-5)/, JSON.stringify(setup));
  assert.deepEqual([h.sent, h.session.model, h.session.routing, h.status.get("nein-profile")], [[], "nein/auto", undefined, undefined], JSON.stringify(setup));
}

console.log("usage resume: cuenta atrás viva, pregunta tras el límite, continuación a la hora y cambio de perfil");
