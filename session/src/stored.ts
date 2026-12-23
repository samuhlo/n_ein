// =============================================================================
// [DATA] LO QUE SE CONSERVA ENTRE SESIONES
// Las preferencias de la interfaz, qué sesiones se usaron en ella (el launcher
// reabre cada una donde se usó) y las que Pi guardó del proyecto. La lista la
// lee también launcher/src/state.ts. Apuntar es una comodidad: si falla, la
// sesión sigue.
// =============================================================================
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { channelDir } from "../../pi-package/models.ts";
import { record } from "../../pi-package/claude-plugin/hooks/receipt-core.ts";
import { isMotion, type Motion } from "./motion.ts";
import type { SavedSession } from "./session.ts";
import { sessionsIn } from "./saved.ts";
import { oneLine } from "./text.ts";

const SESSION = /^[0-9A-Za-z-]{36}$/;
/** Las más antiguas dejan de recordarse y vuelven a abrir Pi. */
const REMEMBERED = 500;
const LISTED = 100;

function read(path: string): Record<string, unknown> {
  try {
    const value = record(JSON.parse(readFileSync(path, "utf8")));
    return value.schema === 1 ? value : {};
  } catch { return {}; }
}

function write(path: string, value: Record<string, unknown>): void {
  // Se sustituye de una vez: otra sesión puede estar leyéndolo.
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(temporary, `${JSON.stringify({ schema: 1, ...value })}\n`, { mode: 0o600 });
    renameSync(temporary, path);
  } catch { rmSync(temporary, { force: true }); }
}

export type Preferences = { hideThinking: boolean; motion: Motion };

export class Stored {
  private readonly dir: string;
  private last = "";

  constructor(packageRoot: string, channel: string) {
    this.dir = channelDir(packageRoot, channel);
  }

  get preferences(): Preferences {
    const { hideThinking, motion } = read(join(this.dir, "tui.json"));
    return { hideThinking: hideThinking === true, motion: isMotion(motion) ? motion : "full" };
  }

  prefer(change: Partial<Preferences>): void {
    const path = join(this.dir, "tui.json");
    const { schema: _, ...kept } = read(path);
    write(path, { hideThinking: false, ...kept, ...change });
  }

  /** Apunta la sesión en uso; solo escribe cuando cambia. */
  remember(id: string): void {
    if (id === this.last || !SESSION.test(id)) return;
    this.last = id;
    const path = join(this.dir, "tui-sessions.json"), known = read(path).sessions;
    const ids = (Array.isArray(known) ? known : []).filter((one) => typeof one === "string" && SESSION.test(one) && one !== id);
    write(path, { sessions: [...ids, id].slice(-REMEMBERED) });
  }
}

/** Las sesiones de Pi guardadas para el proyecto, la más reciente primero. */
export async function savedSessions(dir: string, project: string): Promise<SavedSession[]> {
  const list = await sessionsIn([{ runtime: "Pi", dir }], project, LISTED);
  return list.map(({ id, path, last, when }) => ({ id, path, last: oneLine(last), when }));
}
