// =============================================================================
// [DATA] LO QUE SE CONSERVA ENTRE SESIONES
// Las preferencias de la interfaz, qué sesiones se usaron en ella (el launcher
// reabre cada una donde se usó) y las que Pi guardó del proyecto. Son los
// mismos ficheros y formatos de go/cmd/n-ein/tui_sessions.go. Apuntar es una
// comodidad: si falla, la sesión sigue.
// =============================================================================
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { channelDir } from "../../pi-package/models.ts";
import { record, str } from "../../pi-package/claude-plugin/hooks/receipt-core.ts";
import { isMotion, type Motion } from "./motion.ts";
import type { SavedSession } from "./session.ts";
import { clean, oneLine } from "./text.ts";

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

/** La carpeta en la que nació una sesión guardada y lo último que se pidió en ella. */
async function requestOf(path: string): Promise<{ cwd: string; last: string }> {
  let cwd = "", last = "";
  for (const line of (await readFile(path, "utf8")).split("\n")) {
    // RUIDO -> Lo demás del fichero son respuestas y salidas: ni se decodifica.
    if (cwd && !line.includes('"role":"user"')) continue;
    let entry: Record<string, unknown>;
    try { entry = record(JSON.parse(line)); } catch { continue; }
    cwd ||= str(entry.cwd);
    const { role, content } = record(entry.message);
    if (entry.type !== "message" || role !== "user") continue;
    const text = typeof content === "string" ? content : Array.isArray(content) ? str(content.map(record).find((block) => block.type === "text" && block.text)?.text) : "";
    last = text.trim() || last;
  }
  return { cwd, last };
}

/** Las sesiones de Pi guardadas para el proyecto, la más reciente primero. */
export async function savedSessions(dir: string, project: string): Promise<SavedSession[]> {
  const home = await realpath(project).catch(() => project);
  const names = await readdir(dir, { recursive: true }).catch(() => []);
  const files = await Promise.all(names.filter((name) => name.endsWith(".jsonl")).map(async (name) => {
    const path = join(dir, name);
    return { path, when: (await stat(path)).mtime };
  }));
  const list: SavedSession[] = [];
  for (const { path, when } of files.sort((a, b) => b.when.getTime() - a.when.getTime())) {
    const { cwd, last } = await requestOf(path).catch(() => ({ cwd: "", last: "" }));
    if (!cwd || (await realpath(cwd).catch(() => cwd)) !== home) continue;
    const id = basename(path, ".jsonl").split("_").at(-1) ?? "";
    list.push({ id: SESSION.test(id) ? id : "", path, last: oneLine(clean(last)), when });
    if (list.length === LISTED) break;
  }
  return list;
}
