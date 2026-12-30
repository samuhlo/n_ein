// =============================================================================
// [CHECK] LO QUE LLEGA DE LA TERMINAL
// Las secuencias de una terminal clásica, con xterm modificado y con el
// protocolo de Kitty acaban en la misma tecla; el ratón, el foco y el pegado
// llegan a su sitio, y las respuestas de la terminal no se escriben. El texto
// ajeno que se pinta tampoco puede mandar en ella.
// =============================================================================
import { strict as assert } from "node:assert";
import { FakeTerminal } from "./screen.ts";

const { Display, keyOf } = await import("../../session/src/display.ts");
const { kit } = await import("../../session/src/kit.ts");
const { clean } = await import("../../session/src/text.ts");

const cases: [string, string, string?][] = [
  ["a", "a", "a"], ["G", "G", "G"], [" ", "space", " "], ["ñ", "ñ", "ñ"], ["日", "日", "日"], ["?", "?", "?"],
  ["\r", "enter"], ["\n", "ctrl+j"], ["\t", "tab"], ["\x1b", "esc"], ["\x7f", "backspace"], ["\x03", "ctrl+c"], ["\x0f", "ctrl+o"], ["\x15", "ctrl+u"],
  ["\x1b[A", "up"], ["\x1b[B", "down"], ["\x1b[C", "right"], ["\x1b[D", "left"], ["\x1b[5~", "pgup"], ["\x1b[6~", "pgdown"], ["\x1b[H", "home"], ["\x1b[F", "end"], ["\x1b[3~", "delete"],
  ["\x1b[1;2A", "shift+up"], ["\x1b[1;2B", "shift+down"], ["\x1b[1;3A", "alt+up"], ["\x1b[1;5A", "ctrl+up"], ["\x1b[1;5D", "ctrl+left"], ["\x1b[1;3C", "alt+right"],
  ["\x1b\r", "alt+enter"], ["\x1bk", "alt+k"], ["\x1bt", "alt+t"], ["\x1bc", "alt+c"], ["\x1bp", "alt+p"], ["\x1bb", "alt+b"], ["\x1b\x7f", "alt+backspace"], ["\x1bOP", "f1"], ["\x1b[13;2u", "shift+enter"],
];
for (const [data, name, text = ""] of cases) assert.deepEqual(keyOf(data), { name, text }, JSON.stringify(data));

kit.setKittyProtocolActive(true);
for (const [data, name, text = ""] of [
  ["\x1b[27u", "esc"], ["\x1b[13;2u", "shift+enter"], ["\x1b[106;5u", "ctrl+j"], ["\x1b[107;3u", "alt+k"], ["\x1b[103:71;2u", "G", "G"], ["\x1b[99;5u", "ctrl+c"], ["\x1b[9u", "tab"], ["\x1b[127u", "backspace"], ["\x1b[241u", "ñ", "ñ"],
] as [string, string, string?][]) assert.deepEqual(keyOf(data), { name, text }, `kitty ${JSON.stringify(data)}`);
assert.equal(keyOf("\x1b[97;1:3u"), undefined, "soltar una tecla no es pulsarla");
kit.setKittyProtocolActive(false);

const heard: unknown[] = [];
const terminal = new FakeTerminal();
const display = new Display(terminal, {
  key: (key) => heard.push(key.name), paste: (text) => heard.push(["pega", text]), wheel: (x, step) => heard.push(["rueda", x, step]),
  mouse: (action, x, y) => heard.push([action, x, y]), focused: (on) => heard.push(["foco", on]), resize: () => {},
}, { mouse: true, color: true });
display.start();
terminal.press("\x1b[<64;10;5M", "\x1b[<65;10;5M", "\x1b[<0;3;4M", "\x1b[<32;5;6M", "\x1b[<0;5;6m", "\x1b[<2;1;1M", "\x1b[<35;1;1M", "\x1b[I", "\x1b[O", "\x1b[200~uno\ndos\x1b[201~");
assert.deepEqual(heard, [["rueda", 9, -1], ["rueda", 9, 1], ["press", 2, 3], ["drag", 4, 5], ["release", 4, 5], ["foco", true], ["foco", false], ["pega", "uno\ndos"]]);
heard.length = 0;
terminal.press("\x1b]11;rgb:0b0b/0b0b/0b0b\x07", "\x1b[?62c", "\x1b[?2026;2$y");
assert.deepEqual(heard, [], "las respuestas de la terminal no son teclas");

// Solo se escriben las filas que cambian, y repetir la misma pantalla no escribe nada.
display.paint({ lines: ["uno", "dos"], cursor: { row: 1, column: 2 } }, "t");
terminal.written = "";
display.paint({ lines: ["uno", "dos"], cursor: { row: 1, column: 2 } }, "t");
assert.equal(terminal.written, "");
display.paint({ lines: ["uno", "tres"], cursor: { row: 1, column: 2 } }, "t");
assert.ok(terminal.written.includes("tres") && !terminal.written.includes("uno"), terminal.written);
terminal.written = "";
display.copy("día");
assert.equal(terminal.written, `\x1b]52;c;${Buffer.from("día").toString("base64")}\x07`);
await display.stop();
assert.match(terminal.written, /\x1b\[\?1002l.*\x1b\]111\x07.*\x1b\[\?1049l$/s, "devuelve ratón, colores y pantalla");
for (const [text, want] of [
  ["texto normal\ncon salto", "texto normal\ncon salto"], ["borra\x1b[2J pantalla", "borra pantalla"], ["\x1b[38;2;154;154;154mrama \x1b[39m", "rama "],
  ["portapapeles\x1b]52;c;aGk=\x07", "portapapeles"], ["tab\tulado y retorno\r", "tab    ulado y retorno"], ["bidi \u202eoculto\u2069", "bidi oculto"],
] as const) assert.equal(clean(text), want, JSON.stringify(text));
console.log("sesión: teclas, ratón, foco, pegado y escritura en la terminal, y texto ajeno limpio");
