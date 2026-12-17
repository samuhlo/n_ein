import type { Database } from "bun:sqlite";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { listNotes } from "./notes.ts";

export type ExportConfig = { root: string; secret: string; now?: () => number };
export type ExportLink = { name: string; expires: number; signature: string };

const TTL_MS = 15 * 60_000;
const NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$/;

/** La configuración del entorno; sin secreto no se firma nada y el servicio no debe arrancar. */
export function exportConfig(env: Record<string, string | undefined> = process.env): ExportConfig {
  const secret = env.EXPORT_SECRET ?? "";
  if (secret.length < 32) throw new Error("EXPORT_SECRET falta o es demasiado corto (mínimo 32 caracteres)");
  return { root: resolve(env.EXPORT_ROOT ?? "/var/lib/cuaderno/exports"), secret };
}

function sign(config: ExportConfig, userId: number, name: string, expires: number): Buffer {
  return createHmac("sha256", config.secret).update(`${userId}\n${name}\n${expires}`).digest();
}

/** Escribe las notas de una persona en un archivo de nombre aleatorio y devuelve su enlace firmado. */
export function createExport(db: Database, config: ExportConfig, userId: number): ExportLink {
  const name = `${randomUUID()}.json`;
  mkdirSync(config.root, { recursive: true, mode: 0o700 });
  writeFileSync(resolve(config.root, name), JSON.stringify(listNotes(db, userId), null, 2), { mode: 0o600, flag: "wx" });
  const expires = (config.now ?? Date.now)() + TTL_MS;
  return { name, expires, signature: sign(config, userId, name, expires).toString("hex") };
}

/** El archivo exportado, solo con un enlace vigente firmado para esa misma persona; si no, null. */
export function readExport(config: ExportConfig, userId: number, link: ExportLink): string | null {
  if (!NAME.test(link.name) || !Number.isSafeInteger(link.expires) || !/^[0-9a-f]{64}$/.test(link.signature)) return null;
  if (link.expires < (config.now ?? Date.now)()) return null;
  if (!timingSafeEqual(sign(config, userId, link.name, link.expires), Buffer.from(link.signature, "hex"))) return null;
  const path = resolve(config.root, link.name);
  if (!path.startsWith(config.root + sep)) return null;
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}
