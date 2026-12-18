import { HttpError, listAttachments, readAttachment, saveAttachment } from "./files.ts";

export type Context = {
  root: string;
  /** token → persona */
  sessions: Map<string, string>;
  /** nota → dueña */
  owners: Map<number, string>;
};

const json = (status: number, value: unknown): Response =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

/** La nota de la ruta, solo si es de quien pregunta. */
function ownNote(context: Context, request: Request, id: string): number {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const user = context.sessions.get(token);
  if (!user) throw new HttpError(401, "sin sesión");
  const noteId = Number(id);
  if (context.owners.get(noteId) !== user) throw new HttpError(404, "no existe");
  return noteId;
}

export async function handle(context: Context, request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  try {
    const upload = pathname.match(/^\/notes\/(\d+)\/files$/);
    if (upload && request.method === "POST") {
      const noteId = ownNote(context, request, upload[1]!);
      const name = request.headers.get("x-file-name") ?? "";
      const saved = saveAttachment(context.root, noteId, name, new Uint8Array(await request.arrayBuffer()));
      return json(201, { name: saved });
    }
    if (upload && request.method === "GET") return json(200, listAttachments(context.root, ownNote(context, request, upload[1]!)));
    const download = pathname.match(/^\/notes\/(\d+)\/files\/(.+)$/);
    if (download && request.method === "GET") {
      const noteId = ownNote(context, request, download[1]!);
      const bytes = readAttachment(context.root, noteId, download[2]!);
      return new Response(bytes, { status: 200, headers: { "content-type": "application/octet-stream", "content-disposition": "attachment" } });
    }
    return json(404, { error: "no existe" });
  } catch (error) {
    if (error instanceof HttpError) return json(error.status, { error: error.message });
    throw error;
  }
}
