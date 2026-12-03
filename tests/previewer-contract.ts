// [CHECK] Contrato de la vista entre TS y Go.
// tests/fixtures/previewer-view.json es la muestra que el test de Go decodifica sin
// admitir campos desconocidos. Cada campo que TS manda debe estar en la muestra: si
// TS añade uno, la muestra cambia y Go tiene que declararlo antes de pasar.
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const FIXTURE = resolve(import.meta.dir, "fixtures/previewer-view.json");

/** Rutas de campos con valor; los arrays se recorren todos y un null no aporta forma. */
function paths(value: unknown, prefix = "", into = new Set<string>()): Set<string> {
  if (value === null || value === undefined) return into;
  if (Array.isArray(value)) {
    for (const item of value) paths(item, `${prefix}[]`, into);
    return into;
  }
  if (typeof value === "object")
    for (const [key, item] of Object.entries(value)) {
      into.add(`${prefix}.${key}`);
      paths(item, `${prefix}.${key}`, into);
    }
  return into;
}

export function assertInFixture(view: unknown, label: string): void {
  const known = paths(JSON.parse(readFileSync(FIXTURE, "utf8")));
  const missing = [...paths(view)].filter((field) => !known.has(field));
  assert.deepEqual(missing, [], `${label}: campos que la muestra de Go no conoce`);
}
