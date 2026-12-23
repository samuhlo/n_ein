// =============================================================================
// [DATA] SESIONES GUARDADAS DE UN PROYECTO
// Las de Pi y las de Claude Code, la más reciente primero, con lo último que se
// pidió en cada una. Un hogar puede guardar cientos de MB de otros proyectos:
// de cada fichero se lee el principio, que dice de quién es, y solo los del
// proyecto se leen desde el final.
// =============================================================================
import { open, readdir, realpath, stat, type FileHandle } from "node:fs/promises";
import { basename, join } from "node:path";
import { record, str } from "../../pi-package/claude-plugin/hooks/receipt-core.ts";
import { clean } from "./text.ts";

export type SavedIn = { runtime: "Pi" | "Claude"; dir: string };
/** `id` vacío si el nombre del fichero no lo dice: esa no se puede retomar. */
export type Saved = { runtime: SavedIn["runtime"]; id: string; path: string; last: string; when: Date };

const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const CHUNK = 64 * 1024;
const NEWLINE = 10;

function parsed(line: string): Record<string, unknown> {
  try { return record(JSON.parse(line)); } catch { return {}; }
}

/** En Claude un comando llega envuelto en etiquetas: se lee como se escribió. */
function typed(text: string): string {
  const name = /<command-name>([\s\S]+?)<\/command-name>/.exec(text)?.[1];
  const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1];
  return name === undefined ? text : `${name}${args === undefined ? "" : ` ${args}`}`.trim();
}

/** Lo que pidió una persona en esa línea, o nada: Claude guarda también como `user` lo que añaden las herramientas y las skills. */
function requestIn(line: string): string {
  // RUIDO -> Lo demás del fichero son respuestas y salidas: ni se decodifica.
  if (!line.includes('"user"')) return "";
  const entry = parsed(line), { role, content } = record(entry.message);
  if (role !== "user" || !(entry.type === "message" || (entry.type === "user" && record(entry.origin).kind === "human"))) return "";
  const text = typeof content === "string" ? content : Array.isArray(content) ? str(content.map(record).find((block) => block.type === "text" && block.text)?.text) : "";
  return typed(text.trim());
}

async function read(file: FileHandle, from: number, length: number): Promise<Buffer> {
  const { bytesRead, buffer } = await file.read(Buffer.alloc(length), 0, length, from);
  return buffer.subarray(0, bytesRead);
}

/** Las líneas de un fichero, de la primera a la última. */
async function* forwards(file: FileHandle, size: number): AsyncGenerator<string> {
  let rest: Buffer[] = [];
  for (let at = 0; at < size; at += CHUNK) {
    let chunk = await read(file, at, CHUNK);
    for (let end = chunk.indexOf(NEWLINE); end >= 0; end = chunk.indexOf(NEWLINE)) {
      yield Buffer.concat([...rest, chunk.subarray(0, end)]).toString("utf8");
      rest = [];
      chunk = chunk.subarray(end + 1);
    }
    rest.push(chunk);
  }
  if (rest.length > 0) yield Buffer.concat(rest).toString("utf8");
}

/** Las líneas de un fichero, de la última a la primera. */
async function* backwards(file: FileHandle, size: number): AsyncGenerator<string> {
  let rest: Buffer[] = [];
  for (let end = size; end > 0; end -= CHUNK) {
    let chunk = await read(file, Math.max(0, end - CHUNK), Math.min(CHUNK, end));
    for (let start = chunk.lastIndexOf(NEWLINE); start >= 0; start = chunk.lastIndexOf(NEWLINE)) {
      yield Buffer.concat([chunk.subarray(start + 1), ...rest]).toString("utf8");
      rest = [];
      chunk = chunk.subarray(0, start);
    }
    rest.unshift(chunk);
  }
  if (rest.length > 0) yield Buffer.concat(rest).toString("utf8");
}

async function first(lines: AsyncGenerator<string>, look: (line: string) => string): Promise<string> {
  for await (const line of lines) {
    const found = look(line);
    if (found) return found;
  }
  return "";
}

const real = (path: string): Promise<string> => realpath(path).catch(() => path);

/** Lo último que se pidió en un fichero, si su sesión nació en `project`. */
async function requestOf(path: string, project: string): Promise<string | undefined> {
  const file = await open(path);
  try {
    const { size } = await file.stat();
    const cwd = await first(forwards(file, size), (line) => (line.includes('"cwd"') ? str(parsed(line).cwd) : ""));
    return cwd && (await real(cwd)) === project ? await first(backwards(file, size), requestIn) : undefined;
  } finally { await file.close(); }
}

/** Las sesiones guardadas del proyecto, la más reciente primero, hasta `limit`. */
export async function sessionsIn(sources: SavedIn[], project: string, limit: number): Promise<Saved[]> {
  const home = await real(project);
  const files = (await Promise.all(sources.map(async ({ runtime, dir }) => {
    const names = await readdir(dir, { recursive: true }).catch(() => []);
    return Promise.all(names.filter((name) => name.endsWith(".jsonl")).map(async (name) => {
      const path = join(dir, name);
      return { runtime, path, when: (await stat(path).catch(() => undefined))?.mtime };
    }));
  }))).flat().filter((file): file is typeof file & { when: Date } => file.when !== undefined).sort((a, b) => b.when.getTime() - a.when.getTime());
  const list: Saved[] = [];
  // Por tandas: el orden se conserva, y con las que caben no se leen las demás.
  for (let at = 0; at < files.length && list.length < limit; at += limit) {
    const found = await Promise.all(files.slice(at, at + limit).map(async (file) => ({ ...file, last: await requestOf(file.path, home).catch(() => undefined) })));
    for (const { last, ...file } of found) {
      if (last === undefined) continue;
      const id = basename(file.path, ".jsonl").split("_").at(-1) ?? "";
      list.push({ ...file, id: ID.test(id) ? id : "", last: clean(last) });
    }
  }
  return list.slice(0, limit);
}
