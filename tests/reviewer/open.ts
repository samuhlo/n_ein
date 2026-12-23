// =============================================================================
// [CHECK] EL REVISOR DESDE SU ORDEN
// bin/n-ein-previewer open contra un almacén real: la TUI en una
// pseudo-terminal, la salida de una vez, y sin terminal delante.
// =============================================================================
import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ReviewStore } from "../../previewer/src/store.ts";
import { piBinary } from "../pi-runtime.ts";
import { bench, KEY, root, until } from "../session/screen.ts";

// El smoke del paquete repite esto sobre la copia instalada, sin checkout alrededor.
const bin = join(process.env.N_EIN_PRODUCT_ROOT || root, "bin/n-ein-previewer");
const { area, project } = bench("revisor");
const env = { ...process.env, TERM: "xterm-256color", N_EIN_PI_MODULES: "", N_EIN_PI_BIN: piBinary, N_EIN_PREVIEWER_DB: join(area, "previewer.db"), N_EIN_LANG_FILE: join(area, "lang.json"), VISUAL: "", EDITOR: join(area, "editor") };
writeFileSync(env.EDITOR, `#!/bin/sh\nprintf '%s ' "$@" > "${join(area, "abierto")}"\n`, { mode: 0o755 });

const git = (...args: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-C", project, ...args], { encoding: "utf8" }).trim();
const commit = (text: string): string => { writeFileSync(join(project, "a.txt"), text); git("add", "."); git("commit", "-qm", "x"); return git("rev-parse", "HEAD"); };
const baseSha = commit("uno\ndos\n"), headSha = commit("uno\ntres\n");
const plain = (...args: string[]) => spawnSync(bin, ["open", "--project", project, ...args], { env, encoding: "utf8", input: "" });

// [FLOW] Sin revisiones no hay nada que abrir, y se dice cómo pedir una
const none = plain();
assert.deepEqual([none.status, none.stdout], [1, "no hay revisiones de trabajo: pide una con «review»\n"], none.stderr);
assert.equal(spawnSync(bin, ["open", "--project", area], { env, encoding: "utf8", input: "" }).status, 1, "fuera de un repositorio falla y lo dice");

const store = new ReviewStore(env.N_EIN_PREVIEWER_DB);
const session = store.openSession({ repo: project, branch: "trabajo" });
const [found] = store.finishRun(store.startRun({ sessionId: session.id, baseSha, headSha, model: "m/x", thinking: "high" }).id, {
  status: "done", summary: "Cambia una línea.", tour: [{ title: "El cambio", plain: "Dos pasa a tres.", why: "", files: ["a.txt"] }],
  findings: [{ kind: "bug", severity: "high", title: "Pierde el dos \x1b[31mrojo", plain: "Ya no se lee.", condition: "siempre", consequence: "falta", verification: "",
    citations: [{ ref: `a.txt@${headSha.slice(0, 7)}:L2`, path: "a.txt", sha: headSha, start: 2, end: 2, text: "tres" }], probe: null }],
});
assert.ok(found);

// [FLOW] Una vez y sin color, y sin terminal delante lo que hay que escribir
const once = plain("--once");
assert.equal(once.status, 0, once.stderr);
assert.match(once.stdout, /^ {2}n_ein {3}revisor +project · trabajo\n[\s\S]*01 · alto · fallo · nuevo\n {5}Pierde el dos rojo\n/);
assert.ok(!once.stdout.includes("\x1b"), "sin color ni secuencias ajenas");
assert.equal(plain().stdout, `// 003 REVISOR · ábrelo en una terminal: nein --project '${project}' previewer\n`);

// [FLOW] La TUI: valorar, seguir lo que cambia fuera, saltar a la cita, abrir el editor y salir
let written = "";
const decoder = new TextDecoder();
const child = Bun.spawn([bin, "open", "--project", project], { env, terminal: { cols: 110, rows: 40, data: (_terminal, data) => { written += decoder.decode(data, { stream: true }); } } });
const shown = (): string => Bun.stripANSI(written);
const press = (...keys: string[]): void => { for (const key of keys) child.terminal?.write(key); };
const seen = (text: string): Promise<void> => until(text, () => shown().includes(text), shown);
await seen("Pierde el dos rojo");
assert.match(written, /\x1b\[\?1049h[\s\S]*\x1b\[\?1002h/);
press("1");
await until("la valoración guardada", () => store.finding(found.id)?.rating?.verdict === "vale", shown);
press(" ");
await seen("1 para corregir");
assert.equal(store.finding(found.id)?.selected, true);
store.rate(found.id, "vale", "desde otra ventana");
await seen("motivo: desde otra ventana");
press("c");
await seen("ctrl+o volver");
press("o");
await until("el editor", () => Bun.file(join(area, "abierto")).size > 0, shown);
assert.equal(await Bun.file(join(area, "abierto")).text(), `+2 ${join(project, "a.txt")} `);
press("a");
await seen("la he copiado si tu terminal lo permite");
assert.ok(written.includes(`\x1b]52;c;${Buffer.from("aplica la revisión").toString("base64")}\x07`));
press(KEY.ctrlO, "q");
assert.equal(await child.exited, 0, shown().slice(-600));
assert.match(written, /\x1b\[\?1049l(\x1b\[\?2004l)?$/, "la terminal queda como estaba");
store.close();

assert.match(spawnSync(bin, ["check"], { env, encoding: "utf8" }).stdout, /^\/\/ 003 REVISOR · .* · TUI lista\n$/);
console.log("revisor: TUI real, salida de una vez, sin terminal y check");
process.exit(0);
