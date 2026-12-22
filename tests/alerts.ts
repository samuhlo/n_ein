// [FLOW] AVISOS — Pi real delante de un Herdr y un moshi-hook de prueba.
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { piBinary } from "./pi-runtime.ts";

const area = mkdtempSync(join(tmpdir(), "a-"));
const socket = join(area, "h");
const hook = join(area, "moshi-hook");
const log = join(area, "events");
const states: string[] = [];
const notices: string[] = [];
const packets: string[] = [];
let focused = false;
const server = createServer((client) => {
  createInterface({ input: client }).once("line", (line) => {
    packets.push(line);
    const { id, method, params } = JSON.parse(line);
    if (method === "pane.report_agent") {
      assert.equal(params.pane_id, "w1:p2");
      // Herdr descarta el origen oficial de Pi si no ve su proceso en primer plano del panel.
      assert.deepEqual([params.source, params.agent], ["custom:n_ein", "n_ein-tui"]);
      states.push(params.state);
    }
    if (method === "pane.release_agent") {
      assert.deepEqual([params.pane_id, params.source, params.agent], ["w1:p2", "custom:n_ein", "n_ein-tui"]);
      states.push("released");
    }
    assert.notEqual(method, "pane.report_agent_session", "Herdr solo guarda la sesión de sus integraciones");
    if (method === "notification.show") notices.push(params.title);
    client.end(JSON.stringify({ id, result: { pane: { focused } } }) + "\n");
  });
});
await new Promise<void>((ready) => server.listen(socket, ready));
writeFileSync(hook, '#!/bin/sh\ntest "$1" = pi-hook || exit 1\ncat >> "$LOG"\n', { mode: 0o700 });
writeFileSync(log, "");
const env = {
  ...process.env, PATH: `${area}:${process.env.PATH}`, LOG: log,
  PI_CODING_AGENT_DIR: join(area, "agent"), PI_OFFLINE: "1", PI_SKIP_VERSION_CHECK: "1",
  N_EIN_TEST_ASK: JSON.stringify({ questions: [{ question: "privado", options: [{ label: "uno" }, { label: "dos" }] }] }),
  HERDR_ENV: "1", HERDR_SOCKET_PATH: socket, HERDR_PANE_ID: "w1:p2", SSH_CONNECTION: "fixture",
  N_EIN_RESUME_OWNER: String(process.pid), N_EIN_SESSION_UI: "rpc", N_EIN_MOSHI: "1",
};

async function run(waitForFailures = false): Promise<string[]> {
  const warnings: string[] = [];
  const child = spawn(piBinary, ["--mode", "rpc", "--no-session", "--no-extensions", "--no-skills", "--no-context-files",
    "-e", resolve("pi-package/extensions/ask.ts"), "-e", resolve("pi-package/extensions/alerts.ts"),
    "-e", resolve("tests/fixtures/ask-provider.ts"), "--model", "ask-test/model", "--thinking", "off"],
    { cwd: area, env, stdio: ["pipe", "pipe", "inherit"], timeout: 12_000 });
  const closed = new Promise((done) => child.once("close", done));
  const send = (packet: object): boolean => child.stdin.write(JSON.stringify(packet) + "\n");
  send({ type: "prompt", message: "texto privado" });
  let questions = 0;
  let settled = false;
  for await (const line of createInterface({ input: child.stdout })) {
    const event = JSON.parse(line);
    if (event.method === "notify" && event.notifyType === "warning") warnings.push(event.message);
    if (event.method === "select") {
      questions++;
      send({ type: "extension_ui_response", id: event.id, value: "uno" });
    }
    // La entrega va en paralelo: un turno corto puede terminar antes de que falle el receptor.
    if (event.type === "agent_settled") settled = true;
    if (settled && (!waitForFailures || warnings.length >= 2)) {
      child.stdin.end();
      settled = false;
    }
  }
  assert.equal(await closed, 0);
  assert.equal(questions, 1);
  return warnings;
}

try {
  await run();
  assert.deepEqual(states, ["idle", "working", "blocked", "working", "idle", "released"]);
  assert.deepEqual(notices, ["n_ein · Esperando respuesta", "n_ein · Turno terminado"]);
  const events = readFileSync(log, "utf8");
  assert.deepEqual(events.trim().split("\n").map((line) => JSON.parse(line).hook_event_name),
    ["UserPromptSubmit", "PermissionRequest", "PermissionResolved", "AgentEnd", "SessionEnd"]);
  assert.doesNotMatch(events + packets.join(""), /privado|ASK_DONE|transcript_path/);
  focused = true;
  env.SSH_CONNECTION = "";
  env.N_EIN_MOSHI = "0";
  await run();
  assert.equal(states.length, 12);
  assert.equal(notices.length, 2, "el panel enfocado no necesita un aviso");
  env.N_EIN_SESSION_UI = "";
  await run();
  assert.equal(states.length, 12, "RPC sin interfaz no controla el panel");
  assert.equal(readFileSync(log, "utf8"), events);
  env.N_EIN_SESSION_UI = "rpc";
  env.HERDR_SOCKET_PATH = join(area, "missing");
  env.N_EIN_MOSHI = "1";
  writeFileSync(hook, "#!/bin/sh\nexit 1\n", { mode: 0o700 });
  const warnings = await run(true);
  assert.equal(warnings.filter((text) => text.includes("Herdr")).length, 1);
  assert.equal(warnings.filter((text) => text.includes("Moshi")).length, 1);
} finally {
  server.close();
  rmSync(area, { recursive: true, force: true });
}
