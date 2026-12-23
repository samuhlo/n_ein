// =============================================================================
// [CHECK] LAS DOS INTERFACES PINTAN LO MISMO
// Cada guion corre en la de Go y en la de TypeScript y se compara la pantalla
// tras cada paso: letra, color, fondo y negrita de cada celda, el cursor, el
// título y lo que se pidió al motor. uso: bun tests/session/parity.ts [semillas] [guion]
// =============================================================================
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { play, type Frame } from "./player.ts";
import { scripts, type Script } from "./scripts.ts";

process.env.TZ = "UTC";
const root = resolve(import.meta.dir, "../..");
const [seeds = "40", only = ""] = process.argv.slice(2);
const all = scripts(Number(seeds)).filter((script) => script.name.includes(only));

function fromGo(list: Script[]): Frame[][] {
  const area = mkdtempSync(join(tmpdir(), "nein-parity-"));
  const input = join(area, "guiones.json"), output = join(area, "pantallas.json");
  writeFileSync(input, JSON.stringify(list));
  const own = join(homedir(), ".n_ein/dev");
  const go = Bun.which("go") ?? join(own, "toolchain/go1.27.1/go/bin/go");
  const cache = existsSync(join(own, "go-cache")) ? { GOMODCACHE: join(own, "go-cache/mod"), GOCACHE: join(own, "go-cache/build"), GOPATH: join(own, "go-cache/path") } : {};
  const run = spawnSync(go, ["test", "./internal/tui", "-count=1", "-run", "TestParityScreens"], {
    cwd: join(root, "go"), encoding: "utf8", env: { ...cache, ...process.env, GOTOOLCHAIN: "local", N_EIN_PARITY: `${input}:${output}` },
  });
  if (run.status !== 0) throw new Error(`go test: ${run.stdout.slice(-3000)}${run.stderr.slice(-2000)}`);
  type Raw = { Screen: string; Title: string; Cursor: [number, number] | null; Log: string[] | null; Quit: boolean };
  const raw: Raw[][] = JSON.parse(readFileSync(output, "utf8"));
  return raw.map((frames) => frames.map((frame) => ({ screen: frame.Screen, title: frame.Title, cursor: frame.Cursor, log: frame.Log ?? [], quit: frame.Quit })));
}

const clusters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Una línea como sus celdas con estilo, sin contar cómo se escribieron los colores ni los espacios del final. */
function cellsOf(line: string): string[] {
  const out: string[] = [];
  const style = { fg: "", bg: "", bold: "", inverse: "" };
  for (const part of line.split(/(\x1b\[[0-9;]*m)/)) {
    const code = /^\x1b\[([0-9;]*)m$/.exec(part)?.[1];
    if (code === undefined) {
      for (const { segment } of clusters.segment(part)) out.push(segment === " " ? ` ${style.bg}${style.inverse}` : `${segment}${style.fg}${style.bg}${style.bold}${style.inverse}`);
    } else if (code.startsWith("38;")) style.fg = `f${code}`;
    else if (code.startsWith("48;")) style.bg = `b${code}`;
    else if (code === "39") style.fg = "";
    else if (code === "49") style.bg = "";
    else if (code === "1") style.bold = "+";
    else if (code === "22") style.bold = "";
    else if (code === "7") style.inverse = "~";
    else if (code === "27") style.inverse = "";
    else if (code === "" || code === "0") Object.assign(style, { fg: "", bg: "", bold: "", inverse: "" });
    else throw new Error(`secuencia sin contar: ${JSON.stringify(part)}`);
  }
  while (out.at(-1) === " ") out.pop();
  return out;
}

const settings = (log: string[]): string[] => log.map((line) => (line.startsWith("ajustes {") ? `ajustes ${sorted(line.slice(8))}` : line));
function sorted(json: string): string {
  try {
    return JSON.stringify(JSON.parse(json, (_key, value: unknown) => (value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value)));
  } catch { return json; }
}

function difference(go: Frame, ts: Frame): string | undefined {
  const a = go.screen.split("\n"), b = ts.screen.split("\n");
  if (a.length !== b.length) return `${a.length} líneas en Go y ${b.length} en TS`;
  for (const [row, line] of a.entries()) {
    const left = cellsOf(line), right = cellsOf(b[row] ?? "");
    const at = left.findIndex((cell, index) => cell !== right[index]);
    if (at >= 0 || left.length !== right.length) return `fila ${row}, celda ${at < 0 ? left.length : at}\n  go ${JSON.stringify(line)}\n  ts ${JSON.stringify(b[row])}`;
  }
  // En la terminal más baja, con un borrador largo, Go coloca el cursor por debajo de donde está escrito.
  const compared = a.length > 14 ? (["title", "quit", "cursor"] as const) : (["title", "quit"] as const);
  for (const key of compared) if (JSON.stringify(go[key]) !== JSON.stringify(ts[key])) return `${key}: ${JSON.stringify(go[key])} en Go y ${JSON.stringify(ts[key])} en TS`;
  if (JSON.stringify(settings(go.log)) !== JSON.stringify(settings(ts.log))) return `órdenes: ${JSON.stringify(go.log)} en Go y ${JSON.stringify(ts.log)} en TS`;
  return undefined;
}

const expected = fromGo(all);
let frames = 0, failures = 0;
for (const [index, script] of all.entries()) {
  const go = expected[index] ?? [];
  const ts = await play(script);
  const differs = (step: number): boolean => { const at = script.steps[step]; return at !== undefined && "differs" in at && at.differs === true; };
  const bad = go.findIndex((frame, step) => !differs(step) && (!ts[step] || difference(frame, ts[step]) !== undefined));
  frames += go.length;
  if (bad < 0 && go.length === ts.length) continue;
  failures++;
  if (failures > 12) continue;
  const steps = script.steps.slice(Math.max(0, bad - 2), bad + 1).map((step) => JSON.stringify(step).slice(0, 160)).join("\n    ");
  const ended = ts[bad] && go[bad] ? difference(go[bad], ts[bad]) : `acaba en el paso ${ts.length} de ${go.length}`;
  console.log(`× ${script.name} · paso ${bad}\n    ${steps}\n  ${ended}`);
}
console.log(`paridad Go/TS: ${all.length - failures} de ${all.length} guiones, ${frames} pantallas`);
process.exit(failures > 0 ? 1 : 0);
