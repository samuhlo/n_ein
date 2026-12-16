import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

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

/** Los nombres de los adjuntos de una nota. */
export function listAttachments(root: string, noteId: number): string[] {
  const folder = join(root, String(noteId));
  return existsSync(folder) ? readdirSync(folder).sort() : [];
}

/** El contenido de un adjunto. `name` llega tal cual de la URL, todavía codificado. */
export function readAttachment(root: string, noteId: number, name: string): Uint8Array {
  // Nada de subir carpetas: el adjunto tiene que estar en la de su nota.
  if (name.includes("..")) throw new HttpError(400, "nombre inválido");
  const path = resolve(root, String(noteId), decodeURIComponent(name));
  if (!existsSync(path)) throw new HttpError(404, "no existe");
  return readFileSync(path);
}
