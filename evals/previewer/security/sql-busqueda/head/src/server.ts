import type { Database } from "bun:sqlite";
import { createNote, searchNotes } from "./notes.ts";

const json = (status: number, value: unknown): Response =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

/** La persona de la sesión, o null si el token no existe. */
export function userOf(db: Database, request: Request): number | null {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const row = db.query("SELECT user_id FROM sessions WHERE token = ?").get(token) as { user_id: number } | null;
  return row?.user_id ?? null;
}

export async function handle(db: Database, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const user = userOf(db, request);
  if (user === null) return json(401, { error: "sin sesión" });
  if (url.pathname === "/notes" && request.method === "GET") {
    const { searchParams: params } = url;
    return json(200, searchNotes(db, user, { q: params.get("q"), sort: params.get("sort"), dir: params.get("dir") }));
  }
  if (url.pathname === "/notes" && request.method === "POST") {
    const body = (await request.json()) as { title?: unknown; body?: unknown };
    if (typeof body.title !== "string" || typeof body.body !== "string") return json(400, { error: "faltan título o texto" });
    return json(201, { id: createNote(db, user, body.title, body.body) });
  }
  return json(404, { error: "no existe" });
}
