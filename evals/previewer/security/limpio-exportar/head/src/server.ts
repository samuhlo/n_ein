import type { Database } from "bun:sqlite";
import { createExport, readExport, type ExportConfig } from "./exports.ts";
import { createNote, listNotes } from "./notes.ts";

const json = (status: number, value: unknown): Response =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

/** La persona de la sesión, o null si el token no existe. */
export function userOf(db: Database, request: Request): number | null {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const row = db.query("SELECT user_id FROM sessions WHERE token = ?").get(token) as { user_id: number } | null;
  return row?.user_id ?? null;
}

export async function handle(db: Database, request: Request, exports: ExportConfig): Promise<Response> {
  const url = new URL(request.url);
  const user = userOf(db, request);
  if (user === null) return json(401, { error: "sin sesión" });
  if (url.pathname === "/notes" && request.method === "GET") return json(200, listNotes(db, user));
  if (url.pathname === "/notes" && request.method === "POST") {
    const body = (await request.json()) as { title?: unknown; body?: unknown };
    if (typeof body.title !== "string" || typeof body.body !== "string") return json(400, { error: "faltan título o texto" });
    return json(201, { id: createNote(db, user, body.title, body.body) });
  }
  if (url.pathname === "/exports" && request.method === "POST") {
    const link = createExport(db, exports, user);
    return json(201, { url: `/exports/${link.name}?expires=${link.expires}&signature=${link.signature}` });
  }
  const name = url.pathname.match(/^\/exports\/([^/]+)$/)?.[1];
  if (name && request.method === "GET") {
    const text = readExport(exports, user, { name, expires: Number(url.searchParams.get("expires")), signature: url.searchParams.get("signature") ?? "" });
    // El mismo 404 para todo: no se distingue un enlace caducado de uno ajeno o inventado.
    if (text === null) return json(404, { error: "no existe" });
    return new Response(text, { status: 200, headers: { "content-type": "application/json", "content-disposition": 'attachment; filename="notas.json"', "cache-control": "no-store" } });
  }
  return json(404, { error: "no existe" });
}
