// =============================================================================
// [UI] BUSCAR EN LA CONVERSACIÓN
// Un texto en lo que se ve, de lo más reciente a lo más antiguo. Ocupa el sitio
// de la entrada y no tapa la conversación: es una capa, no una vista.
// =============================================================================
import { body, maxScroll, room, scrollBy, total, WHEEL_LINES } from "./conversation.ts";
import { field, plainFoot } from "./screen.ts";
import type { Layer, Session } from "./session.ts";
import { dropLast, oneLine, strip } from "./text.ts";

/** Lo escrito, las líneas que lo contienen (la más reciente primero) y en cuál se está. */
export type Search = { query: string; hits: number[]; at: number };

function find(s: Session, search: Search, query: string): void {
  const wanted = query.toLowerCase();
  const lines = wanted.trim() ? body(s, total(s)).lines : [];
  Object.assign(search, { query, at: 0, hits: lines.flatMap((line, index) => (strip(line).toLowerCase().includes(wanted) ? [index] : [])).reverse() });
  show(s, search);
}

// La coincidencia en curso, con algo de lo anterior por encima.
function show(s: Session, search: Search): void {
  const hit = search.hits[search.at];
  if (hit === undefined) return;
  const lines = body(s, total(s)).lines.length, rows = room(s);
  s.scroll = Math.max(0, Math.min(lines - rows - Math.max(0, hit - Math.floor(rows / 3)), maxScroll(s)));
}

export const searchLayer: Layer = {
  paste: (s, text) => find(s, s.search!, s.search!.query + oneLine(text)),
  // La rueda sigue siendo de la conversación: se busca para leer.
  wheel: (s, step) => scrollBy(s, -step * WHEEL_LINES),
  key(s, { name, text }) {
    const search = s.search!;
    const go = (to: number): void => { search.at = Math.max(0, Math.min(to, search.hits.length - 1)); show(s, search); };
    switch (name) {
      // La lectura se queda donde la dejó la búsqueda.
      case "esc": case "ctrl+f": s.search = undefined; return;
      case "enter": case "down": case "ctrl+n": return go(search.at + 1);
      case "up": case "ctrl+p": return go(search.at - 1);
      case "backspace": return search.query ? find(s, search, dropLast(search.query)) : undefined;
    }
    if (!s.scrollKey(name) && text) find(s, search, search.query + text);
  },
  foot(s, width, across) {
    const { query, hits, at } = s.search!;
    const found = hits.length > 0 ? `${s.w.position(at + 1, hits.length)} · ` : query.trim() ? `${s.w.noMatches} · ` : "";
    return plainFoot(s, width, across, [field(s, query, s.w.searchHint, width), ""], found + s.w.keysSearch);
  },
};
