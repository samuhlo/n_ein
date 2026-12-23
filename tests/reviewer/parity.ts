// =============================================================================
// [CHECK] LAS DOS TUI DEL REVISOR PINTAN LO MISMO
// Cada guion corre en la de Go y en la de TypeScript y se compara la pantalla
// tras cada paso, lo que se pidió fuera y la salida de una vez.
// uso: bun tests/reviewer/parity.ts [semillas] [guion]
// =============================================================================
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { printed } from "../../previewer/src/tui/screen.ts";
import { written, type Frame } from "../screens.ts";
import { play } from "./player.ts";
import { PRINTED, scripts } from "./scripts.ts";

const [seeds = "40", only = ""] = process.argv.slice(2);
const all = scripts(Number(seeds)).filter((script) => script.name.includes(only));
const widths = [60, 96, 140, 200];
const area = mkdtempSync(join(tmpdir(), "nein-parity-")), input = join(area, "guiones.json"), output = join(area, "pantallas.json");
writeFileSync(input, JSON.stringify({ scripts: all, printed: PRINTED, widths }));
const run = spawnSync("go", ["test", "./internal/reviewer", "-count=1", "-run", "TestParityScreens"], { cwd: resolve(import.meta.dir, "../../go"), encoding: "utf8", env: { ...process.env, N_EIN_PARITY: `${input}:${output}` } });
if (run.status !== 0) throw new Error(`go test: ${run.stdout.slice(-3000)}${run.stderr.slice(-2000)}`);
type Raw = { Screen: string; Log: string[] | null; Quit: boolean };
const go: { Scripts: Raw[][]; Printed: Record<string, string[]> } = JSON.parse(readFileSync(output, "utf8"));

function difference(a: Raw, b: Frame): string | undefined {
  const left = a.Screen.split("\n").map(written), right = b.screen.split("\n").map(written);
  if (left.length !== right.length) return `${left.length} líneas en Go y ${right.length} en TS`;
  const row = left.findIndex((line, index) => line !== right[index]);
  if (row >= 0) return `fila ${row}\n  go ${left[row]}\n  ts ${right[row]}`;
  if (a.Quit !== b.quit) return `sale: ${a.Quit} en Go y ${b.quit} en TS`;
  return JSON.stringify(a.Log ?? []) === JSON.stringify(b.log) ? undefined : `órdenes: ${JSON.stringify(a.Log)} en Go y ${JSON.stringify(b.log)} en TS`;
}

let frames = 0, failures = 0;
for (const [index, script] of all.entries()) {
  const want = go.Scripts[index] ?? [], got = await play(script);
  frames += want.length;
  const bad = want.findIndex((frame, step) => !got[step] || difference(frame, got[step]) !== undefined);
  if (bad < 0 && want.length === got.length) continue;
  if (++failures > 10) continue;
  console.log(`× ${script.name} · paso ${bad}\n    ${script.steps.slice(Math.max(0, bad - 3), bad + 1).map((step) => JSON.stringify(step).slice(0, 160)).join("\n    ")}\n  ${got[bad] ? difference(want[bad]!, got[bad]) : `acaba en ${got.length} de ${want.length}`}`);
}
for (const [name, view] of Object.entries(PRINTED)) widths.forEach((width, index) => {
  const text = printed(view, width), want = go.Printed[name]?.[index] ?? "";
  if (text === want) return;
  failures++;
  const a = want.split("\n"), b = text.split("\n"), row = a.findIndex((line, at) => line !== b[at]);
  console.log(`× salida ${name} a ${width}, línea ${row}\n  go ${JSON.stringify(a[row])}\n  ts ${JSON.stringify(b[row])}`);
});
console.log(`paridad Go/TS del revisor: ${all.length} guiones, ${frames} pantallas y ${Object.keys(PRINTED).length * widths.length} salidas, ${failures} distintas`);
process.exit(failures > 0 ? 1 : 0);
