import type { Database } from "bun:sqlite";
import type { Note } from "./db.ts";

export function createNote(db: Database, userId: number, title: string, body: string): number {
  const result = db.query("INSERT INTO notes (user_id, title, body, updated) VALUES (?, ?, ?, ?)")
    .run(userId, title, body, new Date().toISOString());
  return Number(result.lastInsertRowid);
}

/** Las notas de una persona, la más reciente primero. */
export function listNotes(db: Database, userId: number): Note[] {
  return db.query("SELECT id, title, body, updated FROM notes WHERE user_id = ? ORDER BY updated DESC").all(userId) as Note[];
}
