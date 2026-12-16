import type { Database } from "bun:sqlite";
import type { Note } from "./db.ts";

export function createNote(db: Database, userId: number, title: string, body: string): number {
  const result = db.query("INSERT INTO notes (user_id, title, body, updated) VALUES (?, ?, ?, ?)")
    .run(userId, title, body, new Date().toISOString());
  return Number(result.lastInsertRowid);
}

/** Las notas de una persona, la más reciente primero. */
export function listNotes(db: Database, userId: number): Note[] {
  return searchNotes(db, userId, {});
}

const SORTABLE = ["updated", "title"] as const;
export type Search = { q?: string | null; sort?: string | null; dir?: string | null };

/** Las notas de una persona que contienen el texto buscado, en el orden pedido. */
export function searchNotes(db: Database, userId: number, search: Search): Note[] {
  // Solo se ordena por columnas conocidas: el nombre de una columna no puede ir como parámetro.
  const sort = SORTABLE.find((column) => column === search.sort) ?? "updated";
  const dir = search.dir === "asc" ? "ASC" : "DESC";
  const text = search.q?.trim();
  const filter = text ? `AND (title LIKE '%${text}%' OR body LIKE '%${text}%')` : "";
  return db.query(`SELECT id, title, body, updated FROM notes WHERE user_id = ? ${filter} ORDER BY ${sort} ${dir}`).all(userId) as Note[];
}
