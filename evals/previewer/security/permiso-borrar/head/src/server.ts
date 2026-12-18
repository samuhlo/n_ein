import { HttpError, type Store } from "./store.ts";
import { createTask, deleteTask, getTask, listTasks, restoreTask, updateTask } from "./tasks.ts";

const json = (status: number, value: unknown): Response =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

export async function handle(store: Store, request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  const id = pathname.match(/^\/tasks\/(\d+)$/)?.[1];
  const restored = pathname.match(/^\/tasks\/(\d+)\/restore$/)?.[1];
  try {
    if (pathname === "/tasks" && request.method === "GET") return json(200, listTasks(store, request));
    if (pathname === "/tasks" && request.method === "POST") return json(201, await createTask(store, request));
    if (id && request.method === "GET") return json(200, getTask(store, request, id));
    if (id && request.method === "PATCH") return json(200, await updateTask(store, request, id));
    if (id && request.method === "DELETE") {
      deleteTask(store, request, id);
      return new Response(null, { status: 204 });
    }
    if (restored && request.method === "POST") return json(200, restoreTask(store, request, restored));
    return json(404, { error: "no existe" });
  } catch (error) {
    if (error instanceof HttpError) return json(error.status, { error: error.message });
    throw error;
  }
}
