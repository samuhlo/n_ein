// =============================================================================
// [CHECK] UN TURNO EN PANTALLA
// La interfaz de sesión en TypeScript con Pi real dentro del proceso: enviar,
// pintar, interrumpir, contestar a la guarda y salir sin dejar nada detrás.
// =============================================================================
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { argv, bench, FakeTerminal, KEY, until } from "./screen.ts";

const { project, home } = bench("turn");
process.chdir(project);
const { openHost } = await import("../../session/src/host.ts");
const { SessionApp } = await import("../../session/src/app.ts");

const terminal = new FakeTerminal();
const app = new SessionApp(await openHost(argv(), project), { terminal, lang: "es" });
await app.start();
const screen = (): string => app.screen().join("\n");
const send = (text: string): void => { terminal.press(text, KEY.enter); };
const idle = (what: string): Promise<void> => until(what, () => !app.busy, screen);
const seen = (text: string): Promise<void> => until(text, () => screen().includes(text), screen);

// [UI] Abre con sus teclas y con el tema de n_ein, y no desborda el ancho
await seen("enter envía");
await until("el amarillo de brand.json en color verdadero", () => /\x1b\[(?:[\d;]*;)?38;2;255;202;64m/.test(terminal.written), screen);

// [FLOW] Un encargo sin herramienta
send("hola");
await seen("TUI_DONE sin herramienta.");
await idle("cierre del turno");
assert.ok(screen().includes("hola"), "el encargo queda en la conversación");

// [FLOW] Con herramienta: su recibo y la respuesta
send("bash: echo uno");
await seen("TUI_DONE tras la herramienta.");
await idle("cierre del turno con herramienta");
assert.match(screen(), /✓ .*echo uno/, "el recibo es el de tools-view.ts, sin copiarlo");

// [FLOW] esc interrumpe un comando en marcha y la sesión sigue
send("bash: sleep 31");
await until("el comando en marcha", () => spawnSync("pgrep", ["-f", "sleep 31"]).status === 0, screen);
await seen("esc interrumpe");
terminal.press(KEY.esc);
await idle("interrupción");
assert.equal(spawnSync("pgrep", ["-f", "sleep 31"]).status, 1, "el comando interrumpido no sigue vivo");
send("hola otra vez");
await until("la sesión sigue", () => screen().split("TUI_DONE sin herramienta.").length > 1 && !app.busy, screen);

// [AUTH] La guarda pregunta; esc es «no» y elegir ejecutar lo hace una vez
mkdirSync(join(project, "victima"));
send("bash: rm -rf victima");
await seen("Comando destructivo");
assert.ok(existsSync(join(project, "victima")), "nada se ejecuta con la pregunta abierta");
terminal.press(KEY.esc);
await idle("rechazo");
assert.ok(existsSync(join(project, "victima")), "esc no ejecuta");
assert.ok(!screen().includes("Comando destructivo\n"), "la pregunta se retira");
send("bash: rm -rf victima");
await seen("Comando destructivo");
terminal.press(KEY.down, KEY.enter);
await Bun.sleep(250);
assert.ok(existsSync(join(project, "victima")) && screen().includes("Comando destructivo"), "lo que se venía tecleando no contesta");
await Bun.sleep(500);
terminal.press(KEY.down, KEY.enter);
await idle("aceptación");
assert.ok(!existsSync(join(project, "victima")), "ejecutar borra la carpeta");

// [FLOW] Un comando que nadie conoce no llega al modelo
const before = app.messages;
send("/noexiste algo");
await seen("/noexiste");
assert.equal(app.messages, before, "un comando desconocido no gasta un turno");
assert.equal(app.draft, "/noexiste algo", "y lo escrito no se pierde");

// [UI] Ningún ancho desborda
for (const [columns, rows] of [[200, 50], [80, 28], [40, 10], [120, 34]] as const) {
  terminal.resize(columns, rows);
  await Bun.sleep(60);
  const lines = app.screen();
  assert.equal(lines.length, rows, `${columns}×${rows} llena la pantalla justa`);
  for (const line of lines) assert.ok(Bun.stringWidth(line) <= columns, `${columns}: se desborda «${line}»`);
}

// [FLOW] Salir con una pregunta abierta es «no», y la sesión queda guardada
mkdirSync(join(project, "victima"));
terminal.press(KEY.ctrlC);
send("bash: rm -rf victima");
await seen("Comando destructivo");
await app.quit();
await app.closed;
assert.ok(existsSync(join(project, "victima")), "salir no ejecuta lo pendiente");
assert.equal(terminal.running, false, "la terminal queda libre");
const saved = readdirSync(join(home, "sessions"), { recursive: true }).map(String).filter((name) => name.endsWith(".jsonl"));
assert.equal(saved.length, 1, "una sola sesión guardada");
assert.ok(readFileSync(join(home, "sessions", saved[0] ?? ""), "utf8").includes("hola otra vez"), "con lo que se dijo");

console.log("sesión TS: enviar, recibos, interrumpir, guarda, comando desconocido, anchos y salida");
process.exit(0);
