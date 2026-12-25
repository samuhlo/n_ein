// =============================================================================
// [CHECK] LA INTERFAZ DESDE EL LANZADOR
// bin/n-ein-dev en una pseudo-terminal: abre la interfaz de n_ein con los
// argumentos, el hogar y las extensiones de siempre, y sin la variable abre Pi.
// =============================================================================
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { piBinary } from "../pi-runtime.ts";
import { bench, KEY, root, until } from "./screen.ts";

// El smoke del paquete repite esto sobre la copia instalada, sin checkout alrededor.
const product = process.env.N_EIN_PRODUCT_ROOT || root;
const { area, project, home } = bench("launcher");
writeFileSync(join(area, "codegraph"), `#!/bin/sh
if [ -t 0 ] || [ -t 1 ] || [ -t 2 ]; then echo "$@" >> "${join(area, "con-terminal")}"; fi
printf "{}\\n"
`, { mode: 0o755 });
writeFileSync(join(area, "extensions"), `${join(root, "tests/fixtures/tui-provider.ts")}\n`);
writeFileSync(join(area, "models.json"), JSON.stringify({ schema: 1, agents: { principal: { model: "tui-test/model", thinking: "off" } } }));
mkdirSync(join(area, "tmp"));
const env = {
  ...process.env, TERM: "xterm-256color", N_EIN_HOME: join(area, "nein"), N_EIN_PI_BIN: piBinary, N_EIN_AGENT_DIR: home,
  N_EIN_CODEGRAPH_BIN: join(area, "codegraph"), N_EIN_CODEGRAPH_ALLOW_TEMP: "1", N_EIN_PI_EXTENSIONS_FILE: join(area, "extensions"), N_EIN_MODELS_FILE: join(area, "models.json"),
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
const session = open([launcher], { N_EIN_SESSION_APP: "nein" });
await until("la interfaz abierta", () => session.text().includes("enter envía"), session.text);
session.type("hola", KEY.enter);
await until("la respuesta", () => session.text().includes("TUI_DONE sin herramienta."), session.text);
session.type("bash: env > entorno.txt", KEY.enter);
await until("el turno con herramienta", () => session.text().includes("TUI_DONE tras la herramienta."), session.text);
session.type(KEY.ctrlC);
await until("el aviso de salida", () => session.text().includes("ctrl+c otra vez para salir"), session.text);
session.type(KEY.ctrlC);
assert.equal(await session.exited, 0, session.text().slice(-800));
assert.doesNotMatch(session.text(), /Para volver/, "la pista de Pi no es de esta interfaz: el launcher la reabre");
// BLINDAJE -> Un bun auxiliar que herede la terminal le devuelve al salir el modo que encontró, a media sesión.
assert.ok(!existsSync(join(area, "con-terminal")), "lo que prepara Pi no tiene la terminal de la interfaz");
const inherited = readFileSync(join(project, "entorno.txt"), "utf8");
assert.ok(!inherited.includes("N_EIN_SESSION_APP="), "lo que lance la sesión no hereda la elección de interfaz");
assert.match(inherited, new RegExp(`^PI_CODING_AGENT_DIR=${home}$`, "m"), "el hogar es el del lanzador");

// [FLOW] Continuar trae lo dicho; sin la variable, el lanzador abre Pi como siempre
const again = open([launcher, "--continue"], { N_EIN_SESSION_APP: "nein" });
await until("la conversación anterior", () => again.text().includes("TUI_DONE tras la herramienta."), again.text);
again.type(KEY.ctrlD);
assert.equal(await again.exited, 0);
const plain = spawnSync(launcher, ["--print", "hola"], { cwd: project, env, encoding: "utf8" });
assert.match(plain.stdout, /TUI_DONE sin herramienta\./, plain.stderr);

// [UI] En la interfaz de Pi, el modo va en su línea de estado y shift+tab lo cambia: su tecla para el esfuerzo pasa a alt+e
const pi = open([launcher]);
await until("Pi con el modo a la vista", () => pi.text().includes("// AUTOMÁTICO (shift+tab)"), pi.text);
// BLINDAJE -> Pi enseña el modo antes de atender los atajos de las extensiones: lo pulsado en ese hueco se pierde.
let pressed = 0;
await until("manual en Pi", () => {
  if (pi.text().includes("// MANUAL (shift+tab)")) return true;
  if (Date.now() - pressed > 500) { pressed = Date.now(); pi.type("\x1b[Z"); }
  return false;
}, pi.text);
assert.doesNotMatch(pi.text(), /conflicts with built-in/);
pi.type(KEY.ctrlD);
assert.equal(await pi.exited, 0, pi.text().slice(-800));
assert.deepEqual(JSON.parse(readFileSync(join(home, "keybindings.json"), "utf8")), { "app.thinking.cycle": "alt+e" });
writeFileSync(join(home, "keybindings.json"), JSON.stringify({ "app.thinking.cycle": "ctrl+y" }));
spawnSync(launcher, ["--print", "hola"], { cwd: project, env, encoding: "utf8" });
assert.deepEqual(JSON.parse(readFileSync(join(home, "keybindings.json"), "utf8")), { "app.thinking.cycle": "ctrl+y" }, "la tecla que eligió el usuario se respeta");

const planning = open([launcher, "--permission-mode", "plan"], { N_EIN_SESSION_APP: "nein" });
await until("abierta en plan", () => planning.text().includes("// PLAN (mayús+tab)"), planning.text);
planning.type(KEY.ctrlD);
assert.equal(await planning.exited, 0);

// [FLOW] El relevo cierra la sesión y Claude recibe esta misma terminal, con el resumen
writeFileSync(join(area, "claude"), `#!/bin/sh
[ "$1" = --version ] && { echo "2.1.356 (Claude Code)"; exit 0; }
[ -t 0 ] && [ -t 1 ] && printf 'CLAUDE con terminal\\n'
[ -n "\${N_EIN_REVIEW_SOCKET+x}" ] && printf 'CLAUDE con lo de otra sesión\\n'
printf '%s\\n' "$@" > "${join(area, "relevo")}"
`, { mode: 0o755 });
const handoff = open([launcher], { N_EIN_SESSION_APP: "nein", N_EIN_CLAUDE_BIN: join(area, "claude"), N_EIN_CLAUDE_DIR: join(area, "claude-home") });
await until("la interfaz abierta", () => handoff.text().includes("enter envía"), handoff.text);
handoff.type("relevo: sigamos con Claude", KEY.enter);
assert.equal(await handoff.exited, 0, handoff.text().slice(-1500));
assert.match(handoff.text(), /CLAUDE con terminal/);
assert.doesNotMatch(handoff.text(), /CLAUDE con lo de otra/, "el entorno del relevo no arrastra lo que puso la interfaz");
assert.match(readFileSync(join(area, "relevo"), "utf8"), /relevo|handoff|resumen/i);

// [FLOW] En Herdr el panel se anuncia como n_ein-tui, dice cuándo trabaja y se suelta al salir
const told: { method: string; params: Record<string, unknown> }[] = [];
const herdr = createServer((socket) => socket.setEncoding("utf8").on("data", (line: string) => {
  const request = JSON.parse(line);
  told.push(request);
  socket.end(`${JSON.stringify({ id: request.id, result: { pane: { focused: true } } })}\n`);
})).listen(join(area, "herdr"));
const watched = open([launcher], { N_EIN_SESSION_APP: "nein", HERDR_ENV: "1", HERDR_SOCKET_PATH: join(area, "herdr"), HERDR_PANE_ID: "w1:p1" });
await until("la interfaz abierta", () => watched.text().includes("enter envía"), watched.text);
watched.type("hola", KEY.enter);
await until("la respuesta", () => watched.text().includes("TUI_DONE sin herramienta."), watched.text);
await until("el fin del turno en Herdr", () => told.filter(({ params }) => params.state === "idle").length > 1, () => JSON.stringify(told));
watched.type(KEY.ctrlD);
assert.equal(await watched.exited, 0);
herdr.close();
assert.ok(told.some(({ method, params }) => method === "pane.report_agent" && params.agent === "n_ein-tui" && params.state === "working"), JSON.stringify(told));
assert.equal(told.at(-1)?.method, "pane.release_agent");

// [FLOW] La ruta del hook de Moshi en la lista enciende los avisos integrados, sin cargar otro emisor
const own = join(area, "casa"), hooks = join(own, ".pi/agent/extensions");
mkdirSync(hooks, { recursive: true });
mkdirSync(join(area, "bin"));
writeFileSync(join(hooks, "moshi-hooks.ts"), "throw new Error('no se carga');\n");
writeFileSync(join(area, "bin/moshi-hook"), `#!/bin/sh\ncat >> "${join(area, "moshi")}"\n`, { mode: 0o755 });
writeFileSync(join(area, "extensions-moshi"), `${join(root, "tests/fixtures/tui-provider.ts")}\n~/.pi/agent/extensions/moshi-hooks.ts\n`);
const phone = open([launcher], { N_EIN_SESSION_APP: "nein", HOME: own, PATH: `${join(area, "bin")}:${process.env.PATH}`, N_EIN_PI_EXTENSIONS_FILE: join(area, "extensions-moshi") });
await until("la interfaz abierta", () => phone.text().includes("enter envía"), phone.text);
phone.type("hola", KEY.enter);
await until("la respuesta", () => phone.text().includes("TUI_DONE sin herramienta."), phone.text);
await until("el aviso a Moshi", () => existsSync(join(area, "moshi")), phone.text);
phone.type(KEY.ctrlD);
assert.equal(await phone.exited, 0);

// [FLOW] doctor abre Pi como la interfaz, sin terminal ni modelo, y sale
const check = (extra: Record<string, string>): { status: number | null; stdout: string; stderr: string } =>
  spawnSync(launcher, ["--check", "--no-session"], { cwd: project, env: { ...env, N_EIN_SESSION_APP: "nein", ...extra }, encoding: "utf8", input: "" });
const ready = check({});
assert.match(ready.stdout, /^sesión lista: \d+ comandos$/m, ready.stderr);
assert.equal(ready.status, 0);
writeFileSync(join(area, "rota.ts"), "throw new Error('extensión rota');\n");
writeFileSync(join(area, "extensions-rota"), `${join(area, "rota.ts")}\n`);
const broken = check({ N_EIN_PI_EXTENSIONS_FILE: join(area, "extensions-rota") });
assert.equal(broken.status, 70);
assert.match(broken.stderr, /SESSION_CHECK.*rota\.ts/);

// [FLOW] Lo que no puede abrir lo dice y no deja la terminal tomada
const missing = open([launcher, "--session", "no-existe"], { N_EIN_SESSION_APP: "nein" });
await until("por qué no abre", () => missing.text().includes("no hay ninguna sesión «no-existe»"), missing.text);
missing.type("q");
assert.equal(await missing.exited, 0);
const unprepared = open([launcher], { N_EIN_SESSION_APP: "nein", N_EIN_AGENT_DIR: join(process.env.HOME ?? "", ".pi/agent") });
await until("lo que dijo el lanzador", () => unprepared.text().includes("HOME_INVALID"), unprepared.text);
unprepared.type("q");
assert.equal(await unprepared.exited, 64, "el fallo del lanzador es el de la orden");
// [FLOW] Arreglado lo que lo impedía, reabrir lo prepara de nuevo: abre Pi con el hogar de n_ein, no con el del usuario
writeFileSync(join(area, "models-roto.json"), "{");
const mended = open([launcher], { N_EIN_SESSION_APP: "nein", N_EIN_MODELS_FILE: join(area, "models-roto.json") });
await until("el ajuste que no se entiende", () => mended.text().includes("MODELS_BAD"), mended.text);
writeFileSync(join(area, "models-roto.json"), readFileSync(join(area, "models.json"), "utf8"));
mended.type("r");
await until("la sesión tras arreglarlo", () => mended.text().includes("// AUTOMÁTICO"), mended.text);
mended.type("bash: env > entorno.txt", KEY.enter);
await until("el turno tras arreglarlo", () => mended.text().includes("TUI_DONE tras la herramienta."), mended.text);
assert.match(readFileSync(join(project, "entorno.txt"), "utf8"), new RegExp(`^PI_CODING_AGENT_DIR=${home}$`, "m"));
mended.type(KEY.ctrlD);
assert.equal(await mended.exited, 0, mended.text().slice(-800));
// [FLOW] Salir mientras se crea el índice no espera a que termine, ni lo deja en marcha
writeFileSync(join(area, "codegraph-lento"), "#!/bin/sh\nsleep 47\n", { mode: 0o755 });
const hurried = open([launcher], { N_EIN_SESSION_APP: "nein", N_EIN_CODEGRAPH_BIN: join(area, "codegraph-lento"), N_EIN_CODEGRAPH_ALLOW_TEMP: "1" });
await until("la interfaz antes que Pi", () => hurried.text().includes("enter envía"), hurried.text);
await until("el índice en marcha", () => spawnSync("pgrep", ["-f", "sleep 47"]).status === 0, hurried.text);
const left = Date.now();
hurried.type(KEY.ctrlD);
assert.equal(await hurried.exited, 0, "salir a propósito no es un fallo");
assert.ok(Date.now() - left < 3_000, "salir no espera al índice");
assert.equal(spawnSync("pgrep", ["-f", "sleep 47"]).status, 1, "el índice a medias no sigue vivo");
const piped = spawnSync(launcher, [], { cwd: project, env: { ...env, N_EIN_SESSION_APP: "nein" }, encoding: "utf8", input: "" });
assert.equal(piped.status, 64, piped.stderr);
const unknown = spawnSync(launcher, [], { cwd: project, env: { ...env, N_EIN_SESSION_APP: "otra" }, encoding: "utf8", input: "" });
assert.equal(unknown.status, 64, unknown.stderr);

console.log("sesión: lanzador, entorno, continuar, relevo, Herdr, Moshi, doctor, Pi sin cambios y fallos de apertura");
process.exit(0);
