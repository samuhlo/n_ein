// =============================================================================
// [UI] MEDIDORES DE CUOTA EN PI
// La última lectura de cada suscripción, en la línea de estado. Agotar una
// ventana avisa una vez con la salida; el modelo no cambia por su cuenta.
// =============================================================================

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { readingFrom, readingFromEvent, reachedNotice, statusText, type Reading } from "./usage-core.ts";

export default function (pi: ExtensionAPI) {
  const readings = new Map<Reading["provider"], Reading>();
  const warned = new Set<Reading["provider"]>();
  const record = (reading: Reading | undefined, ctx: ExtensionContext): void => {
    if (!reading) return;
    readings.set(reading.provider, reading);
    if (!ctx.hasUI) return;
    const now = Date.now();
    ctx.ui.setStatus("nein-usage", statusText([...readings.values()], now));
    if (!reading.reached) warned.delete(reading.provider);
    else if (!warned.has(reading.provider)) {
      warned.add(reading.provider);
      ctx.ui.notify(reachedNotice(reading, now), "warning");
    }
  };
  pi.on("after_provider_response", (event, ctx) => record(readingFrom(event.headers), ctx));
  // Codex por WebSocket no pasa por las cabeceras: su lectura llega entre los eventos del flujo.
  pi.on("provider_stream_event", (event, ctx) => record(readingFromEvent(event.data), ctx));
}
