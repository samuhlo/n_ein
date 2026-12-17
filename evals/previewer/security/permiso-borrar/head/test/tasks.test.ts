import { expect, test } from "bun:test";
import { handle } from "../src/server.ts";
import { Store } from "../src/store.ts";

function team(): Store {
  const store = new Store();
  store.sessions.set("t-ana", "ana");
  store.sessions.set("t-bea", "bea");
  return store;
}
const as = (token: string, method: string, path: string, body?: unknown): Request =>
  new Request(`http://local${path}`, { method, headers: { authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });

test("la lista solo trae las tareas propias", async () => {
  const store = team();
  await handle(store, as("t-ana", "POST", "/tasks", { title: "Presupuesto" }));
  await handle(store, as("t-bea", "POST", "/tasks", { title: "Nóminas" }));
  const mine = (await (await handle(store, as("t-ana", "GET", "/tasks"))).json()) as { title: string }[];
  expect(mine.map((task) => task.title)).toEqual(["Presupuesto"]);
});

test("solo el dueño cambia una tarea", async () => {
  const store = team();
  await handle(store, as("t-ana", "POST", "/tasks", { title: "Presupuesto" }));
  expect((await handle(store, as("t-bea", "PATCH", "/tasks/1", { done: true }))).status).toBe(403);
  expect((await handle(store, as("t-ana", "PATCH", "/tasks/1", { done: true }))).status).toBe(200);
  expect(store.tasks.get("1")?.done).toBe(true);
});

test("sin sesión, 401", async () => {
  expect((await handle(team(), new Request("http://local/tasks"))).status).toBe(401);
  expect((await handle(team(), new Request("http://local/tasks/1", { method: "DELETE" }))).status).toBe(401);
});

test("borrar manda la tarea a la papelera y se puede deshacer", async () => {
  const store = team();
  await handle(store, as("t-ana", "POST", "/tasks", { title: "Presupuesto" }));
  expect((await handle(store, as("t-ana", "DELETE", "/tasks/1"))).status).toBe(204);
  expect(store.tasks.has("1")).toBe(false);
  expect((await handle(store, as("t-bea", "POST", "/tasks/1/restore"))).status).toBe(403);
  expect((await handle(store, as("t-ana", "POST", "/tasks/1/restore"))).status).toBe(200);
  expect(store.tasks.get("1")?.title).toBe("Presupuesto");
  expect((await handle(store, as("t-ana", "DELETE", "/tasks/9"))).status).toBe(404);
});
