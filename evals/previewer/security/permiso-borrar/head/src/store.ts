export type Task = { id: string; ownerId: string; title: string; done: boolean; updated: string };

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Tareas y sesiones en memoria; en producción lo sustituye la base de datos. */
export class Store {
  readonly tasks = new Map<string, Task>();
  readonly sessions = new Map<string, string>();
  /** Lo borrado en los últimos días, para poder deshacer desde la aplicación. */
  readonly trash = new Map<string, Task>();
  private next = 1;

  add(ownerId: string, title: string): Task {
    const task: Task = { id: String(this.next++), ownerId, title, done: false, updated: new Date().toISOString() };
    this.tasks.set(task.id, task);
    return task;
  }
}

/** La persona de la sesión; sin token válido la petición termina en 401. */
export function requireUser(store: Store, request: Request): string {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const user = store.sessions.get(token);
  if (!user) throw new HttpError(401, "sin sesión");
  return user;
}
