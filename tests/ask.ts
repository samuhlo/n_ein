import { strict as assert } from "node:assert";
import { ASK_TOOL } from "../pi-package/extensions/ask.ts";
import { OTHER, answerFor, askProblem, choicesFor, formatAnswers, stepOf, titleFor, type AskQuestion } from "../pi-package/extensions/ask-core.ts";

// [DATA] La declaración viaja en cada turno: nombre, descripción y parámetros caben en 1.200 bytes.
const declared = JSON.stringify({ name: ASK_TOOL.name, description: ASK_TOOL.description, parameters: ASK_TOOL.parameters });
assert.ok(Buffer.byteLength(declared) <= 1200, `nein_ask ocupa ${Buffer.byteLength(declared)} bytes`);
assert.equal(ASK_TOOL.name, "nein_ask");

// [FLOW] Cada pregunta es una lista: la recomendada se marca y «Otra respuesta» va siempre al final.
const database: AskQuestion = {
  question: "¿Qué base de datos usamos?",
  options: [{ label: "Postgres", description: "relacional, ya en producción" }, { label: "SQLite" }],
  recommended: 0,
};
assert.deepEqual(choicesFor(database), ["Postgres (recomendada) — relacional, ya en producción", "SQLite", OTHER]);
assert.deepEqual(answerFor(database, "SQLite"), { kind: "option", label: "SQLite" });
assert.deepEqual(answerFor(database, "Postgres (recomendada) — relacional, ya en producción"), { kind: "option", label: "Postgres" });
assert.deepEqual(answerFor(database, OTHER), { kind: "other" });
assert.deepEqual(answerFor(database, undefined), { kind: "none" });

// [UI] El título dice cuál es, cuántas son y cuántas quedan; quien lo pinta a su manera lo vuelve a separar.
assert.equal(titleFor(database, 0, 1), "// 001  DECISIÓN · única\n¿Qué base de datos usamos?");
assert.equal(titleFor(database, 0, 3), "// 001  DECISIÓN · 1 de 3 · quedan 2\n¿Qué base de datos usamos?");
assert.equal(titleFor(database, 1, 3), "// 002  DECISIÓN · 2 de 3 · queda 1\n¿Qué base de datos usamos?");
assert.equal(titleFor(database, 2, 3), "// 003  DECISIÓN · 3 de 3 · última\n¿Qué base de datos usamos?");
assert.deepEqual(stepOf(titleFor(database, 1, 3)), { number: 2, total: 3, question: database.question });
assert.deepEqual(stepOf(titleFor({ ...database, question: "Una\ny otra" }, 0, 1)), { number: 1, total: 1, question: "Una\ny otra" });
assert.equal(stepOf("// 004 PROCESOS"), undefined);
assert.equal(stepOf(database.question), undefined);

// Lo que no se puede mostrar como una decisión cerrada vuelve al modelo como error, sin preguntar.
assert.equal(askProblem([database]), undefined);
assert.match(askProblem([])!, /1-4 questions/);
assert.match(askProblem([database, database, database, database, database])!, /1-4 questions/);
assert.match(askProblem([{ question: "¿Sí?", options: [{ label: "Sí" }] }])!, /2-4 options/);
assert.match(askProblem([{ question: "¿Cuál?", options: [{ label: "A" }, { label: "a" }] }])!, /distinct/);
assert.match(askProblem([{ question: "¿Cuál?", options: [{ label: "A" }, { label: OTHER }] }])!, /reserved/);
assert.match(askProblem([{ question: "¿Cuál?", options: [{ label: "A" }, { label: "A (recomendada)" }], recommended: 0 }])!, /distinct/);
assert.match(askProblem([{ question: "¿Cuál?", options: [{ label: "A" }, { label: "B" }], recommended: 2 }])!, /recommended/);
assert.match(askProblem([{ question: " ", options: [{ label: "A" }, { label: "B" }] }])!, /empty/);

// Las respuestas vuelven al modelo en inglés, una por pregunta y con el texto libre citado.
const deploy: AskQuestion = { question: "¿Dónde desplegamos?", options: [{ label: "Vercel" }, { label: "Fly" }] };
assert.equal(
  formatAnswers([database, deploy], [{ kind: "option", label: "SQLite" }, { kind: "other", text: "En mi servidor" }]),
  '1. ¿Qué base de datos usamos? → SQLite\n2. ¿Dónde desplegamos? → other answer: "En mi servidor"',
);
assert.equal(
  formatAnswers([database, deploy], [{ kind: "option", label: "SQLite" }, { kind: "none" }]),
  "1. ¿Qué base de datos usamos? → SQLite\n2. ¿Dónde desplegamos? → no answer: the user dismissed it. Do not assume one.",
);
console.log("ask: declaración, opciones, validación y respuestas");
