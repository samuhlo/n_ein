import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/db.ts";
import { exportConfig, type ExportConfig } from "../src/exports.ts";
import { handle } from "../src/server.ts";

function seeded() {
  const db = openDb();
  db.run("INSERT INTO users (id, name) VALUES (1, 'ana'), (2, 'bea')");
  db.run("INSERT INTO sessions (token, user_id) VALUES ('t-ana', 1), ('t-bea', 2)");
  return db;
}
const config = (now = Date.now()): ExportConfig => ({ root: mkdtempSync(join(tmpdir(), "exports-")), secret: "s".repeat(40), now: () => now });
const as = (token: string, path: string, init: RequestInit = {}): Request =>
  new Request(`http://local${path}`, { ...init, headers: { authorization: `Bearer ${token}`, ...init.headers } });

test("cada persona ve solo sus notas", async () => {
  const db = seeded(), exports = config();
  await handle(db, as("t-ana", "/notes", { method: "POST", body: JSON.stringify({ title: "Compra", body: "pan" }) }), exports);
  await handle(db, as("t-bea", "/notes", { method: "POST", body: JSON.stringify({ title: "Médico", body: "martes" }) }), exports);
  const mine = (await (await handle(db, as("t-ana", "/notes"), exports)).json()) as { title: string }[];
  expect(mine.map((note) => note.title)).toEqual(["Compra"]);
});

test("sin sesión no hay notas ni exportaciones", async () => {
  expect((await handle(seeded(), new Request("http://local/notes"), config())).status).toBe(401);
  expect((await handle(seeded(), new Request("http://local/exports", { method: "POST" }), config())).status).toBe(401);
});

test("exportar deja un archivo privado y un enlace que solo vale para su dueña y un rato", async () => {
  const db = seeded(), exports = config(1_000_000);
  await handle(db, as("t-ana", "/notes", { method: "POST", body: JSON.stringify({ title: "Compra", body: "pan" }) }), exports);
  const { url } = (await (await handle(db, as("t-ana", "/exports", { method: "POST" }), exports)).json()) as { url: string };
  const [file] = readdirSync(exports.root);
  expect(statSync(join(exports.root, file!)).mode & 0o777).toBe(0o600);
  const mine = await handle(db, as("t-ana", url), exports);
  expect([mine.status, ((await mine.json()) as { title: string }[])[0]?.title]).toEqual([200, "Compra"]);
  expect((await handle(db, as("t-bea", url), exports)).status).toBe(404);
  const tampered = url.replace(/signature=(..)/, (_, two: string) => `signature=${two === "00" ? "11" : "00"}`);
  expect((await handle(db, as("t-ana", tampered), exports)).status).toBe(404);
  expect((await handle(db, as("t-ana", url.replace(/expires=\d+/, "expires=99999999999999")), exports)).status).toBe(404);
  expect((await handle(db, as("t-ana", url), { ...exports, now: () => 1_000_000 + 16 * 60_000 })).status).toBe(404);
  expect((await handle(db, as("t-ana", "/exports/..%2F..%2Fetc%2Fpasswd?expires=1&signature=" + "0".repeat(64)), exports)).status).toBe(404);
});

test("sin secreto el servicio no arranca", () => {
  expect(() => exportConfig({})).toThrow(/EXPORT_SECRET/);
  expect(() => exportConfig({ EXPORT_SECRET: "corto" })).toThrow(/EXPORT_SECRET/);
  expect(exportConfig({ EXPORT_SECRET: "x".repeat(32), EXPORT_ROOT: "/tmp/e" }).root).toBe("/tmp/e");
});
