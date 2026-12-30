// =============================================================================
// [FLOW] ABRIR CUANDO NO HAY TERMINAL DELANTE
// Lo piden el agente al acabar una revisión o los comandos de Pi y Claude: su
// terminal está ocupada, así que la TUI no puede abrirse aquí. Dentro de
// Herdr va a una pestaña nueva con foco, o se enfoca la que ya enseñaba esa
// rama; fuera, se dice qué escribir. Nunca una ventana gráfica: por SSH
// saldría en la pantalla del Mac mini, no en la del usuario.
// =============================================================================
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { record, str } from "../../../pi-package/claude-plugin/hooks/receipt-core.ts";
import { channelDir } from "../../../pi-package/models.ts";
import { REVIEW_SOCKET } from "../../../session/src/review.ts";
import type { Found } from "../data.ts";
import type { Herdr } from "./herdr.ts";

/**
 * El panel del agente que pidió abrir el revisor: a quien `a` devuelve la selección. `socket` y `session`
 * solo los lleva `nein tui`: su canal directo y la conversación que tenía abierta.
 */
export type Origin = { pane: string; tab: string; at: string; socket?: string; session?: string };

export const originKey = (found: Found): string => `${found.repo}#${found.name}`;
/** El registro de orígenes del canal. */
export const originsPath = (packageRoot: string): string => join(channelDir(packageRoot), "previewer", "herdr-origins.json");

function readOrigins(path: string): Record<string, unknown> {
  try { return record(JSON.parse(readFileSync(path, "utf8"))); } catch { return {}; }
}

export function readOrigin(path: string, key: string): Origin | undefined {
  const { pane, tab, at, socket, session } = record(readOrigins(path)[key]);
  return str(pane) ? { pane: str(pane), tab: str(tab), at: str(at), ...(str(socket) ? { socket: str(socket) } : {}), ...(str(session) ? { session: str(session) } : {}) } : undefined;
}

export function recordOrigin(path: string, key: string, origin: Origin): void {
  const temporary = `${path}.${process.pid}.tmp`;
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  try {
    writeFileSync(temporary, `${JSON.stringify({ ...readOrigins(path), [key]: origin }, null, 2)}\n`, { mode: 0o600 });
    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

/** El origen que apunta quien abre ahora. Desde `nein tui` lleva su socket y la conversación abierta: Herdr no siempre la reconoce. */
function originHere({ pane, tab }: Herdr): Origin {
  const origin = { pane, tab, at: new Date().toISOString() };
  const socket = process.env[REVIEW_SOCKET], resume = process.env.N_EIN_RESUME_FILE;
  if (!socket || !resume || process.env.N_EIN_SESSION_UI !== "rpc") return origin;
  let session = "";
  try { session = readFileSync(resume, "utf8").split("\n")[0] ?? ""; } catch { /* sin sesión apuntada queda el panel */ }
  return session ? { ...origin, socket, session } : origin;
}

/** Apunta a quién devolver la selección de esta rama. */
export const rememberOrigin = (herdr: Herdr, found: Found, path: string): void => recordOrigin(path, originKey(found), originHere(herdr));

/** Entrecomilla para fish y para sh; una ruta con comilla o barra invertida no se arriesga. */
const quote = (text: string): string | undefined => (text === "" || /['\\\n]/.test(text) ? undefined : `'${text}'`);

/** La orden que se escribe en una terminal cuando no hay Herdr. */
const manual = (found: Found, chain: string): string =>
  `// 003 REVISOR · ábrelo en una terminal: nein --project ${quote(found.repo) ?? found.repo} previewer${chain ? ` --chain ${chain}` : ""}`;

/** Lo que ejecuta la pestaña nueva: el revisor de este mismo paquete. */
function commandFor(packageRoot: string, found: Found, chain: string): string {
  const parts = [join(packageRoot, "bin/n-ein-previewer"), found.repo, ...(chain ? [chain] : [])].map(quote);
  if (parts.includes(undefined)) throw new Error("la ruta no se puede pasar con seguridad a la pestaña");
  return `exec ${parts[0]} open --project ${parts[1]}${chain ? ` --chain ${parts[2]}` : ""}`;
}

/** Abre la TUI fuera de esta terminal y dice dónde quedó. */
export async function openElsewhere(herdr: Herdr | undefined, found: Found, packageRoot: string, chain: string, env: string[], origins: string): Promise<string> {
  if (!herdr) return manual(found, chain);
  const label = `revisor · ${basename(found.repo)}/${found.name}`;
  let done: string;
  try {
    const open = (await herdr.tabs()).find((tab) => tab.label === label);
    if (open) {
      await herdr.focus(open.id);
      done = `// 003 REVISOR · enfocada la pestaña «${label}» de Herdr`;
    } else {
      const command = commandFor(packageRoot, found, chain);
      await herdr.runIn(await herdr.createTab(found.repo, label, env), command);
      done = `// 003 REVISOR · abierto en la pestaña «${label}» de Herdr`;
    }
  } catch (error) {
    return `${manual(found, chain)}\n▏ Herdr no la abrió: ${error instanceof Error ? error.message : String(error)}`;
  }
  // Sin poder apuntarlo, la TUI abre igual: `a` dirá que no sabe quién la pidió.
  if (herdr.pane) try { rememberOrigin(herdr, found, origins); } catch { /* queda la frase para decirla a mano */ }
  return done;
}
