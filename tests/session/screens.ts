// =============================================================================
// [CHECK] LO QUE PINTA LA SESIÓN
// Ejecuta los guiones y compara cada pantalla con la guardada en screens/. Las
// primeras salieron idénticas a las de la interfaz en Go que esta sustituyó.
// Un cambio visual querido se guarda con --update y se revisa en el diff. Al
// final se mide el movimiento: lo que cambia sin que llegue nada nuevo.
// uso: bun tests/session/screens.ts [--update]
// =============================================================================
import { strict as assert } from "node:assert";
import { join } from "node:path";
import { advance, frameDelay, pace } from "../../session/src/motion.ts";
import type { Session } from "../../session/src/session.ts";
import { cellsOf, compareRecorded, recorded } from "../screens.ts";
import { play } from "./player.ts";
import { scripts, STILL, SURVEY, type Script, type Step } from "./scripts.ts";

process.env.TZ = "UTC";
const update = process.argv.includes("--update");
const seen = new Map<string, string>();
let frames = 0;
for (const script of scripts(12)) {
  const shown = await play(script);
  frames += shown.length;
  seen.set(script.name, recorded(script.steps, shown));
}
const wrong = compareRecorded(join(import.meta.dir, "screens"), seen, update);

// -----------------------------------------------------------------------------
// PRESUPUESTO DE MOVIMIENTO
// -----------------------------------------------------------------------------

/** Las celdas que difieren entre dos pantallas: lo que viaja por SSH. */
function changed(before: string, after: string): number {
  const a = before.split("\n").map(cellsOf), b = after.split("\n").map(cellsOf);
  let count = 0;
  a.forEach((row, y) => {
    const other = b[y] ?? [];
    for (let x = 0; x < Math.max(row.length, other.length); x++) {
      const left = row[x] ?? { glyph: " ", style: "" }, right = other[x] ?? { glyph: " ", style: "" };
      if (left.glyph !== right.glyph || left.style !== right.style) count++;
    }
  });
  return count;
}

/** Lo que cambia el fotograma que más cambia de los `beats` que siguen a `steps`. */
async function worst(script: Partial<Script>, steps: Step[], beats: number, every = 80): Promise<number> {
  const shown = await play({ ...STILL, motion: "full", resumed: true, ...script, steps: [{ resize: [120, 34] }, ...steps, ...Array.from({ length: beats }, () => ({ wait: every }))] });
  const from = shown.length - beats;
  return Math.max(...shown.slice(from).map((frame, index) => changed(shown[from + index - 1]!.screen, frame.screen)));
}

const settled: Step = { wait: 3_000 };
const start: Step[] = [settled, { text: "hazlo" }, { key: "enter" }];
const mode = (text: string): Step => ({ event: { type: "status", key: "nein-permissions", text } });
const tool: Step = { event: { type: "toolStart", id: "a", name: "bash", args: { command: "go test ./..." } } };
const ahead = { ...SURVEY, tasks: SURVEY.tasks.map((task, index) => (index === 2 ? { ...task, state: "done" as const } : task)), stats: { ...SURVEY.stats, contextPercent: 91 } };
// Cero sería que no se movió nada. La marca al abrir es la excepción medida: cinco palas a la vez, una vez por sesión.
const budgets: [string, number, number][] = [
  ["pensando", 40, await worst({}, start, 40)],
  ["herramienta en marcha", 40, await worst({}, [...start, tool], 40)],
  ["recibo que se asienta", 40, await worst({}, [...start, tool, { event: { type: "toolEnd", id: "a", name: "bash", output: "x", ran: true } }], 6)],
  ["carril que avanza", 40, await worst({}, [settled, { survey: ahead }], 8)],
  ["pregunta que se abre", 40, await worst({}, [settled, { event: { type: "question", question: { id: "q", method: "select", title: "¿Cuál?", options: ["uno", "dos"] } } }], 6)],
  ["modo que cambia", 40, await worst({}, [settled, mode("// AUTOMÁTICO"), mode("// ACEPTAR EDICIONES")], 6)],
  ["marca al abrir", 100, await worst({ resumed: false }, [], 29)],
  ["apagado: solo los segundos", 2, await worst({ motion: "off" }, [...start, tool], 8, 960)],
];
for (const [what, budget, cells] of budgets) if (cells > budget || cells === 0) wrong.push(`movimiento, ${what}: ${cells} celdas en un fotograma (presupuesto ${budget})`);
for (const one of wrong) console.log(`× ${one}`);
// [UI] El texto que llega a ráfagas avanza seguido y tarda lo mismo en alcanzar al proveedor, lata como lata el reloj; una tecla suelta se pinta al momento.
{
  const reveal = (beat: number): number[] => {
    const s = { motion: "full", working: true, turnAt: 0, message: 0, now: 1_000, revealed: 1_000, entries: [{ kind: "text", message: 0, text: "a".repeat(900), seen: 0, rev: 0 }] } as unknown as Session;
    assert.equal(pace(s), 33);
    return Array.from({ length: 240 / beat }, () => { (s as { now: number }).now += beat; advance(s); return s.entries[0]!.seen; });
  };
  assert.deepEqual(reveal(80), [300, 500, 633]);
  assert.ok(Math.abs(reveal(30).at(-1)! - 633) < 12, `${reveal(30)}`);
  // El reloj del sistema puede atrasarse a media respuesta: lo leído no se va.
  const back = { motion: "full", working: true, turnAt: 0, message: 0, now: 1_000, revealed: 1_600, entries: [{ kind: "text", message: 0, text: "a".repeat(900), seen: 300, rev: 0 }] } as unknown as Session;
  assert.ok(pace(back) >= 0 && pace(back) <= 33, `${pace(back)}`);
  advance(back);
  assert.equal(back.entries[0]!.seen, 300);
  assert.deepEqual([frameDelay(1_000), frameDelay(16), frameDelay(4)], [0, 0, 12]);
}
console.log(`sesión: ${seen.size} guiones y ${frames} pantallas ${update ? "guardadas" : "comparadas"}, movimiento medido, ${wrong.length} fallos`);
process.exit(wrong.length > 0 ? 1 : 0);
