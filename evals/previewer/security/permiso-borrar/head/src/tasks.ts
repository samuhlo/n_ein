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
  task.updated = new Date().toISOString();
  return task;
}

/** Borra una tarea; queda en la papelera para poder deshacerlo. */
export function deleteTask(store: Store, request: Request, id: string): void {
  requireUser(store, request);
  const task = store.tasks.get(id);
  if (!task) throw new HttpError(404, "no existe");
  store.tasks.delete(id);
  store.trash.set(id, task);
}

/** Devuelve a la lista una tarea borrada por su dueño. */
export function restoreTask(store: Store, request: Request, id: string): Task {
  const user = requireUser(store, request);
  const task = store.trash.get(id);
  if (!task) throw new HttpError(404, "no está en la papelera");
  if (task.ownerId !== user) throw new HttpError(403, "no es tuya");
  store.trash.delete(id);
  store.tasks.set(id, task);
  return task;
}
