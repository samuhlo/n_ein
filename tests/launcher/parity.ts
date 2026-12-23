// =============================================================================
// [CHECK] LOS DOS LAUNCHERS ENSEÑAN LO MISMO
// Los mismos proyectos leídos por el de Go y el de TypeScript, los mismos
// guiones pantalla a pantalla y las mismas novedades.
// uso: bun tests/launcher/parity.ts [semillas] [guion]
// =============================================================================
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadState, type AppState } from "../../launcher/src/state.ts";
import { notesText } from "../../launcher/src/update.ts";
import { painter } from "../../session/src/paint.ts";
import { written } from "../screens.ts";
import { places } from "./places.ts";
import { play } from "./player.ts";
import { NOTES, scripts } from "./scripts.ts";

const [seeds = "40", only = ""] = process.argv.slice(2);
for (const name of Object.keys(process.env)) if (/^N_EIN_/.test(name)) delete process.env[name];
const sites = places(), all = scripts(Number(seeds)).filter((script) => script.name.includes(only));
const area = mkdtempSync(join(tmpdir(), "nein-parity-")), input = join(area, "guiones.json"), output = join(area, "pantallas.json");
writeFileSync(input, JSON.stringify({ places: sites, scripts: all, notes: NOTES }));
const run = spawnSync("go", ["test", "./cmd/n-ein", "-count=1", "-run", "TestParityScreens"], { cwd: resolve(import.meta.dir, "../../go"), encoding: "utf8", env: { ...process.env, N_EIN_PARITY: `${input}:${output}` } });
if (run.status !== 0) throw new Error(`go test: ${run.stdout.slice(-3000)}${run.stderr.slice(-2000)}`);

type Raw = { Screen: string; Launch: string; Notes: string[] | null; Quit: boolean; Checking: boolean };
/** Las claves de Go empiezan por mayúscula. */
const lower = (value: unknown): unknown => (Array.isArray(value) ? value.map(lower) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, child]) => [key[0]!.toLowerCase() + key.slice(1), lower(child)])) : value);
const raw: { States: unknown[]; Scripts: Raw[][]; Notes: string } = JSON.parse(readFileSync(output, "utf8"));
let failures = 0;
const fail = (text: string): void => { if (++failures <= 14) console.log(`× ${text}`); };

for (const [index, site] of sites.entries()) {
  const before = { ...process.env };
  Object.assign(process.env, site.env);
  const got = await loadState(site.root, site.project), want = lower(raw.States[index]) as AppState;
  for (const name of Object.keys(process.env)) if (!(name in before)) delete process.env[name];
  const flat = (state: AppState): string[] => [
    ...state.views.flatMap((view) => view.rows.map((row) => JSON.stringify([view.title, row.label, row.value, row.source, row.action]))),
    ...state.menu.map((item) => JSON.stringify([item.label, item.note, item.key, item.action])),
    JSON.stringify([state.home.name, state.home.branch, state.home.changes, state.home.channel, state.home.version, Object.entries(state.home.runtimes).sort()]),
  ];
  // Sin versión fijada, Go decía que el ejecutable venía de una variable que nadie había puesto.
  const a = flat(want).map((line) => (site.name === "sin nada" ? line.replace(/"N_EIN_PI_BIN"/, '"runtime Pi de n_ein"').replace(/"N_EIN_CODEGRAPH_BIN"/, '"runtime CodeGraph de n_ein"') : line)), b = flat(got);
  for (let at = 0; at < Math.max(a.length, b.length); at++) if (a[at] !== b[at]) fail(`${site.name}\n  go ${a[at]}\n  ts ${b[at]}`);
}

let frames = 0;
for (const [index, script] of all.entries()) {
  const want = raw.Scripts[index] ?? [], got = await play(script);
  frames += want.length;
  const difference = (step: number): string | undefined => {
    const go = want[step]!, ts = got[step];
    if (!ts) return `acaba en ${got.length} de ${want.length}`;
    const a = go.Screen.replace(/\n$/, "").split("\n").map(written), b = ts.screen.split("\n").map(written);
    const at = a.findIndex((line, row) => line !== b[row]);
    if (at >= 0 || a.length !== b.length) return `fila ${at}\n  go ${a[at]}\n  ts ${b[at]}`;
    const log = [...(go.Checking ? ["comprueba"] : []), ...(go.Launch ? [`abre ${go.Launch}`] : [])];
    return go.Quit === ts.quit && JSON.stringify(log) === JSON.stringify(ts.log) ? undefined : `órdenes: ${go.Quit} ${log} en Go y ${ts.quit} ${ts.log} en TS`;
  };
  const bad = want.findIndex((_, step) => difference(step) !== undefined);
  if (bad >= 0) fail(`${script.name} · paso ${bad}\n    ${script.steps.slice(Math.max(0, bad - 2), bad + 1).map((step) => JSON.stringify(step).slice(0, 140)).join("\n    ")}\n  ${difference(bad)}`);
}
const notes = notesText(painter(true), NOTES);
if (notes !== raw.Notes) fail(`novedades\n  go ${JSON.stringify(raw.Notes)}\n  ts ${JSON.stringify(notes)}`);
console.log(`paridad Go/TS del launcher: ${sites.length} proyectos, ${all.length} guiones y ${frames} pantallas, ${failures} diferencias`);
process.exit(failures > 0 ? 1 : 0);
