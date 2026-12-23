import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { COLORS, INTRO_SECONDS, LARGE_HEIGHT, panelLarge, painter, sectionHeading, withSectionHeadings } from "../pi-package/extensions/brand.ts";
import { smallRuns } from "../pi-package/claude-plugin/hooks/brand-core.ts";
import registerHeadings from "../pi-package/extensions/headings.ts";
import { C } from "../session/src/paint.ts";

const root = resolve(import.meta.dir, "..");
const mono = painter(false);
const final = panelLarge(mono, INTRO_SECONDS);
assert.equal(final.length, LARGE_HEIGHT);
// El contrato con go/internal/brand: los dos Panel asentados son idénticos.
assert.equal(final.join("\n") + "\n", readFileSync(resolve(root, "tests/fixtures/panel-final.txt"), "utf8"));
assert.equal(panelLarge(mono, 0).join(""), "", "en t=0 no hay palas");
assert.notEqual(panelLarge(mono, 1).join("\n"), final.join("\n"), "a mitad de apertura las palas aún giran");

const colors = JSON.parse(readFileSync(resolve(root, "brand.json"), "utf8")).colors;
for (const name of ["carbon", "concrete", "yellow"] as const) assert.equal(COLORS[name].toLowerCase(), colors[name].toLowerCase());
assert.match(panelLarge(painter(true), INTRO_SECONDS).join(""), /48;2;26;26;26/, "las palas pintan su fondo");
assert.doesNotMatch(final.join(""), /\x1b\[/, "el monocromo no emite ANSI");

// La marca pequeña de Claude: mismas palas que nein-setup, que giran y se asientan en n_ein.
const smallText = (t: number) => smallRuns(t).map((runs) => runs.map((run) => run.text).join("").trimEnd());
assert.equal(smallText(0).join(""), "", "en t=0 la marca pequeña no tiene palas");
assert.equal(smallText(INTRO_SECONDS)[1], " n   _   e   i   n", "la marca pequeña se asienta en n_ein");
assert.equal(smallRuns(INTRO_SECONDS)[0]!.filter((run) => run.bg).length, 5, "cinco palas con fondo");

// La sesión y el revisor pintan diffs y código con los tonos del tema ein de Pi.
const ein = JSON.parse(readFileSync(resolve(root, "pi-package/themes/ein.json"), "utf8")) as { vars: Record<string, string>; colors: Record<string, string> };
const theme = { ...ein.colors, ...ein.vars };
for (const [own, name] of Object.entries({ added: "green", removed: "red", yellowDim: "yellowDim", syntaxComment: "syntaxComment", syntaxType: "syntaxType", syntaxPunct: "syntaxPunctuation" } as const)) {
  assert.equal(C[own as keyof typeof C].toUpperCase(), theme[name]?.toUpperCase(), `${own} y ${name} de ein.json`);
}

// Los títulos de sección sin su marca de Markdown.
const shared = JSON.parse(readFileSync(resolve(root, "tests/fixtures/section-headings.json"), "utf8")).casos as { linea: string; titulo: string | null }[];
assert.ok(shared.length > 0);
for (const { linea, titulo } of shared) assert.equal(sectionHeading(linea) ?? null, titulo, linea);
assert.equal(
  withSectionHeadings("Antes.\n// 001 Qué cambia\nTexto.\n\n**// 002 Cómo**\n\n## // 003 Ya marcado\n- // 004 en lista"),
  "Antes.\n## // 001 Qué cambia\nTexto.\n\n## // 002 Cómo\n\n## // 003 Ya marcado\n- // 004 en lista",
);
// Dentro de un bloque de código es un comentario; al cerrarse el bloque vuelve a contar.
assert.equal(
  withSectionHeadings("```go\n// 001 comentario\n```\n// 002 Título\n~~~\n// 003 comentario\n~~~"),
  "```go\n// 001 comentario\n```\n## // 002 Título\n~~~\n// 003 comentario\n~~~",
);
// Mientras llega la respuesta, un bloque aún sin cerrar sigue siendo código.
assert.equal(withSectionHeadings("```\n// 001 a medias"), "```\n// 001 a medias");
assert.equal(withSectionHeadings("sin títulos\n"), "sin títulos\n");

// La extensión pide a Pi que pinte como título los títulos de sección sin marca, y solo en las
// respuestas: lo que escribe el usuario y el razonamiento se quedan como llegaron.
const transformers: Array<{ run: (markdown: string, context: unknown) => string; options: unknown }> = [];
registerHeadings({
  on() {},
  registerMarkdownTransformer(run: (markdown: string, context: unknown) => string, options: unknown) { transformers.push({ run, options }); },
} as never);
assert.equal(transformers.length, 1);
assert.deepEqual(transformers[0]!.options, { messageTypes: ["assistant"] });
assert.equal(transformers[0]!.run("Hecho.\n\n// 001 Qué cambia\n\nTexto.", { messageType: "assistant", isStreaming: false }), "Hecho.\n\n## // 001 Qué cambia\n\nTexto.");

console.log("brand: el Panel de Pi coincide con el de Go; títulos de sección reconocidos");
