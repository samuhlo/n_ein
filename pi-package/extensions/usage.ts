// =============================================================================
// [UI] MEDIDORES DE CUOTA EN PI
// La última lectura de cada suscripción, en la línea de estado, con la cuenta
// atrás al día. Agotar una ventana avisa una vez con la salida; el modelo no
// cambia por su cuenta. Si el límite corta un turno, se ofrece seguir solo
// cuando la cuota se restablezca, o pasar ya a un perfil de modelos que
// responda con otra suscripción. Ese cambio vale solo para esta sesión. La
// última lectura de cada suscripción queda en disco: la sesión siguiente y las
// que estén abiertas la enseñan sin esperar a que ese proveedor les responda.
// =============================================================================

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { channelDir, otherProfiles, type ProfileTable } from "../models.ts";
import { ROUTE_QUERY, ROUTER_MODEL, SESSION_ROUTING, type JobClass } from "../router.ts";
import { alternatives, limitStop, readingFrom, readingFromEvent, reachedNotice, remembered, rememberText, statusText, whenText, type Alternative, type LimitStop, type Reading, type Remembered } from "./usage-core.ts";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** El reloj, inyectable para probar horas sin esperarlas. `every` devuelve cómo pararlo. */
export type Clock = { now: () => number; every: (fn: () => void, ms: number) => () => void };

/** Dónde se recuerda la última lectura de cada suscripción; `save` guarda la de un proveedor. */
export type Store = { load: () => Remembered[]; save: (entry: Remembered) => void };

const TICK_MS = 30_000;
// Un minuto después del reinicio: el proveedor puede tardar en volver a aceptar.
const MARGIN_MS = 60_000;
const CONTINUE = "Continúa donde lo dejaste: el límite de uso se ha restablecido.";
const CONTINUE_NOW = "Continúa donde lo dejaste.";
const DECLINE = "No, lo retomo yo";
// El selector tiene que leerse de un vistazo: esperar, unos pocos perfiles y no.
const MAX_ALTERNATIVES = 3;

/** Unos ajustes que no se entienden no impiden ofrecer la espera. */
function savedProfiles(): ProfileTable[] {
  try {
    return otherProfiles(packageRoot);
  } catch {
    return [];
  }
}

const modelOf = (id: string): [provider: string, model: string] => [id.slice(0, id.indexOf("/")), id.slice(id.indexOf("/") + 1)];

const realClock: Clock = {
  now: Date.now,
  every(fn, ms) {
    const timer = setInterval(fn, ms);
    timer.unref?.();
    return () => clearInterval(timer);
  },
};

const noStore: Store = { load: () => [], save: () => {} };

/** Lecturas del canal en un fichero, compartido por todas sus sesiones. */
export function fileStore(path: string, now: () => number = Date.now): Store {
  const load = (): Remembered[] => {
    try {
      return remembered(readFileSync(path, "utf8"), now());
    } catch {
      return [];
    }
  };
  return {
    load,
    save(entry) {
      // BLINDAJE -> La cuota es un adorno del turno: si el disco falla, el turno sigue.
      try {
        const entries = [...load().filter((kept) => kept.reading.provider !== entry.reading.provider), entry];
        mkdirSync(dirname(path), { recursive: true });
        // Por un temporal y un renombrado: otra sesión nunca lee el fichero a medias.
        const partial = `${path}.${process.pid}.tmp`;
        writeFileSync(partial, rememberText(entries));
        renameSync(partial, path);
      } catch {
        return;
      }
    },
  };
}

export function createUsage(pi: ExtensionAPI, clock: Clock = realClock, profiles: () => ProfileTable[] = savedProfiles, store: Store = noStore): void {
  const readings = new Map<Reading["provider"], Reading>();
  // Cuándo se tomó cada lectura: de lo guardado solo entra lo más nuevo que lo que ya se tiene.
  const takenAt = new Map<Reading["provider"], number>();
  const warned = new Set<Reading["provider"]>();
  let ui: ExtensionContext["ui"] | undefined;
  let idle: () => boolean = () => false;
  let stop: (() => void) | undefined;
  let stopped: LimitStop | undefined;
  let resumeAt: number | undefined;
  // El perfil al que pasó esta sesión tras un corte, con el modelo que le puso: mientras siga en él, se dice.
  let sessionProfile: { name: string; model: string } | undefined;
  // Cambia con cada entrada del usuario: una respuesta tardía al selector no programa nada.
  let generation = 0;

  const draw = (): void => {
    if (!ui) return;
    const now = clock.now();
    if (readings.size > 0) ui.setStatus("nein-usage", statusText([...readings.values()], now));
    ui.setStatus("nein-resume", resumeAt === undefined ? undefined : `continúa ${whenText(resumeAt, now)}`);
  };
  const adopt = (): void => {
    for (const { reading, at } of store.load()) {
      if (at <= (takenAt.get(reading.provider) ?? 0)) continue;
      readings.set(reading.provider, reading);
      takenAt.set(reading.provider, at);
    }
  };
  const cancel = (): void => {
    if (resumeAt === undefined) return;
    resumeAt = undefined;
    draw();
  };
  // [FLOW] El reloj de pared se consulta en cada vuelta: un temporizador largo se descuadra al suspender el equipo.
  const tick = (): void => {
    if (resumeAt !== undefined && clock.now() >= resumeAt) {
      resumeAt = undefined;
      // Si el usuario ya está trabajando, no se mete un mensaje en medio.
      if (idle()) void pi.sendUserMessage(CONTINUE);
    }
    adopt();
    draw();
  };
  const record = (reading: Reading | undefined, ctx: ExtensionContext): void => {
    if (!reading) return;
    readings.set(reading.provider, reading);
    takenAt.set(reading.provider, clock.now());
    store.save({ reading, at: clock.now() });
    if (!ctx.hasUI) return;
    ui = ctx.ui;
    draw();
    if (!reading.reached) warned.delete(reading.provider);
    else if (!warned.has(reading.provider)) {
      warned.add(reading.provider);
      ctx.ui.notify(reachedNotice(reading, clock.now()), "warning");
    }
  };
  // [FLOW] El perfil elegido rige esta sesión como si se hubiera abierto con él: su principal, y con
  // nein/auto su tabla. Primero se comprueba que el modelo existe; nada cambia si no se puede pasar.
  const switchTo = async (ctx: ExtensionContext, { profile, target }: Alternative): Promise<boolean> => {
    const refuse = (model: string): false => {
      ctx.ui.notify(`No puedo pasar a ${model}: no está en el catálogo o Pi no lo acepta; /login habilita su proveedor. La sesión sigue como estaba.`, "warning");
      return false;
    };
    if (!ctx.modelRegistry.find(...modelOf(target.model))) return refuse(target.model);
    const routed = profile.principal.model === ROUTER_MODEL;
    if (!ctx.model || `${ctx.model.provider}/${ctx.model.id}` !== profile.principal.model) {
      const model = ctx.modelRegistry.find(...modelOf(profile.principal.model));
      if (!model || !(await pi.setModel(model))) return refuse(profile.principal.model);
    }
    if (routed) pi.events.emit(SESSION_ROUTING, { routing: profile.routing });
    else pi.setThinkingLevel(profile.principal.thinking as never);
    return true;
  };
  const offer = async (ctx: ExtensionContext, limit: LimitStop): Promise<void> => {
    // El enrutador dice la clase del encargo; sin encargo enrutado cuenta la ordinaria.
    const routed: { clase?: JobClass } = {};
    pi.events.emit(ROUTE_QUERY, routed);
    const others = alternatives(profiles(), routed.clase ?? "ordinario", limit.provider, readings, clock.now()).slice(0, MAX_ALTERNATIVES);
    if (limit.resetsAt === undefined && others.length === 0) {
      ctx.ui.notify(`Límite de uso de ${limit.provider}: no se sabe cuándo se restablece, así que no puedo programar la continuación. Escribe cuando quieras seguir.`, "warning");
      return;
    }
    const at = limit.resetsAt === undefined ? undefined : limit.resetsAt + MARGIN_MS;
    const asked = generation;
    const wait = at === undefined ? [] : [`Continuar ${whenText(at, clock.now())}`];
    const change = others.map(({ profile, target }) => `Cambiar al perfil «${profile.name}» y seguir ahora (${modelOf(target.model)[1]} · ${target.thinking})`);
    const question = at === undefined
      ? `Límite de uso de ${limit.provider} alcanzado y no se sabe cuándo se restablece. ¿Cambio de modelos?`
      : others.length === 0
        ? `Límite de uso de ${limit.provider} alcanzado. ¿Sigo solo cuando se restablezca?`
        : `Límite de uso de ${limit.provider} alcanzado. ¿Sigo solo cuando se restablezca, o cambio de modelos?`;
    const cost = others.length === 0 ? "" : " El modelo nuevo relee la conversación sin caché.";
    const answer = await ctx.ui.select(question + cost, [...wait, ...change, DECLINE]);
    if (answer === undefined || answer === DECLINE || asked !== generation) return;
    if (answer === wait[0]) {
      resumeAt = at;
      draw();
      return;
    }
    const chosen = others[change.indexOf(answer)];
    if (!chosen || !ctx.isIdle() || !(await switchTo(ctx, chosen))) return;
    sessionProfile = { name: chosen.profile.name, model: chosen.profile.principal.model };
    ctx.ui.setStatus("nein-profile", `perfil «${chosen.profile.name}» en esta sesión`);
    ctx.ui.notify(`Esta sesión sigue con el perfil «${chosen.profile.name}» (${chosen.target.model} · ${chosen.target.thinking}). El perfil activo no cambia: otras sesiones y las nuevas siguen con él.`, "info");
    void pi.sendUserMessage(CONTINUE_NOW);
  };

  pi.on("session_start", (_event, ctx) => {
    if (!ctx.hasUI) return;
    ui = ctx.ui;
    // Otra sesión en el mismo proceso empieza con el perfil del canal: el enrutador también suelta su tabla.
    sessionProfile = undefined;
    ctx.ui.setStatus("nein-profile", undefined);
    idle = () => ctx.isIdle();
    stop = clock.every(tick, TICK_MS);
    adopt();
    draw();
  });
  pi.on("model_select", (event, ctx) => {
    // Elegir otro modelo a mano deja atrás el perfil de la sesión.
    if (!sessionProfile || `${event.model.provider}/${event.model.id}` === sessionProfile.model) return;
    sessionProfile = undefined;
    if (ctx.hasUI) ctx.ui.setStatus("nein-profile", undefined);
  });
  pi.on("session_shutdown", () => {
    stop?.();
    stop = undefined;
    ui = undefined;
  });
  pi.on("input", (event) => {
    if (event.source === "extension") return;
    generation++;
    cancel();
  });
  pi.on("agent_end", (event) => {
    stopped = limitStop(event.messages.at(-1), readings, clock.now());
  });
  pi.on("agent_settled", (_event, ctx) => {
    const limit = stopped;
    stopped = undefined;
    if (!limit || !ctx.hasUI || !ctx.isIdle()) return;
    // Sin esperar: el selector no debe retener el final del turno.
    void offer(ctx, limit).catch(() => {});
  });
  pi.on("after_provider_response", (event, ctx) => record(readingFrom(event.headers), ctx));
  // Codex por WebSocket no pasa por las cabeceras: su lectura llega entre los eventos del flujo.
  pi.on("provider_stream_event", (event, ctx) => record(readingFromEvent(event.data), ctx));
}

export default function (pi: ExtensionAPI): void {
  createUsage(pi, realClock, savedProfiles, fileStore(process.env.N_EIN_USAGE_FILE || join(channelDir(packageRoot), "usage.json")));
}
