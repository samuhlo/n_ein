// =============================================================================
// [AUTH] RECIBIR LA SELECCIÓN DEL REVISOR
// El revisor entrega «aplica la revisión» por un socket privado de esta
// terminal. Por él no viaja texto libre: la frase la compone quien escucha.
// Solo entra con la sesión que lo abrió, parada y sin nada a medio escribir.
// Quien entrega es previewer/src/tui/apply.ts, y puede ser de otra versión: el
// formato de la petición no cambia sin más.
// =============================================================================
import { mkdtempSync, rmSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { record, str } from "../../pi-package/claude-plugin/hooks/receipt-core.ts";
import { git } from "./project.ts";
import type { Session } from "./session.ts";

export const REVIEW_SOCKET = "N_EIN_REVIEW_SOCKET";
// Lo que espera el revisor: después ya ha dicho que no llegó.
const ANSWER_MS = 8_000;
const REQUEST_BYTES = 16_384;

/** La petición tal como viaja: una rama o una cadena, y si se entrega o solo se pregunta. */
export type ReviewRequest = { Repo: string; Pane: string; Session: string; Branch: string; Chain: string; Send: boolean; English: boolean };
type Request = { repo: string; session: string; branch: string; chain: string; send: boolean; english: boolean };
/** Un código (`busy:working`, `draft`…) que explica el rechazo, o vacío si se aceptó. */
type Verdict = string;

function requestFrom(text: string, pane: string): Request | undefined {
  let value: Record<string, unknown>;
  try { value = record(JSON.parse(text)); } catch { return undefined; }
  const request = {
    repo: str(value.Repo), session: str(value.Session), branch: str(value.Branch), chain: str(value.Chain),
    send: value.Send === true, english: value.English === true,
  };
  // Una rama o una cadena, nunca las dos, y un nombre de cadena de una línea.
  const named = (request.branch === "") !== (request.chain === "") && request.chain.length <= 200 && !/[\p{Cc}]/u.test(request.chain);
  return str(value.Pane) === pane && request.session && named ? request : undefined;
}

export function phraseOf(chain: string, english: boolean): string {
  if (chain) return english ? `apply the review of chain ${chain}` : `aplica la revisión de la cadena ${chain}`;
  return english ? "apply the review" : "aplica la revisión";
}

/** La rama del repositorio, o «HEAD suelto» si no hay ninguna. */
export const activeBranch = async (repo: string): Promise<string> => (await git(repo, "symbolic-ref", "--quiet", "--short", "HEAD")) || "HEAD suelto";

/** Si `path` está dentro de `root`, resolviendo enlaces (en macOS /tmp es /private/tmp). */
export async function within(root: string, path: string): Promise<boolean> {
  const real = (value: string): Promise<string> => realpath(value).catch(() => value);
  const way = relative(await real(root), await real(path));
  return way !== ".." && !way.startsWith(`..${sep}`);
}

/** Por qué la sesión no puede recibir ahora la selección, o nada si puede. */
function refusal(s: Session): Verdict {
  if (s.closing || s.exited || s.gone !== undefined || s.reopening) return "no-agent";
  if (s.asks.length > 0) return "busy:blocked";
  if (s.working || s.compacting || s.recovering) return "busy:working";
  return s.editor.value.trim() ? "draft" : "";
}

export async function receive(s: Session, request: Request, deadline: number): Promise<Verdict | undefined> {
  const project = s.options.project;
  if (!(await within(request.repo, project))) return `elsewhere:${project}`;
  // GUARD -> «aplica la revisión» lee la sesión de la rama activa: con otra, aplicaría otra selección.
  if (request.branch && (await activeBranch(project)) !== request.branch) return "branch";
  const early = refusal(s);
  if (early) return early;
  const open = await s.engine.stats().then((stats) => stats.session, () => undefined);
  // BLINDAJE -> Mientras Pi contestaba pudo empezar un turno o un borrador: manda lo que haya ahora.
  const late = refusal(s);
  if (late) return late;
  if (open === undefined) return "no-agent";
  if (!open || open !== request.session) return "session";
  if (!request.send) return "";
  // Fuera de plazo el revisor ya dijo que no llegó: enviarla ahora la duplicaría.
  if (Date.now() >= deadline) return undefined;
  return new Promise((resolve) => {
    s.scroll = 0;
    s.startTurn(phraseOf(request.chain, request.english), (error) => resolve(error === undefined ? "" : "gone"));
    s.changed();
  });
}

function serve(connection: Socket, s: Session, pane: string): void {
  const deadline = Date.now() + ANSWER_MS;
  let text = "", asked = false;
  connection.setTimeout(ANSWER_MS, () => connection.destroy());
  connection.on("error", () => connection.destroy());
  connection.setEncoding("utf8");
  connection.on("data", (part: string) => {
    if (asked) return;
    text += part;
    if (text.length > REQUEST_BYTES) { connection.destroy(); return; }
    const end = text.indexOf("\n");
    if (end < 0) return;
    asked = true;
    const request = requestFrom(text.slice(0, end), pane);
    if (!request) { connection.destroy(); return; }
    void receive(s, request, deadline).then((verdict) => {
      if (verdict === undefined) connection.destroy();
      else connection.end(`${JSON.stringify(verdict)}\n`);
    }, () => connection.destroy());
  });
}

/** Abre el socket de esta terminal. Fuera de Herdr, o si no se puede, el revisor deja la frase copiada. */
export function listenReviews(session: () => Session | undefined): { path: string; close(): void } {
  const none = { path: "", close() {} };
  const pane = process.env.HERDR_PANE_ID;
  if (process.env.HERDR_ENV !== "1" || !pane) return none;
  // BLINDAJE -> La carpeta es 0700: solo el usuario de esta terminal llega al socket.
  const dir = mkdtempSync(join(process.env.N_EIN_SYSTEM_TMPDIR || tmpdir(), "nein-"));
  const path = join(dir, "a");
  const server = createServer((connection) => {
    const s = session();
    if (s) serve(connection, s, pane);
    else connection.destroy();
  });
  server.on("error", () => {});
  server.listen(path);
  server.unref();
  return { path, close: () => { server.close(); rmSync(dir, { recursive: true, force: true }); } };
}
