// =============================================================================
// [CHECK] LO QUE PINTA EL LAUNCHER
// Los guiones de la portada y las vistas, comparados con las pantallas de
// screens/. Las primeras salieron idénticas a las del launcher en Go que este
// sustituyó. Un cambio visual querido se guarda con --update.
// uso: bun tests/launcher/screens.ts [--update]
// =============================================================================
import { strict as assert } from "node:assert";
import { join } from "node:path";
import { wrapParts } from "../../launcher/src/screen.ts";
import { keysOf } from "../../launcher/src/terminal.ts";
import { notesText } from "../../launcher/src/update.ts";
import { painter } from "../../session/src/paint.ts";
import { compareRecorded, recorded, written } from "../screens.ts";
import { play } from "./player.ts";
import { NOTES, scripts } from "./scripts.ts";

const update = process.argv.includes("--update");
const seen = new Map<string, string>();
let frames = 0;
for (const script of scripts(10)) {
  const shown = await play(script);
  frames += shown.length;
  seen.set(script.name, recorded(script.steps, shown));
}
seen.set("novedades", notesText(painter(true), NOTES).split("\n").map(written).join("\n"));
const wrong = compareRecorded(join(import.meta.dir, "screens"), seen, update);
for (const one of wrong) console.log(`× ${one}`);

// [UI] La portada no hace esperar: con la marca aún girando, el menú ya está.
const [opened = ""] = (seen.get("apertura") ?? "").split("\n── 2 ");
for (const text of ["no hace falta tanto", "Claude", "salir"]) assert.ok(opened.includes(text), `primer fotograma sin «${text}»`);

assert.deepEqual(wrapParts(["uno dos", "tres", "una parte que no cabe"], 14), ["uno dos · tres", "una parte que…"]);
for (const [data, keys] of [
  ["j", ["j"]], ["\x1b[A\x1b[B", ["up", "down"]], ["\x1bOA", ["up"]], ["\x1b[Z", ["shift+tab"]], ["\x1b", ["esc"]], ["\r", ["enter"]], ["\x7f", ["backspace"]], ["\x03", ["ctrl+c"]],
  // Un pegado son sus letras; lo que contesta la terminal y las teclas que no se usan, nada.
  ["ñ 日", ["ñ", "space", "日"]], ["\x1b]11;rgb:0b0b/0b0b/0b0b\x07", []], ["\x1b[1;5C\x1b[3~\x01", []],
] as const) assert.deepEqual(keysOf(data), keys, JSON.stringify(data));

console.log(`launcher: ${seen.size} guiones y ${frames} pantallas ${update ? "guardadas" : "comparadas"}, ${wrong.length} fallos`);
process.exit(wrong.length > 0 ? 1 : 0);
