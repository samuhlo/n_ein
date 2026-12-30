// =============================================================================
// [CHECK] LA SESIÓN CON PI REAL
// La interfaz con Pi dentro del proceso y un proveedor determinista: enviar,
// encolar, interrumpir, contestar a la guarda, seguir a otro worktree, cambiar
// de sesión, caerse, reabrir y salir sin dejar nada detrás. Cómo se pinta cada
// cosa lo comprueba screens.ts.
// =============================================================================
import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { argv, bench, FakeTerminal, KEY, root, until } from "./screen.ts";

const { area, project, home } = bench("turn");
process.chdir(project);
process.env.HERDR_ENV = "1";
process.env.HERDR_PANE_ID = "w1:p1";
process.env.TMPDIR = area;
process.env.N_EIN_TUI_COPY = "file";
delete process.env.VISUAL;
writeFileSync(join(area, "editor"), `#!/bin/sh\nprintf '%s\\n' "$@" > "${join(area, "abierto")}"\n`, { mode: 0o755 });
process.env.EDITOR = `${join(area, "editor")} -u NONE`;
const { openHost } = await import("../../session/src/host.ts");
const { PiEngine } = await import("../../session/src/pi-engine.ts");
const { App } = await import("../../session/src/app.ts");
const { Stored, savedSessions } = await import("../../session/src/stored.ts");
const { listenReviews } = await import("../../session/src/review.ts");
const { screen: paint } = await import("../../session/src/screen.ts");
const { strip } = await import("../../session/src/text.ts");

const git = (cwd: string, ...args: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-C", cwd, ...args], { encoding: "utf8" });
writeFileSync(join(project, "a.txt"), "uno\n");
git(project, "add", ".");
git(project, "commit", "-qm", "base");

const sessions = join(home, "sessions");
const terminal = new FakeTerminal();
const open = async (...extra: string[]) => PiEngine.start(await openHost(argv(...extra), project));
let engine = await open();
const app = new App(engine, {
  project, packageRoot: root, channel: "dev", lang: "es", resumed: false, stored: new Stored(root, "dev"), terminal,
  sessions: () => savedSessions(sessions, project), reopen: async () => (engine = await open("--continue")),
});
const s = app.session;
app.start();
const screen = (): string => paint(s).lines.map(strip).join("\n");
const idle = (what: string): Promise<void> => until(what, () => !s.working, screen);
const seen = (text: string): Promise<void> => until(text, () => screen().includes(text), screen);
const type = (text: string): void => { for (const char of text) terminal.press(char); };
const send = (text: string): void => { type(text); terminal.press(KEY.enter); };
const times = (text: string): number => screen().split(text).length - 1;

// [UI] Abre vacía, con las teclas del pie, el fondo de la marca y el ratón pedido
await seen("enter envía");
await until("lo pintado llega a la terminal", () => strip(terminal.written).includes("enter envía"), screen);
assert.match(terminal.written, /\x1b\]11;#0B0B0B\x07/);
assert.match(terminal.written, /\x1b\[\?1002h/);

// [FLOW] Un encargo sin herramienta, y otro con ella: recibo, cierre y título
send("hola ñandú");
await seen("TUI_DONE sin herramienta.");
await idle("cierre del turno");
assert.match(screen(), /▏ hola ñandú/);
assert.match(screen(), /✓ 0 s/);
send("bash: echo uno");
await seen("TUI_DONE tras la herramienta.");
await idle("cierre del turno con herramienta");
await until("el recibo asentado", () => /✓ ejecuta +echo uno {2}· 1 línea/.test(screen()), screen);

// [FLOW] Encolar durante un comando, interrumpir y recuperar lo encolado en la entrada
send("bash: sleep 31");
await until("el comando en marcha", () => spawnSync("pgrep", ["-f", "sleep 31"]).status === 0, screen);
send("y después esto");
await seen("en cola  y después esto");
terminal.press(KEY.esc);
await idle("interrupción");
assert.equal(spawnSync("pgrep", ["-f", "sleep 31"]).status, 1, "el comando interrumpido no sigue vivo");
await seen("interrumpido");
assert.equal(s.editor.value, "y después esto");

// [AUTH] Con un borrador a medias el revisor no puede entregar; sin él, abre el turno
const reviews = listenReviews(() => s);
const ask = (request: object): Promise<string> => new Promise((resolve, reject) => {
  const socket = connect(reviews.path, () => socket.write(`${JSON.stringify(request)}\n`));
  let answer = "";
  socket.setEncoding("utf8").on("data", (part) => { answer += part; }).on("error", reject).on("close", () => resolve(answer && JSON.parse(answer)));
});
const review = { Repo: project, Pane: "w1:p1", Session: (await engine.stats()).session, Branch: "trabajo", Chain: "", Send: true, English: false };
assert.equal(await ask(review), "draft");
terminal.press(KEY.ctrlC);
await seen("borrador guardado");
assert.equal(await ask({ ...review, Branch: "otra" }), "branch");
assert.equal(await ask({ ...review, Session: "otra" }), "session");
assert.equal(await ask({ ...review, Repo: "/otro" }), `elsewhere:${project}`);
assert.equal(await ask({ ...review, Send: false }), "");
await ask({ ...review, Pane: "ajeno" }).then((answer) => assert.equal(answer, "", "otro panel no recibe respuesta"));
assert.equal(await ask(review), "");
await seen("▏ aplica la revisión");
await idle("la revisión");
reviews.close();

// [AUTH] La guarda pregunta; esc es «no», lo que se venía tecleando no contesta y ejecutar lo hace una vez
mkdirSync(join(project, "victima"));
send("bash: rm -rf victima");
await seen("COMANDO DESTRUCTIVO");
terminal.press(KEY.esc);
await idle("rechazo");
assert.ok(existsSync(join(project, "victima")), "esc no ejecuta");
send("bash: rm -rf victima");
await seen("COMANDO DESTRUCTIVO");
terminal.press(KEY.down, KEY.enter);
await Bun.sleep(100);
assert.ok(existsSync(join(project, "victima")) && screen().includes("COMANDO DESTRUCTIVO"), "lo que se venía tecleando no contesta");
await Bun.sleep(600);
terminal.press(KEY.down, KEY.enter);
await idle("aceptación");
assert.ok(!existsSync(join(project, "victima")), "ejecutar borra la carpeta");

// [UI] shift+tab cambia el modo bajo la entrada, también con ein trabajando, y manual pregunta por cada comando
await seen("// AUTOMÁTICO (mayús+tab)");
send("bash: sleep 32");
await until("el comando en marcha", () => spawnSync("pgrep", ["-f", "sleep 32"]).status === 0, screen);
terminal.press("\x1b[Z");
await seen("// MANUAL (mayús+tab)");
terminal.press(KEY.esc);
await idle("interrumpido");
send("bash: touch permiso.txt");
await seen("PERMISO PARA EJECUTAR");
await Bun.sleep(650);
terminal.press(KEY.enter);
await idle("permitido una vez");
assert.ok(existsSync(join(project, "permiso.txt")));
terminal.press("\x1b[Z", "\x1b[Z", "\x1b[Z");
await seen("// AUTOMÁTICO (mayús+tab)");
execFileSync("rm", [join(project, "permiso.txt")]);

// [DATA] El carril sigue al worktree donde el agente trabaja: su nombre, su rama, su encargo y sus cambios
assert.match(screen(), /«bash: touch permiso\.txt»/, "sin documento, el carril enseña lo último que se pidió");
const other = join(area, "otro arbol");
git(project, "worktree", "add", "-q", "-b", "feat/otra", other);
mkdirSync(join(other, "docs/work"), { recursive: true });
writeFileSync(join(other, "docs/work/2026-12-23-otra.md"), "# Otra\n\nEstado: activo · Rama: feat/otra\nObjetivo: seguir al agente.\n\n## Tareas\n\n- [ ] T1 · mirar allí\n");
send(`bash: cd "${other}" && echo dos > a.txt`);
await seen("seguir al agente");
for (const text of ["T1 mirar allí", "worktree  otro arbol", "feat/otra", "a.txt"]) assert.ok(screen().includes(text), `${text}\n${screen()}`);
await idle("trabajo en el otro worktree");
terminal.press(KEY.tab, KEY.tab);
await seen("+ dos");
// Se abre $EDITOR en la línea elegida, con la terminal cedida, y al cerrarlo la vista sigue ahí.
terminal.press(KEY.down, KEY.enter);
await until("el editor", () => existsSync(join(area, "abierto")) && terminal.running, screen);
assert.deepEqual(readFileSync(join(area, "abierto"), "utf8").split("\n").slice(0, 3), ["-u", "NONE", "+1"]);
assert.match(readFileSync(join(area, "abierto"), "utf8"), /otro arbol\/a\.txt\n$/);
await seen("+ dos");
terminal.press(KEY.esc, KEY.tab, "y");
// Sin esperar a nada: el fichero está escrito antes de que la pantalla diga dónde.
assert.equal(readFileSync(join(area, "n-ein-copiado.txt"), "utf8"), "TUI_DONE tras la herramienta.\n", "sin portapapeles, lo copiado va a un fichero");
await seen("copiado en");
assert.equal(statSync(join(area, "n-ein-copiado.txt")).mode & 0o777, 0o600);
// Uno que ya estaba a la vista de otros se sustituye por uno privado.
chmodSync(join(area, "n-ein-copiado.txt"), 0o644);
terminal.press("y");
await until("la segunda copia, privada", () => (statSync(join(area, "n-ein-copiado.txt")).mode & 0o777) === 0o600, screen);
assert.deepEqual(readdirSync(area).filter((name) => name.startsWith("n-ein-copiado")), ["n-ein-copiado.txt"]);
terminal.press(KEY.esc);
send(`bash: cd "${project}" && ls`);
await until("el principal, que no se nombra", () => !screen().includes("worktree  "), screen);
assert.ok(screen().includes("seguir al agente"), "el encargo no desaparece al cambiar de sitio");
await idle("de vuelta");

// [FLOW] Otra conversación, y volver a la primera desde la lista
const first = (await engine.stats()).session;
send("/nuevo");
await until("conversación vacía", () => s.entries.length === 0, screen);
send("segunda");
await seen("TUI_DONE sin herramienta.");
await idle("segunda conversación");
assert.notEqual((await engine.stats()).session, first);
// Con el carril midiendo todavía la conversación anterior, la lista dice cuál está abierta de verdad.
s.rail = { ...s.rail, stats: { ...s.rail.stats, session: first } };
send("/sesiones");
await seen("SESIONES");
assert.match(screen(), /segunda · abierta/);
terminal.press(KEY.down, KEY.enter);
await until("la primera conversación", () => s.entries.some((entry) => entry.text === "hola ñandú"), screen);
assert.equal((await engine.stats()).session, first);
const stored = (name: string): Record<string, unknown> => JSON.parse(readFileSync(join(area, "nein/dev", name), "utf8"));
await until("la sesión en uso apuntada para el launcher", () => (stored("tui-sessions.json").sessions as string[]).at(-1) === first, screen);

// [FLOW] Las preferencias se guardan, y el reintento de un fallo pasajero se cuenta
terminal.press(KEY.ctrlT);
assert.deepEqual(stored("tui.json"), { schema: 1, hideThinking: true });
send("falla una vez");
await seen("reintento 1 de");
await seen("TUI_DONE sin herramienta.");
await idle("tras reintentar");

// [FLOW] Sin login de Claude se dice la causa una vez y dónde entrar: el comando de Claude abriría otro hogar
send("login caducado");
await idle("tras el login caducado");
// Se mira lo que dice el aviso: en pantalla, una ruta larga se parte donde toque.
const advice = s.entries.at(-1)?.text ?? "";
assert.match(advice, /bin\/n-ein-claude-dev .*\/login/);
assert.doesNotMatch(advice, /nein --runtime claude/, "el nein del PATH abriría el Claude de otra instalación");
assert.equal(times("Failed to authenticate"), 1, screen());
assert.doesNotMatch(screen(), /claude auth login|setup-token/);
const before = s.entries.length;
send("login caducado google");
await idle("tras el login caducado de Google");
const told = s.entries.slice(before).map((entry) => entry.text).join("\n");
assert.match(told, /Run \/login to sign in again[^]*nein-setup/);
assert.doesNotMatch(told, /Claude de n_ein/, "entrar en Claude no arregla el de Google");

// [FLOW] Si Pi cae se dice la causa, lo pendiente no se ejecuta y r reabre la sesión guardada
mkdirSync(join(project, "victima"));
send("bash: rm -rf victima");
await seen("COMANDO DESTRUCTIVO");
engine.fail(new Error("extensión rota"));
await seen("× Pi se cerró");
assert.match(screen(), /extensión rota/);
terminal.press("r");
await until("la sesión reabierta", () => s.gone === undefined && s.entries.some((entry) => entry.text === "hola ñandú"), screen);
assert.ok(existsSync(join(project, "victima")), "la caída no ejecuta lo pendiente");
send("hola");
await until("un turno tras reabrir", () => times("TUI_DONE sin herramienta.") > 0 && !s.working, screen);

// [FLOW] Salir con una pregunta abierta es «no», y la sesión queda guardada
send("bash: rm -rf victima");
await seen("COMANDO DESTRUCTIVO");
terminal.press(KEY.ctrlC, KEY.ctrlC);
await app.closed;
assert.ok(existsSync(join(project, "victima")), "salir no ejecuta lo pendiente");
assert.equal(terminal.running, false, "la terminal queda libre");
assert.match(terminal.written, /\x1b\[\?1049l$/);
const saved = readdirSync(sessions, { recursive: true }).map(String).filter((name) => name.endsWith(".jsonl"));
assert.equal(saved.length, 2, "una sesión por conversación");

console.log("sesión: cola, guarda, worktree, revisor, sesiones, caída, reapertura y salida con Pi real");
process.exit(0);
