// =============================================================================
// [UI] FILAS DE DIFF
// Saca las filas del parche de un fichero y las pinta con un solo número de
// línea: el diff comparte ancho con la conversación.
// =============================================================================
import { C, type Painter } from "./paint.ts";
import { truncate } from "./text.ts";

export type DiffRow = { kind: "hunk" | "same" | "added" | "removed"; text: string; line: number };

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/;

/** Convierte el parche unificado de un fichero en filas; sus cabeceras no lo son. */
export function parsePatch(patch: string): DiffRow[] {
  const rows: DiffRow[] = [];
  let before = 0, after = 0, inside = false;
  for (const line of patch.replace(/\n+$/, "").split("\n")) {
    const header = HUNK.exec(line);
    if (header) {
      before = Number(header[1]);
      after = Number(header[2]);
      inside = true;
      rows.push({ kind: "hunk", text: header[3] || String(after), line: 0 });
      continue;
    }
    if (!inside) continue;
    const text = line.slice(1);
    // Una línea quitada lleva el número que tenía; las demás, el del fichero de ahora.
    if (line[0] === "+") rows.push({ kind: "added", text, line: after++ });
    else if (line[0] === "-") rows.push({ kind: "removed", text, line: before++ });
    else if (line[0] === " ") { rows.push({ kind: "same", text, line: after++ }); before++; }
  }
  return rows;
}

/** Un fichero nuevo entero, como filas añadidas. */
export function addedRows(content: string): DiffRow[] {
  return content.replace(/\n+$/, "").split("\n").map((text, index) => ({ kind: "added", text, line: index + 1 }));
}

const SIGNS = { same: [" ", C.muted], added: ["+", C.added], removed: ["−", C.removed] } as const;

export function diffRow(p: Painter, row: DiffRow, width: number): string {
  if (row.kind === "hunk") return p.fg(C.faint, "@@ ") + p.fg(C.faint, truncate(row.text, Math.max(1, width - 3)));
  const [sign, color] = SIGNS[row.kind];
  const text = truncate(row.text.replaceAll("\t", "  "), Math.max(1, width - 7));
  return p.fg(C.faint, `${String(row.line || "").padStart(4)} `) + p.fg(color, `${sign} ${text}`);
}
