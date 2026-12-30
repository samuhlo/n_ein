// =============================================================================
// [CHECK] EL LAUNCHER DESDE SU ORDEN
// bin/n-ein en una pseudo-terminal: pinta, se maneja y abre cada cosa en este
// mismo proceso, con sus argumentos; y sin terminal lo escribe una vez.
// =============================================================================
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { git, place, places } from "./places.ts";

const bin = join(process.env.N_EIN_PRODUCT_ROOT || join(import.meta.dir, "../.."), "bin/n-ein");
for (const name of Object.keys(process.env)) if (/^(N_EIN|HERDR)_/.test(name)) delete process.env[name];
// Lo que se abre apunta quién es, dónde está y qué recibió; los de verdad tienen sus propias pruebas.
const said = (name: string): string => `#!/bin/sh\n{ echo "${name} $*"; echo "$PWD"; [ -t 0 ] && echo terminal; echo "$N_EIN_SESSION_APP"; } > "$PRUEBA"\n[ -z "$LEE" ] || { read -r linea; echo "leído $linea"; stty -a; }\nexit "\${SALIDA:-0}"\n`;
const sample = places().find((one) => one.name === "un encargo en marcha")!;
const site = place("para abrir", {
  root: {
    ...Object.fromEntries(["runtime.json", "bin/pi", "bin/claude", "bin/codegraph"].map((name) => [name, readFileSync(join(sample.root, name), "utf8")])),
    "bin/n-ein-dev": said("dev"), "bin/n-ein-claude-dev": said("claude"),
    "bin/n-ein-previewer": `#!/bin/sh\n[ "$1" = status ] && { echo '{"head":"b","reviewable":true}'; exit 0; }\n${said("previewer").slice(10)}`,
    "bin/n-ein-work": `#!/bin/sh\n[ "$1" = sessions ] && exit 1\n${said("work").slice(10)}`,
    "bin/n-ein-install": "#!/bin/sh\necho \"instala $*\"\n[ \"$1\" != doctor ] || exit 3\n", "bin/n-ein": said("otra vez"),
    "install.json": { version: "0.13.0-alpha.5" }, ".n-ein-channel": "preview", "../paquete.backups/backup-1/install.json": { version: "0.12.0" },
  },
  git: (project) => { git(project, "init", "-q", "-b", "main"); },
  sessions: [{ path: "preview/pi-agent/sessions/x_11111111-1111-4111-8111-111111111111.jsonl", minutes: 1, lines: [{ type: "session", cwd: "$PROYECTO" }, { type: "message", message: { role: "user", content: "lo último" } }] }],
}, { N_EIN_PI_BIN: "$PAQUETE/bin/pi", N_EIN_CLAUDE_BIN: "$PAQUETE/bin/claude", N_EIN_CODEGRAPH_BIN: "$PAQUETE/bin/codegraph", N_EIN_RELEASE_API: "http://127.0.0.1:1", PRUEBA: join(dirname(sample.root), "abierto") });
const env = { ...process.env, ...site.env, TERM: "xterm-256color" };
const opened = (): string[] => { const text = readFileSync(site.env.PRUEBA!, "utf8").trim().split("\n").map((one) => one.trimEnd()); writeFileSync(site.env.PRUEBA!, ""); return text; };
const once = (...args: string[]) => spawnSync(bin, ["--root", site.root, "--project", site.project, ...args], { env, encoding: "utf8", input: "" });

// [FLOW] Sin terminal se escribe una vez, sin color; lo que no se entiende dice cómo se usa
const plain = once();
assert.equal(plain.status, 0, plain.stderr);
assert.match(plain.stdout, /▸ Pi +p\n[\s\S]*n_ein 0\.13\.0-alpha\.5 · preview\n\n\[terminal\] vista única · sin TTY\n$/);
assert.ok(!plain.stdout.includes("\x1b"));
assert.match(once("--view", "sesiones", "--once").stdout, /Pi 14\/12 12:01 +lo último/);
for (const [args, why] of [[["--view", "otra"], /vista desconocida: otra/], [["nada"], /argumentos inesperados: nada[\s\S]*uso: nein/], [["--mal"], /opción desconocida: --mal/], [["--project"], /--project necesita un valor/], [["--project", "/no/existe"], /proyecto no disponible/],
  [["--runtime", "pi", "--once"], /no se pueden combinar/], [["--runtime", "otro"], /runtime desconocido: otro/], [["tui"], /nein tui necesita una terminal/], [["tui", "--resume"], /uso: nein tui \[--continue/], [["tui", "--session", "--continue"], /uso: nein tui/], [["tui", "--demo", "más"], /uso: nein tui/], [["tui", "--permission-mode", "raro"], /uso: nein tui/], [["tui", "--continue", "--permission-mode", "plan"], /nein tui necesita una terminal/]] as [string[], RegExp][]) {
  const wrong = once(...args);
  assert.equal(wrong.status, 1, args.join(" "));
  assert.match(wrong.stderr, why);
}
assert.match(once("--help").stdout, /^uso: nein/);

// [FLOW] Las órdenes directas reciben sus argumentos tal cual, en el proyecto, y su código es el de la orden
for (const [args, want] of [
  [["--runtime", "pi", "--", "--session", "sesión con espacios"], "dev --session sesión con espacios"], [["--runtime=claude"], "claude"], [["previewer"], "previewer open"], [["previewer", "--chain", "serie"], "previewer open --chain serie"],
  [["previewer", "review", "--no-open"], "previewer review --no-open"], [["work"], "work status"], [["work", "status", "--json"], "work status --json"],
] as [string[], string][]) {
  assert.equal(once(...args).status, 0, args.join(" "));
  assert.deepEqual(opened().slice(0, 2), [want, site.project]);
}
assert.equal(spawnSync(bin, ["--root", site.root, "--runtime", "pi"], { env: { ...env, SALIDA: "9" }, cwd: site.project }).status, 9);

// [FLOW] En una terminal: la apertura, moverse, y abrir lo elegido
type Screen = { text(): string; raw(): string; press(...keys: string[]): Promise<void>; seen(text: string): Promise<void>; exited: Promise<number> };
function open(args: string[], more: Record<string, string> = {}): Screen {
  let written = "";
  const decoder = new TextDecoder();
  const child = Bun.spawn([bin, "--root", site.root, "--project", site.project, ...args], { env: { ...env, ...more }, terminal: { cols: 100, rows: 34, data: (_terminal, data) => { written += decoder.decode(data, { stream: true }); } } });
  const text = (): string => Bun.stripANSI(written);
  const seen = async (what: string): Promise<void> => { for (let tries = 0; !text().includes(what); tries++) { assert.ok(tries < 1_000, `no llegó: ${what}\n${text()}`); await Bun.sleep(10); } };
  return { text, raw: () => written, seen, exited: child.exited, press: async (...keys) => { for (const key of keys) { child.terminal?.write(key); await Bun.sleep(30); } } };
}
const openedAt = performance.now(), first = open([]);
await first.seen("▀");
await first.seen("Encargo y evidencia");
assert.ok(performance.now() - openedAt < 1_500, "el menú no espera a que la marca se asiente (2,2 s)");
await first.press("j");
await first.seen("▸ Claude Code");
await first.press("\t", "\t", "j", "\x1b[B", "f", "canal", "\r");
await first.seen("filtro: canal");
await first.press("\x1b");
assert.equal(await first.exited, 0);
assert.match(first.raw(), /^\x1b\[\?1049h[\s\S]*\x1b\]11;#0B0B0B\x07[\s\S]*\x1b\]111\x07\x1b\[0m\x1b\[\?7h\x1b\[\?25h\x1b\[\?1049l$/, "la terminal queda como estaba");

const pick = async (keys: string[], want: string, app = ""): Promise<void> => {
  const shown = open(["--no-intro"]);
  await shown.seen("Encargo y evidencia");
  await shown.press(...keys);
  assert.equal(await shown.exited, 0, shown.text());
  assert.deepEqual(opened(), [want, site.project, "terminal", ...(app ? [app] : [])]);
};
await pick(["p"], "dev");
await pick(["\x1b[B", "\r"], "claude");
await pick(["t"], "dev", "nein");
await pick(["r"], "previewer review");
await pick(["w"], "work open");
await pick(["s", "t"], "dev --session 11111111-1111-4111-8111-111111111111", "nein");
await pick(["s", "\r"], "dev --session 11111111-1111-4111-8111-111111111111");

// [FLOW] Lo que se abre recibe la terminal como una consola normal: líneas enteras y con eco
const handed = open(["--no-intro"], { LEE: "1" });
await handed.seen("Encargo y evidencia");
await handed.press("p");
await Bun.sleep(300);
await handed.press("hola\r");
await handed.seen("leído hola");
assert.equal(await handed.exited, 0);
assert.match(handed.text(), /[ ;]icanon[\s\S]*[ ;]echo[ ;]/);

// [FLOW] Sistema: el fallo de doctor se dice, y volver atrás exige un sí explícito
const doctor = open(["--view", "sistema"]);
await doctor.seen("enter para volver");
await doctor.press("f", "doctor", "\r", "\r");
assert.equal(await doctor.exited, 1);
assert.match(doctor.text(), /instala doctor --target .*--runtime\s+\[ERR\] :: LAUNCH_FAIL :: reason: doctor: exit status 3/);
for (const answer of ["n", "s"]) {
  const back = open(["--view", "sistema"]);
  await back.seen("enter para volver");
  await back.press("G", "\r");
  await back.seen("¿Seguir? [s/N]");
  assert.match(back.text(), /Volver de 0\.13\.0-alpha\.5 a 0\.12\.0\./);
  await back.press(answer, "\r");
  assert.equal(await back.exited, 0);
  assert.equal(back.text().includes("instala restore --target"), answer === "s");
}
assert.deepEqual(opened()[0], `otra vez --root ${site.root} --project ${site.project} --view sistema`, "la portada vuelve con la versión restaurada");

console.log("launcher: portada real, órdenes directas, sesiones, doctor y vuelta atrás");
process.exit(0);
