// =============================================================================
// [CHECK] LO QUE LEE EL LAUNCHER
// Proyectos, paquetes y hogares de mentira: cada fila con su valor y su fuente,
// comparada con las guardadas; el idioma que se cambia desde la vista, y las
// versiones nuevas contra un GitHub local.
// uso: bun tests/launcher/state.ts [--update]
// =============================================================================
import { strict as assert } from "node:assert";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compareVersions, parseVersion } from "../../launcher/src/release.ts";
import { cycleLang, forgetTuiSession, langRows, loadState, type AppState } from "../../launcher/src/state.ts";
import { lookForRelease, pinsFrom } from "../../launcher/src/update.ts";
import { compareRecorded } from "../screens.ts";
import { places, type Place } from "./places.ts";

for (const name of Object.keys(process.env)) if (/^N_EIN_/.test(name)) delete process.env[name];
process.env.TZ = "UTC";
const clean = { ...process.env };
function enter(place: Place): void {
  for (const name of Object.keys(process.env)) if (!(name in clean)) delete process.env[name];
  Object.assign(process.env, place.env);
}
const written = ({ views, menu, home }: AppState, { project, root }: Place): string => [
  JSON.stringify(home), ...menu.map((item) => `${item.key} ${item.label} · ${item.note} → ${item.action}`),
  ...views.flatMap((view) => view.rows.map((row) => `${view.title} · ${row.label} · ${row.value} [${row.source}] → ${row.action}`)), "",
].join("\n").replaceAll(project, "$PROYECTO").replaceAll(root, "$PAQUETE").replaceAll(/runtime Claude de n_ein|claude del sistema|claude --version/g, "su Claude");

const sites = places(), seen = new Map<string, string>();
// Sin un Claude fijado se busca el del sistema: aquí no hay ninguno.
process.env.PATH = clean.PATH = "/usr/bin:/bin";
for (const site of sites) { enter(site); seen.set(`datos ${site.name}`, written(await loadState(site.root, site.project), site)); }
const update = process.argv.includes("--update"), wrong = compareRecorded(join(import.meta.dir, "data"), seen, update);
for (const one of wrong) console.log(`× ${one}`);
assert.equal(wrong.length, 0);

// [AUTH] El nombre de la carpeta lo pone quien haga el proyecto: no lleva órdenes a la terminal, y se abre la de verdad
{
  const site = sites[0]!, strange = join(site.project, "ro\x1b[31mjo\n\x1b]0;x\x07fin");
  enter(site);
  mkdirSync(strange);
  const { home: { name }, views } = await loadState(site.root, strange);
  assert.equal(name, "rojo fin");
  assert.doesNotMatch(JSON.stringify(views), /\\u00[01][0-9a-f]|\\n/);
}

// [FLOW] El idioma se cambia desde la vista y se guarda; un fichero que no se entiende no se pisa
const busy = sites.find((site) => site.name === "un encargo en marcha")!, broken = sites.find((site) => site.name === "ajustes rotos y HEAD suelto")!;
enter(sites[0]!);
const lang = join(process.env.N_EIN_HOME!, "dev/lang.json");
assert.deepEqual(langRows("", "dev").map((row) => [row.value, row.source]), [["español · enter cambia", "por defecto"], ["el del proyecto · enter cambia", "por defecto"]]);
cycleLang("", "dev", "chat");
for (const want of ["español", "inglés", "el del proyecto"]) { cycleLang("", "dev", "artifacts"); assert.equal(langRows("", "dev")[1]?.value, `${want} · enter cambia`); }
assert.deepEqual(JSON.parse(readFileSync(lang, "utf8")), { chat: "en", artifacts: "proyecto" });
assert.equal(statSync(lang).mode & 0o777, 0o600);
enter(broken);
assert.throws(() => cycleLang(broken.root, "stable", "chat"));
assert.equal(readFileSync(join(process.env.N_EIN_HOME!, "stable/lang.json"), "utf8"), "{roto");

// [FLOW] Abrir con Pi una sesión de nein tui la devuelve a Pi, sin tocar las demás
enter(busy);
const tui = join(process.env.N_EIN_HOME!, "dev/tui-sessions.json"), [one, two] = ["1".repeat(8), "2".repeat(8)].map((start) => `${start}-1111-4111-8111-${start[0]!.repeat(12)}`);
writeFileSync(tui, JSON.stringify({ schema: 1, sessions: [one, two] }));
forgetTuiSession("dev", one!);
assert.deepEqual(JSON.parse(readFileSync(tui, "utf8")), { schema: 1, sessions: [two] });
assert.equal(statSync(tui).mode & 0o777, 0o600);

// -----------------------------------------------------------------------------
// VERSIONES
// -----------------------------------------------------------------------------

for (const text of ["v0.2.0", "0.2", "0.02.0", "0.2.0-alpha.01", "0.2.0-", "../../x", "0.2.0\n", ""]) assert.equal(parseVersion(text), undefined, JSON.stringify(text));
const ordered = ["0.1.0-alpha.1", "0.1.0-preview.3", "0.2.0-alpha.2", "0.2.0-alpha.10", "0.2.0-rc.1", "0.2.0", "0.2.1", "0.10.0"].map((text) => parseVersion(text)!);
ordered.slice(1).forEach((next, index) => assert.ok(compareVersions(ordered[index]!, next) < 0 && compareVersions(next, ordered[index]!) > 0));
assert.equal(compareVersions(parseVersion("0.2.0-alpha.1+a")!, parseVersion("0.2.0-alpha.1+b")!), 0);
assert.deepEqual(pinsFrom('{"pi":{"version":"1.0.0"},"claude":{},"otro":3}'), { pi: "1.0.0" });

const platform = `${process.platform}-${process.arch === "x64" ? "amd64" : process.arch}`;
const published = (version: string, more: object = {}): object => ({ tag_name: `v${version}`, draft: false, prerelease: version.includes("-"), assets: [`n-ein-${version}-${platform}.tar.gz`, `n-ein-${version}-${platform}.tar.gz.sha256`].map((name) => ({ name })), ...more });
let down = false, asked: string[] = [], code = "";
const github = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(request) {
  const { pathname, search } = new URL(request.url);
  asked.push(pathname);
  if (down) return new Response("", { status: 503 });
  if (pathname === "/releases") return Response.json([published("0.2.0-alpha.2"), published("0.2.0-alpha.10"), published("0.2.0-alpha.11", { assets: [] }), published("0.2.0-alpha.12", { draft: true }), published("0.2.0"), published("0.2.0-alpha.9+x"), { tag_name: "otra", draft: false }]);
  if (pathname === "/issues") {
    assert.match(search, /labels=runtimes/);
    const mark = (kind: string, versions: object): string => `texto\n<!-- n_ein-runtimes ${JSON.stringify({ kind, versions })} -->`;
    return Response.json([{ body: mark("blocked", { pi: "1.2.0", claude: "x" }) }, { body: mark("review", { pi: "1.3.0" }) }, { body: mark("blocked", { pi: "9.0.0" }), pull_request: {} }, { body: null }, { body: mark("raro", { pi: "8.0.0" }) }]);
  }
  if (pathname === "/v0.2.0-alpha.10/runtime.json") return Response.json({ pi: { version: "1.1.0" } });
  if (pathname === "/v0.2.0-alpha.10/docs/releases/0.2.0-alpha.10.md") return new Response(`# x\n${code}`);
  return new Response("", { status: 404 });
} });
enter(sites[0]!);
process.env.N_EIN_RELEASE_API = process.env.N_EIN_RELEASE_RAW = `http://127.0.0.1:${github.port}/`;
const cache = join(process.env.N_EIN_HOME!, "cache/update-preview.json"), at = Date.parse("2026-12-23T10:00:00Z"), minute = 60_000;
const look = (installed: string, minutes = 0, force = false) => lookForRelease("preview", installed, force, at + minutes * minute);
down = true;
assert.equal(await look("0.2.0-alpha.1"), undefined, "sin red no hay aviso");
assert.ok(!existsSync(cache), "y tampoco se guarda");
down = false;
const found = await look("0.2.0-alpha.1");
assert.deepEqual(found, { version: "0.2.0-alpha.10", runtimes: { pi: "1.1.0" }, pending: { pi: { version: "1.3.0", kind: "review" } }, maintenance: false, versions: ["0.2.0-alpha.10", "0.2.0-alpha.2"] });
asked = [];
assert.deepEqual(await look("0.2.0-alpha.1", 9), found, "durante diez minutos vale lo guardado");
assert.deepEqual(asked, []);
assert.equal((await look("0.2.0-alpha.10", 9))?.version, "", "la instalada ya es la última");
code = '<!-- n_ein-release {"code":"0.2.0-alpha.2"} -->';
assert.equal((await look("0.2.0-alpha.2", 11))?.maintenance, true, "el código es el instalado: solo cambian programas base");
assert.equal((await look("0.2.0-alpha.1", 12, true))?.maintenance, false);
down = true;
const kept = readFileSync(cache, "utf8");
assert.equal(await look("0.2.0-alpha.1", 13, true), undefined);
assert.equal(readFileSync(cache, "utf8"), kept, "sin respuesta, lo guardado se conserva");
// La caché es la misma que dejó una versión anterior del launcher, sin lista de versiones.
writeFileSync(cache, JSON.stringify({ checked: new Date(at).toISOString(), latest: "0.2.0-alpha.10" }));
assert.deepEqual((await look("0.2.0-alpha.1", 1))?.versions, ["0.2.0-alpha.10"]);
for (const [channel, installed] of [["dev", "0.1.0"], ["preview", "checkout de desarrollo"]] as const) assert.equal(await lookForRelease(channel, installed), undefined);
github.stop(true);

console.log(`launcher: ${sites.length} proyectos leídos, idioma, sesiones y versiones nuevas`);
process.exit(0);
