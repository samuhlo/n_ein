import { strict as assert } from "node:assert";
import { readingFrom, readingFromEvent, reachedNotice, remembered, rememberText, statusText } from "../pi-package/extensions/usage-core.ts";

const now = Date.UTC(2026, 10, 3, 12, 0, 0);
const seconds = (ms: number) => String(Math.floor(ms / 1000));

// Codex: porcentaje, duración en minutos y reinicio en segundos Unix.
const codex = readingFrom({
  "X-Codex-Primary-Used-Percent": "23.4",
  "x-codex-primary-window-minutes": "300",
  "x-codex-primary-reset-at": seconds(now + 65 * 60_000),
  "x-codex-secondary-used-percent": "40",
  "x-codex-secondary-window-minutes": "10080",
});
assert.deepEqual(codex?.windows.map((w) => [w.label, Math.round(w.percent)]), [["5h", 23], ["sem", 40]]);
assert.equal(codex?.provider, "Codex");
assert.equal(codex?.reached, false);

// Claude Pro/Max (y el puente): fracción 0..1 por ventana.
const claude = readingFrom({
  "anthropic-ratelimit-unified-5h-utilization": "0.82",
  "anthropic-ratelimit-unified-5h-reset": seconds(now + 2 * 3600_000),
  "anthropic-ratelimit-unified-7d-utilization": "0.031",
  "anthropic-ratelimit-unified-status": "allowed",
});
assert.deepEqual(claude?.windows.map((w) => [w.label, Math.round(w.percent)]), [["5h", 82], ["sem", 3]]);
assert.equal(claude?.provider, "Claude");

// Lo que no es una lectura no inventa ventanas.
assert.equal(readingFrom({ "content-type": "text/event-stream" }), undefined);
assert.equal(readingFrom({ "x-codex-primary-used-percent": "12" }), undefined, "sin duración no hay ventana");
assert.equal(readingFrom({ "x-codex-primary-used-percent": "abc", "x-codex-primary-window-minutes": "300" }), undefined);
assert.equal(readingFrom({ "anthropic-ratelimit-unified-5h-utilization": "" }), undefined);

// Una línea con los dos proveedores; cada ventana dice cuánto falta para su reinicio, si se sabe.
assert.equal(statusText([codex!, claude!], now), "Codex 5h 23% (1h 5m) · sem 40% │ Claude 5h 82% (2h 0m) · sem 3%");
// Una ventana ya reiniciada vale 0 hasta la próxima respuesta.
assert.equal(statusText([claude!], now + 3 * 3600_000), "Claude 5h 0% · sem 3%");
assert.equal(statusText([], now), undefined);

// Ventana agotada: aviso con la salida, sin cambiar de modelo.
const exhausted = readingFrom({
  "anthropic-ratelimit-unified-5h-utilization": "1",
  "anthropic-ratelimit-unified-5h-reset": seconds(now + 30 * 60_000),
  "anthropic-ratelimit-unified-status": "rejected",
})!;
assert.equal(exhausted.reached, true);
assert.match(reachedNotice(exhausted, now), /Claude.*30m.*\[sol high\].*\/nein:models/s);
assert.equal(exhausted.overage, false);
assert.doesNotMatch(reachedNotice(exhausted, now), /uso extra/);
// Rechazada pero servida con uso extra: se cobra aparte, y solo esta cabecera lo dice.
const paid = readingFrom({
  "anthropic-ratelimit-unified-5h-utilization": "1",
  "anthropic-ratelimit-unified-status": "rejected",
  "anthropic-ratelimit-unified-overage-status": "allowed",
})!;
assert.equal(paid.overage, true);
assert.match(statusText([paid], now)!, /uso extra/);
assert.match(reachedNotice(paid, now), /uso extra/);
const codexOut = readingFrom({ "x-codex-primary-used-percent": "100", "x-codex-primary-window-minutes": "300", "x-codex-rate-limit-reached-type": "primary" })!;
assert.equal(codexOut.reached, true);
assert.match(reachedNotice(codexOut, now), /Codex.*\/nein:models/s);

// Codex por WebSocket no devuelve cabeceras: la misma lectura viaja en el flujo. Evento real de Pi 1.7.0.
const streamed = readingFromEvent({
  type: "codex.rate_limits",
  plan_type: "plus",
  rate_limits: {
    allowed: true,
    limit_reached: false,
    primary: { used_percent: 9, window_minutes: 300, reset_after_seconds: 7706, reset_at: Math.floor((now + 65 * 60_000) / 1000) },
    secondary: { used_percent: 1, window_minutes: 10080, reset_after_seconds: 560434, reset_at: Math.floor((now + 6 * 86_400_000) / 1000) },
  },
  code_review_rate_limits: null,
  credits: { has_credits: false, unlimited: false, balance: "0" },
})!;
assert.equal(streamed.provider, "Codex");
assert.equal(streamed.reached, false);
assert.deepEqual(streamed.windows.map((w) => [w.label, w.percent, w.resetsAt]), [["5h", 9, now + 65 * 60_000], ["sem", 1, now + 6 * 86_400_000]]);
assert.equal(statusText([streamed], now), "Codex 5h 9% (1h 5m) · sem 1% (6d 0h)");
// Una sola ventana medida es una lectura; la que falta no se inventa.
assert.deepEqual(readingFromEvent({ type: "codex.rate_limits", rate_limits: { primary: { used_percent: 80, window_minutes: 300 }, secondary: null } })?.windows, [{ label: "5h", percent: 80, resetsAt: undefined }]);
const streamedOut = readingFromEvent({ type: "codex.rate_limits", rate_limits: { limit_reached: true, primary: { used_percent: 97, window_minutes: 300 } } })!;
assert.equal(streamedOut.reached, true, "Codex dice que el límite se alcanzó aunque el porcentaje no llegue a 100");
assert.match(reachedNotice(streamedOut, now), /Codex.*\/nein:models/s);
// El resto del flujo no es una lectura: los trozos de texto pasan por aquí uno a uno.
for (const other of [
  { type: "response.output_text.delta", delta: "hola" },
  { type: "codex.response.metadata", headers: { "x-codex-turn-state": "x" } },
  { type: "codex.rate_limits" },
  { type: "codex.rate_limits", rate_limits: { primary: { used_percent: "9", window_minutes: 300 } } },
  { type: "codex.rate_limits", rate_limits: { primary: { used_percent: 9 } } },
  null, "codex.rate_limits", 7,
]) assert.equal(readingFromEvent(other), undefined, JSON.stringify(other));

// La última lectura se recuerda entre sesiones: vuelve tal cual, con su hora.
const kept = remembered(rememberText([{ reading: claude!, at: now }, { reading: streamed, at: now - 60_000 }]), now + 3600_000);
assert.deepEqual(kept, [{ reading: claude!, at: now }, { reading: streamed, at: now - 60_000 }]);
assert.equal(statusText(kept.map((entry) => entry.reading), now + 3600_000), "Claude 5h 82% (1h 0m) · sem 3% │ Codex 5h 9% (5m) · sem 1% (5d 23h)");
// Un límite recordado solo sigue en pie mientras su ventana no se haya reiniciado.
const out = remembered(rememberText([{ reading: exhausted, at: now }]), now + 10 * 60_000)[0]!;
assert.equal(out.reading.reached, true);
assert.equal(remembered(rememberText([{ reading: exhausted, at: now }]), now + 31 * 60_000)[0]!.reading.reached, false);
// Pasada una semana ya no dice nada de la cuota de hoy.
assert.deepEqual(remembered(rememberText([{ reading: claude!, at: now }]), now + 8 * 86_400_000), []);
// Un fichero roto o de otra forma no inventa lecturas ni tumba la sesión.
for (const broken of ["", "{", "[]", '{"readings":7}', '{"readings":[{"at":1}]}', '{"readings":[{"at":"x","reading":{}}]}',
  JSON.stringify({ readings: [{ at: now, reading: { provider: "Otro", windows: [{ label: "5h", percent: 3 }], reached: false, overage: false } }] }),
  JSON.stringify({ readings: [{ at: now, reading: { provider: "Codex", windows: [{ label: "5h", percent: "3" }], reached: false, overage: false } }] }),
  JSON.stringify({ readings: [{ at: now, reading: { provider: "Codex", windows: [], reached: false, overage: false } }] }),
]) assert.deepEqual(remembered(broken, now), [], broken);

console.log("usage: cabeceras y eventos del flujo de Codex, cabeceras de Claude, línea de estado y aviso de cuota agotada");
