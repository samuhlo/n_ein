import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { piBinary } from "./pi-runtime.ts";

// Pi real en RPC: las cabeceras de la respuesta llegan a la extensión y acaban en la línea de estado.
const root = resolve("."),
  cwd = mkdtempSync(join(tmpdir(), "nein-usage-pi-"));
const child = spawn(
  piBinary,
  [
    "--mode", "rpc", "--no-session", "--no-extensions", "--no-skills", "--no-themes", "--no-prompt-templates", "--no-context-files",
    "-e", join(root, "pi-package/extensions/usage.ts"),
    "-e", join(root, "tests/fixtures/usage-provider.ts"),
    "--model", "usage-test/model", "--thinking", "off",
  ],
  { cwd, env: { ...process.env, PI_CODING_AGENT_DIR: join(cwd, "agent"), PI_OFFLINE: "1", PI_SKIP_VERSION_CHECK: "1" }, stdio: ["pipe", "pipe", "pipe"] },
);
let text = "",
  errors = "",
  asked = false;
const statuses = (): string[] =>
  text.split("\n").slice(0, -1).filter(Boolean).map((line) => JSON.parse(line))
    .filter((event) => event.type === "extension_ui_request" && event.statusKey === "nein-usage").map((event) => event.statusText);
child.stdout.on("data", (chunk) => {
  text += chunk.toString();
  // El segundo turno llega como por WebSocket: sin cabeceras, con la cuota en un evento del flujo.
  if (!asked && statuses().length === 1 && text.includes('"type":"agent_settled"')) {
    asked = true;
    child.stdin.write(JSON.stringify({ type: "prompt", message: "flujo" }) + "\n");
  }
  if (statuses().length >= 2) child.stdin.end();
});
child.stderr.on("data", (chunk) => (errors += chunk.toString()));
const timer = setTimeout(() => child.kill("SIGTERM"), 15_000);
child.stdin.write(JSON.stringify({ type: "prompt", message: "hola" }) + "\n");
await new Promise((done) => child.once("close", done));
clearTimeout(timer);
assert.deepEqual(statuses(), ["Codex 5h 37%", "Codex 5h 9% · sem 1%"], errors + text.slice(-2000));
console.log("usage Pi: las cabeceras de la respuesta y la cuota del flujo llegan a la línea de estado");
