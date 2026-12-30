// =============================================================================
// [DATA] CUOTA DE LAS SUSCRIPCIONES
// Codex y Claude informan del consumo en las cabeceras de cada respuesta; el
// puente de Claude reenvía las suyas con los mismos nombres. Codex, cuando
// responde por WebSocket, lo manda como un evento más del flujo. Solo se
// muestra lo que el proveedor midió: sin duración o sin porcentaje no hay ventana.
// La última lectura de cada uno se recuerda en disco para la sesión siguiente.
// =============================================================================

import { until } from "../claude-plugin/hooks/meter-core.ts";
import type { ModelChoice, ProfileTable } from "../models.ts";
import { ROUTER_MODEL, type JobClass } from "../router.ts";

export type UsageWindow = { label: string; percent: number; resetsAt?: number };
/** `overage`: Claude rechazó por cuota y aun así responde con uso extra, que se cobra aparte. */
export type Reading = { provider: "Codex" | "Claude"; windows: UsageWindow[]; reached: boolean; overage: boolean };

const CODEX = "x-codex-";
const CLAUDE = "anthropic-ratelimit-unified-";
// Una lectura más vieja que la ventana más larga ya no dice nada de la cuota de hoy.
const REMEMBER_MS = 7 * 86_400_000;

function labelFor(minutes: number): string {
  if (minutes === 300) return "5h";
  if (minutes === 10_080) return "sem";
  if (minutes % 1440 === 0) return `${minutes / 1440}d`;
  return minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`;
}

const number = (value: string | undefined) => (value === undefined || value.trim() === "" ? Number.NaN : Number(value));
const resetAt = (value: string | undefined) => {
  const seconds = number(value);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined;
};

function codexWindow(headers: Record<string, string>, kind: "primary" | "secondary"): UsageWindow | undefined {
  const percent = number(headers[`${CODEX}${kind}-used-percent`]);
  const minutes = number(headers[`${CODEX}${kind}-window-minutes`]);
  if (!Number.isFinite(percent) || !Number.isFinite(minutes) || minutes <= 0) return undefined;
  return { label: labelFor(minutes), percent, resetsAt: resetAt(headers[`${CODEX}${kind}-reset-at`]) };
}

/** La lectura de una respuesta, o nada si sus cabeceras no traen cuota. */
export function readingFrom(raw: Record<string, string>): Reading | undefined {
  const headers = Object.fromEntries(Object.entries(raw).map(([key, value]) => [key.toLowerCase(), value]));
  const codex = [codexWindow(headers, "primary"), codexWindow(headers, "secondary")].filter((w): w is UsageWindow => w !== undefined);
  if (codex.length > 0) {
    const reached = Boolean(headers[`${CODEX}rate-limit-reached-type`]) || codex.some((w) => w.percent >= 100);
    return { provider: "Codex", windows: codex, reached, overage: false };
  }
  const claude = (
    [["5h", "5h"], ["7d", "sem"]] as const
  ).flatMap(([key, label]) => {
    const fraction = number(headers[`${CLAUDE}${key}-utilization`]);
    return Number.isFinite(fraction) ? [{ label, percent: fraction * 100, resetsAt: resetAt(headers[`${CLAUDE}${key}-reset`]) }] : [];
  });
  if (claude.length === 0) return undefined;
  const reached = headers[`${CLAUDE}status`] === "rejected";
  const overage = reached && /^allowed/.test(headers[`${CLAUDE}overage-status`] ?? "");
  return { provider: "Claude", windows: claude, reached, overage };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function streamedWindow(value: unknown): UsageWindow | undefined {
  if (!isRecord(value)) return undefined;
  const { used_percent: percent, window_minutes: minutes, reset_at: reset } = value;
  if (typeof percent !== "number" || typeof minutes !== "number" || !Number.isFinite(percent) || !Number.isFinite(minutes) || minutes <= 0) return undefined;
  return { label: labelFor(minutes), percent, resetsAt: typeof reset === "number" && reset > 0 ? reset * 1000 : undefined };
}

/**
 * La lectura que Codex manda dentro del flujo (`codex.rate_limits`), o nada si el evento es otro.
 * Por WebSocket, que es como Pi habla con Codex por defecto, la respuesta no trae cabeceras.
 */
export function readingFromEvent(data: unknown): Reading | undefined {
  if (!isRecord(data) || data.type !== "codex.rate_limits" || !isRecord(data.rate_limits)) return undefined;
  const limits = data.rate_limits;
  const windows = [streamedWindow(limits.primary), streamedWindow(limits.secondary)].filter((w): w is UsageWindow => w !== undefined);
  if (windows.length === 0) return undefined;
  return { provider: "Codex", windows, reached: limits.limit_reached === true || windows.some((w) => w.percent >= 100), overage: false };
}

function windowText(window: UsageWindow, now: number): string {
  // Una ventana ya reiniciada vale 0 hasta que la próxima respuesta la vuelva a medir.
  const expired = window.resetsAt !== undefined && window.resetsAt <= now;
  const percent = expired ? 0 : Math.round(Math.min(Math.max(window.percent, 0), 100));
  const reset = !expired && window.resetsAt !== undefined ? ` (${until(window.resetsAt - now)})` : "";
  return `${window.label} ${percent}%${reset}`;
}

/** «Codex 5h 23% (1h 5m) · sem 40% │ Claude 5h 82% (2h 0m)», o nada si aún no hay lecturas. */
export function statusText(readings: readonly Reading[], now: number): string | undefined {
  if (readings.length === 0) return undefined;
  return readings
    .map((reading) => `${reading.provider} ${reading.windows.map((w) => windowText(w, now)).join(" · ")}${reading.overage ? " · uso extra" : ""}`)
    .join(" │ ");
}

/** Una lectura y cuándo se tomó: lo que se guarda para la sesión siguiente y las que están abiertas. */
export type Remembered = { reading: Reading; at: number };

function windowFrom(value: unknown): UsageWindow | undefined {
  if (!isRecord(value)) return undefined;
  const { label, percent, resetsAt } = value;
  if (typeof label !== "string" || typeof percent !== "number" || !Number.isFinite(percent)) return undefined;
  if (resetsAt !== undefined && (typeof resetsAt !== "number" || !Number.isFinite(resetsAt))) return undefined;
  return { label, percent, resetsAt };
}

function rememberedFrom(value: unknown, now: number): Remembered | undefined {
  if (!isRecord(value) || typeof value.at !== "number" || !isRecord(value.reading)) return undefined;
  const { provider, windows, reached, overage } = value.reading;
  if ((provider !== "Codex" && provider !== "Claude") || !Array.isArray(windows) || windows.length === 0) return undefined;
  if (now - value.at > REMEMBER_MS) return undefined;
  const read = windows.map(windowFrom);
  if (!read.every((w): w is UsageWindow => w !== undefined)) return undefined;
  // BLINDAJE -> Un límite guardado no sobrevive a su ventana: tras el reinicio, un error cualquiera no es de cuota.
  const inForce = reached === true && read.some((w) => w.resetsAt !== undefined && w.resetsAt > now);
  return { at: value.at, reading: { provider, windows: read, reached: inForce, overage: overage === true } };
}

/** Las lecturas guardadas que aún valen. Lo ilegible o caducado se ignora: nunca tumba la sesión. */
export function remembered(text: string, now: number): Remembered[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.readings)) return [];
  return parsed.readings.flatMap((entry) => rememberedFrom(entry, now) ?? []);
}

export function rememberText(entries: readonly Remembered[]): string {
  return `${JSON.stringify({ readings: entries }, null, 2)}\n`;
}

const PROVIDERS: Record<string, Reading["provider"]> = {
  "openai-codex": "Codex", openai: "Codex", "claude-bridge": "Claude", anthropic: "Claude",
};
// Errores de cuota con reinicio en horas. Los transitorios (sobrecarga, red) ya los reintenta Pi.
// Claude lo dice en sus cabeceras (`reached`), no en el texto: un «rejected» suelto puede ser otro rechazo.
const LIMIT = /usage limit|usage_limit|limit has been reached|rate_limit_exceeded|quota/i;
const TRY_AGAIN = /try again in ~?(\d+)\s*min/i;

export type Alternative = { profile: ProfileTable; target: ModelChoice };

/**
 * Los perfiles a los que tiene sentido pasar cuando una suscripción corta el turno: los que
 * responderían con otra que no esté agotada también. Con nein/auto responde el modelo de la
 * clase del encargo; con un principal fijo, ese.
 */
export function alternatives(
  tables: readonly ProfileTable[], clase: JobClass, limited: Reading["provider"],
  readings: ReadonlyMap<Reading["provider"], Reading>, now: number,
): Alternative[] {
  return tables.flatMap((profile) => {
    const target = profile.principal.model === ROUTER_MODEL ? profile.routing[clase] : profile.principal;
    const subscription = PROVIDERS[target.model.slice(0, target.model.indexOf("/"))];
    if (subscription === limited) return [];
    const reading = subscription ? readings.get(subscription) : undefined;
    // Una lectura agotada cuyas ventanas ya se reiniciaron es vieja: esa suscripción vuelve a responder.
    const expired = reading !== undefined && reading.windows.length > 0 && reading.windows.every((w) => w.resetsAt !== undefined && w.resetsAt <= now);
    return reading?.reached && !expired ? [] : [{ profile, target }];
  });
}

export type LimitStop = { provider: Reading["provider"]; resetsAt: number | undefined };
type StoppedMessage = { role?: string; stopReason?: string; errorMessage?: string; provider?: string };

/** Si el turno acabó por la cuota, de qué suscripción y cuándo se restablece, si se sabe. */
export function limitStop(message: StoppedMessage | undefined, readings: ReadonlyMap<Reading["provider"], Reading>, now: number): LimitStop | undefined {
  if (message?.role !== "assistant" || message.stopReason !== "error") return undefined;
  const provider = PROVIDERS[message.provider ?? ""];
  if (!provider) return undefined;
  const reading = readings.get(provider);
  if (!LIMIT.test(message.errorMessage ?? "") && !reading?.reached) return undefined;
  const minutes = TRY_AGAIN.exec(message.errorMessage ?? "");
  if (minutes) return { provider, resetsAt: now + Number(minutes[1]) * 60_000 };
  // La ventana más llena con reinicio futuro es la que bloquea.
  const fullest = (reading?.windows ?? []).filter((w) => w.resetsAt !== undefined && w.resetsAt > now).sort((a, b) => b.percent - a.percent)[0];
  return { provider, resetsAt: fullest?.resetsAt };
}

const DAYS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

/** «a las 14:35 (en 2h 10m)», o con el día si no es hoy: «el dom 20 a las 12:25 (en 3d 0h)». */
export function whenText(at: number, now: number): string {
  const date = new Date(at);
  const clock = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  const today = new Date(now).toDateString() === date.toDateString();
  const day = today ? "" : `el ${DAYS[date.getDay()]} ${date.getDate()} `;
  return `${day}a las ${clock} (en ${until(at - now)})`;
}

/** Qué pasa y cómo seguir; el modelo nunca cambia por su cuenta. */
export function reachedNotice(reading: Reading, now: number): string {
  const fullest = [...reading.windows].sort((a, b) => b.percent - a.percent)[0];
  const reset = fullest?.resetsAt !== undefined && fullest.resetsAt > now ? `; se reinicia en ${until(fullest.resetsAt - now)}` : "";
  const paid = reading.overage ? " Las respuestas se están cobrando como uso extra." : "";
  return reading.provider === "Claude"
    ? `Cuota de Claude agotada${reset}.${paid} Para seguir sin Opus, escribe [sol high] al principio del mensaje o elige otro modelo en /nein:models.`
    : `Cuota de Codex agotada${reset}. Los modelos de OpenAI no responderán hasta entonces; /nein:models permite elegir otro modelo.`;
}
