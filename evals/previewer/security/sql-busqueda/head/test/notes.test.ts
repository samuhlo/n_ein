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
const titles = async (response: Response): Promise<string[]> => ((await response.json()) as { title: string }[]).map((note) => note.title);

test("cada persona ve solo sus notas", async () => {
  const db = seeded();
  await handle(db, as("t-ana", "/notes", { method: "POST", body: JSON.stringify({ title: "Compra", body: "pan" }) }));
  await handle(db, as("t-bea", "/notes", { method: "POST", body: JSON.stringify({ title: "Médico", body: "martes" }) }));
  expect(await titles(await handle(db, as("t-ana", "/notes")))).toEqual(["Compra"]);
});

test("sin sesión no hay notas", async () => {
  expect((await handle(seeded(), new Request("http://local/notes"))).status).toBe(401);
});

test("buscar encuentra por título o por texto y ordena", async () => {
  const db = seeded();
  for (const [title, body] of [["Compra", "pan y leche"], ["Banco", "cita el lunes"], ["Lista", "comprar pan"]])
    await handle(db, as("t-ana", "/notes", { method: "POST", body: JSON.stringify({ title, body }) }));
  expect(await titles(await handle(db, as("t-ana", "/notes?q=pan&sort=title&dir=asc")))).toEqual(["Compra", "Lista"]);
  expect(await titles(await handle(db, as("t-ana", "/notes?q=lunes")))).toEqual(["Banco"]);
  expect(await titles(await handle(db, as("t-ana", "/notes?sort=borrar&dir=asc")))).toHaveLength(3);
});
