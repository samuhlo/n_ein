import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const MAX_BYTES = 5 << 20;

/** Guarda un adjunto con su nombre de archivo, sin carpetas, y devuelve ese nombre. */
export function saveAttachment(root: string, noteId: number, name: string, bytes: Uint8Array): string {
  const safe = basename(name).replace(/[^\w.\- ]/g, "_");
  if (!safe || safe.startsWith(".")) throw new HttpError(400, "nombre inválido");
  if (bytes.byteLength > MAX_BYTES) throw new HttpError(413, "archivo demasiado grande");
  const folder = join(root, String(noteId));
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, safe), bytes);
  return safe;
}
