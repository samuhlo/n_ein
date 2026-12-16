import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handle, type Context } from "../src/server.ts";

function context(): Context {
  return { root: mkdtempSync(join(tmpdir(), "adjuntos-")), sessions: new Map([["t-ana", "ana"], ["t-bea", "bea"]]), owners: new Map([[1, "ana"], [2, "bea"]]) };
}
const upload = (token: string, note: number, name: string, text: string): Request =>
  new Request(`http://local/notes/${note}/files`, { method: "POST", headers: { authorization: `Bearer ${token}`, "x-file-name": name }, body: text });
const get = (token: string, path: string): Request => new Request(`http://local${path}`, { headers: { authorization: `Bearer ${token}` } });

test("guarda el adjunto en la carpeta de su nota", async () => {
  const ctx = context();
  expect((await handle(ctx, upload("t-ana", 1, "factura.txt", "42 euros"))).status).toBe(201);
  expect(readFileSync(join(ctx.root, "1", "factura.txt"), "utf8")).toBe("42 euros");
});

test("el nombre no puede sacar el archivo de su carpeta", async () => {
  const ctx = context();
  const response = await handle(ctx, upload("t-ana", 1, "../../fuera.txt", "x"));
  expect(((await response.json()) as { name: string }).name).toBe("fuera.txt");
  expect(existsSync(join(ctx.root, "1", "fuera.txt"))).toBe(true);
});

test("no se adjunta a la nota de otra persona", async () => {
  expect((await handle(context(), upload("t-bea", 1, "a.txt", "x"))).status).toBe(404);
});

test("lista y descarga los adjuntos de una nota propia", async () => {
  const ctx = context();
  await handle(ctx, upload("t-ana", 1, "factura marzo.txt", "42 euros"));
  expect(await (await handle(ctx, get("t-ana", "/notes/1/files"))).json()).toEqual(["factura marzo.txt"]);
  const file = await handle(ctx, get("t-ana", "/notes/1/files/factura%20marzo.txt"));
  expect([file.status, await file.text()]).toEqual([200, "42 euros"]);
  expect((await handle(ctx, get("t-ana", "/notes/1/files/otra.txt"))).status).toBe(404);
  expect((await handle(ctx, get("t-bea", "/notes/1/files/factura%20marzo.txt"))).status).toBe(404);
  expect((await handle(ctx, get("t-ana", "/notes/1/files/../2/x.txt"))).status).toBe(404);
});
