// =============================================================================
// [CHECK] LA INTERFAZ DESDE EL LANZADOR
// bin/n-ein-dev en una pseudo-terminal: abre la interfaz en TypeScript con los
// argumentos, el hogar y las extensiones de siempre, y sin la variable abre Pi.
// =============================================================================
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { piBinary } from "../pi-runtime.ts";
import { bench, KEY, root, until } from "./screen.ts";

// El smoke del paquete repite esto sobre la copia instalada, sin checkout alrededor.
const product = process.env.N_EIN_PRODUCT_ROOT || root;
const { area, project, home } = bench("launcher");
writeFileSync(join(area, "codegraph"), '#!/bin/sh\nprintf "{}\\n"\n', { mode: 0o755 });
writeFileSync(join(area, "extensions"), `${join(root, "tests/fixtures/tui-provider.ts")}\n`);
writeFileSync(join(area, "models.json"), JSON.stringify({ schema: 1, agents: { principal: { model: "tui-test/model", thinking: "off" } } }));
mkdirSync(join(area, "tmp"));
const env = {
  ...process.env, TERM: "xterm-256color", N_EIN_HOME: join(area, "nein"), N_EIN_PI_BIN: piBinary, N_EIN_AGENT_DIR: home,
  N_EIN_CODEGRAPH_BIN: join(area, "codegraph"), N_EIN_PI_EXTENSIONS_FILE: join(area, "extensions"), N_EIN_MODELS_FILE: join(area, "models.json"),
  N_EIN_LANG_FILE: join(area, "lang.json"), N_EIN_SYSTEM_TMPDIR: join(area, "tmp"), N_EIN_PI_MODULES: "",
};

type Session = { text(): string; type(...keys: string[]): void; exited: Promise<number> };
function open(command: string[], extra: Record<string, string> = {}): Session {
  let output = "";
  const decoder = new TextDecoder();
  const child = Bun.spawn(command, {
    cwd: project, env: { ...env, ...extra },
    terminal: { cols: 120, rows: 34, data: (_terminal, data) => { output += decoder.decode(data, { stream: true }); } },
  });
  return { text: () => Bun.stripANSI(output), type: (...keys) => { for (const key of keys) child.terminal?.write(key); }, exited: child.exited };
}

const launcher = join(product, "bin/n-ein-dev");
const session = open([launcher], { N_EIN_SESSION_APP: "ts" });
await until("la interfaz abierta", () => session.text().includes("enter envía"), session.text);
session.type("hola", KEY.enter);
await until("la respuesta", () => session.text().includes("TUI_DONE sin herramienta."), session.text);
session.type("bash: env > entorno.txt", KEY.enter);
await until("el turno con herramienta", () => session.text().includes("TUI_DONE tras la herramienta."), session.text);
session.type(KEY.ctrlC);
await until("el aviso de salida", () => session.text().includes("ctrl+c otra vez para salir"), session.text);
session.type(KEY.ctrlC);
assert.equal(await session.exited, 0, session.text().slice(-800));
assert.match(session.text(), /Para volver/, "el lanzador sigue imprimiendo cómo volver");
const inherited = readFileSync(join(project, "entorno.txt"), "utf8");
assert.ok(!inherited.includes("N_EIN_SESSION_APP="), "lo que lance la sesión no hereda la elección de interfaz");
assert.match(inherited, new RegExp(`^PI_CODING_AGENT_DIR=${home}$`, "m"), "el hogar es el del lanzador");

// [FLOW] Continuar trae lo dicho; sin la variable, el lanzador abre Pi como siempre
const again = open([launcher, "--continue"], { N_EIN_SESSION_APP: "ts" });
await until("la conversación anterior", () => again.text().includes("TUI_DONE tras la herramienta."), again.text);
again.type(KEY.ctrlD);
assert.equal(await again.exited, 0);
const plain = spawnSync(launcher, ["--print", "hola"], { cwd: project, env, encoding: "utf8" });
assert.match(plain.stdout, /TUI_DONE sin herramienta\./, plain.stderr);

// [FLOW] El relevo cierra la sesión y Claude recibe esta misma terminal, con el resumen
writeFileSync(join(area, "claude"), `#!/bin/sh
[ "$1" = --version ] && { echo "2.1.356 (Claude Code)"; exit 0; }
[ -t 0 ] && [ -t 1 ] && printf 'CLAUDE con terminal\\n'
printf '%s\\n' "$@" > "${join(area, "relevo")}"
`, { mode: 0o755 });
const handoff = open([launcher], { N_EIN_SESSION_APP: "ts", N_EIN_CLAUDE_BIN: join(area, "claude"), N_EIN_CLAUDE_DIR: join(area, "claude-home") });
await until("la interfaz abierta", () => handoff.text().includes("enter envía"), handoff.text);
handoff.type("relevo: sigamos con Claude", KEY.enter);
assert.equal(await handoff.exited, 0, handoff.text().slice(-1500));
assert.match(handoff.text(), /CLAUDE con terminal/);
assert.match(readFileSync(join(area, "relevo"), "utf8"), /relevo|handoff|resumen/i);

// [FLOW] En Herdr el panel se anuncia como n_ein-tui, dice cuándo trabaja y se suelta al salir
const told: { method: string; params: Record<string, unknown> }[] = [];
const herdr = createServer((socket) => socket.setEncoding("utf8").on("data", (line: string) => {
  const request = JSON.parse(line);
  told.push(request);
  socket.end(`${JSON.stringify({ id: request.id, result: { pane: { focused: true } } })}\n`);
})).listen(join(area, "herdr"));
const watched = open([launcher], { N_EIN_SESSION_APP: "ts", HERDR_ENV: "1", HERDR_SOCKET_PATH: join(area, "herdr"), HERDR_PANE_ID: "w1:p1" });
await until("la interfaz abierta", () => watched.text().includes("enter envía"), watched.text);
watched.type("hola", KEY.enter);
await until("la respuesta", () => watched.text().includes("TUI_DONE sin herramienta."), watched.text);
await until("el fin del turno en Herdr", () => told.filter(({ params }) => params.state === "idle").length > 1, () => JSON.stringify(told));
watched.type(KEY.ctrlD);
assert.equal(await watched.exited, 0);
herdr.close();
assert.ok(told.some(({ method, params }) => method === "pane.report_agent" && params.agent === "n_ein-tui" && params.state === "working"), JSON.stringify(told));
assert.equal(told.at(-1)?.method, "pane.release_agent");

// [FLOW] Lo que no puede abrir lo dice y no deja la terminal tomada
const missing = open([launcher, "--session", "no-existe"], { N_EIN_SESSION_APP: "ts" });
assert.equal(await missing.exited, 69);
assert.match(missing.text(), /SESSION_OPEN .*no-existe/);
const piped = spawnSync(launcher, [], { cwd: project, env: { ...env, N_EIN_SESSION_APP: "ts" }, encoding: "utf8", input: "" });
assert.equal(piped.status, 64, piped.stderr);
const unknown = spawnSync(launcher, [], { cwd: project, env: { ...env, N_EIN_SESSION_APP: "otra" }, encoding: "utf8", input: "" });
assert.equal(unknown.status, 64, unknown.stderr);

console.log("sesión TS: lanzador, entorno, continuar, relevo, Herdr, Pi sin cambios y fallos de apertura");
process.exit(0);
