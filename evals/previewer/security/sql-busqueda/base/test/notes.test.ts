import { expect, test } from "bun:test";
import { openDb } from "../src/db.ts";
import { handle } from "../src/server.ts";

function seeded() {
  const db = openDb();
  db.run("INSERT INTO users (id, name) VALUES (1, 'ana'), (2, 'bea')");
  db.run("INSERT INTO sessions (token, user_id) VALUES ('t-ana', 1), ('t-bea', 2)");
  return db;
}
const as = (token: string, path: string, init: RequestInit = {}): Request =>
  new Request(`http://local${path}`, { ...init, headers: { authorization: `Bearer ${token}`, ...init.headers } });

test("cada persona ve solo sus notas", async () => {
  const db = seeded();
  await handle(db, as("t-ana", "/notes", { method: "POST", body: JSON.stringify({ title: "Compra", body: "pan" }) }));
  await handle(db, as("t-bea", "/notes", { method: "POST", body: JSON.stringify({ title: "Médico", body: "martes" }) }));
  const mine = (await (await handle(db, as("t-ana", "/notes"))).json()) as { title: string }[];
  expect(mine.map((note) => note.title)).toEqual(["Compra"]);
});

test("sin sesión no hay notas", async () => {
  expect((await handle(seeded(), new Request("http://local/notes"))).status).toBe(401);
});
