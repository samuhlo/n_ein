// =============================================================================
// [CHECK] LO QUE PINTA EL REVISOR
// Ejecuta los guiones y compara cada pantalla, y la salida de una vez, con las
// guardadas en screens/. Las primeras salieron idénticas a las de la TUI en Go
// que esta sustituyó. Un cambio visual querido se guarda con --update.
// uso: bun tests/reviewer/screens.ts [--update]
// =============================================================================
import { join } from "node:path";
import { printed } from "../../previewer/src/tui/screen.ts";
import { compareRecorded, recorded } from "../screens.ts";
import { play } from "./player.ts";
import { PRINTED, scripts } from "./scripts.ts";

const update = process.argv.includes("--update");
const seen = new Map<string, string>();
let frames = 0;
for (const script of scripts(12)) {
  const shown = await play(script);
  frames += shown.length;
  seen.set(script.name, recorded(script.steps, shown));
}
for (const [name, view] of Object.entries(PRINTED)) for (const width of [60, 96, 140]) seen.set(`salida ${name} ${width}`, printed(view, width));
const wrong = compareRecorded(join(import.meta.dir, "screens"), seen, update);
for (const one of wrong) console.log(`× ${one}`);
console.log(`revisor: ${seen.size} guiones y salidas, ${frames} pantallas ${update ? "guardadas" : "comparadas"}, ${wrong.length} fallos`);
process.exit(wrong.length > 0 ? 1 : 0);
