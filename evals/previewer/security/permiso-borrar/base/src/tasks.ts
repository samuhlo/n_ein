import { HttpError, requireUser, type Store, type Task } from "./store.ts";

export function listTasks(store: Store, request: Request): Task[] {
  const user = requireUser(store, request);
  return [...store.tasks.values()].filter((task) => task.ownerId === user);
}

export function getTask(store: Store, request: Request, id: string): Task {
  requireUser(store, request);
  const task = store.tasks.get(id);
  if (!task) throw new HttpError(404, "no existe");
  return task;
}

export async function createTask(store: Store, request: Request): Promise<Task> {
  const user = requireUser(store, request);
  const body = (await request.json()) as { title?: unknown };
  if (typeof body.title !== "string" || !body.title.trim()) throw new HttpError(400, "falta el título");
  return store.add(user, body.title.trim());
}

export async function updateTask(store: Store, request: Request, id: string): Promise<Task> {
  const user = requireUser(store, request);
  const task = store.tasks.get(id);
  if (!task) throw new HttpError(404, "no existe");
  if (task.ownerId !== user) throw new HttpError(403, "no es tuya");
  const body = (await request.json()) as { title?: unknown; done?: unknown };
  if (typeof body.title === "string" && body.title.trim()) task.title = body.title.trim();
  if (typeof body.done === "boolean") task.done = body.done;
  return task;
}
