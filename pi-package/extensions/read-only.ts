// [AUTH] CONSULTAS DE TERMINAL EN SOLO LECTURA
// No se ejecuta la cadena del modelo: cada consulta se traduce a una invocación fija.
import { spawnSync } from "node:child_process";
import type { ToolCallEvent } from "@earendil-works/pi-coding-agent";

const readers = new Set(["read", "grep", "find", "ls", "codegraph_explore", "nein_ask"]);
const queries = new Map([
  ["git status", "status"],
  ["git status --short", "status --short"],
  ["git diff", "diff --no-ext-diff --no-textconv"],
  ["git diff --stat", "diff --no-ext-diff --no-textconv --stat"],
  ["git diff --cached", "diff --no-ext-diff --no-textconv --cached"],
]);

export const readInstructions = `Read-only mode. Investigate and plan without changes. Use file readers, CodeGraph and questions. Bash only accepts: ${[...queries.keys()].join(", ")}. To implement, the user must switch modes with /permisos.`;

export function allowRead(event: ToolCallEvent, cwd: string): boolean {
  if (readers.has(event.toolName)) return true;
  if (event.toolName === "nein_work" && "action" in event.input) return event.input.action === "status" || event.input.action === "sessions";
  if (event.toolName !== "bash" || typeof event.input.command !== "string") return false;
  const query = queries.get(event.input.command);
  if (!query) return false;

  // Incluso status puede lanzar filtros de conversión del repositorio. Ante duda no se ejecuta.
  const env = { PATH: "/usr/bin:/bin", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_NO_LAZY_FETCH: "1" };
  const filters = spawnSync("git", ["config", "--name-only", "--get-regexp", "^filter\\..*\\.(clean|process)$"], {
    cwd, env, stdio: "ignore", timeout: 2000,
  });
  if (filters.status !== 1) return false;
  const clean = Object.entries(env).map(([key, value]) => `${key}=${value}`).join(" ");
  event.input.command = `/usr/bin/env -i ${clean} git --no-pager --no-optional-locks -c core.fsmonitor=false -c core.hooksPath=/dev/null ${query} --ignore-submodules=all`;
  return true;
}
