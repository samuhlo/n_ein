// =============================================================================
// [UI] RECIBOS DE HERRAMIENTA
// Una llamada, una línea: verbo, objeto y lo que salió. Es la regla de Ein
// para sus tools, extendida a todas las de la sesión.
//
// POR QUÉ -> el texto de una herramienta tiene dos públicos: el modelo, que
// necesita el resultado íntegro, y la persona, que necesita saber qué pasó.
// El recibo solo decide lo que se pinta; el contenido llega entero al modelo y
// el detalle nativo de Pi sigue a un Ctrl+O o un clic.
//
// Módulo puro: entra la llamada, sale texto. Sin Pi ni pi-tui, para probarlo con Bun.
// =============================================================================

import { homedir } from "node:os";
import {
  baseName, clip, diffCount, dirName, firstText, GLYPH, humanName, LABEL_WIDTH, lastLine, lineCount, oneLine, plural, record,
  shortPath as corePath, str, type Outcome, type Receipt,
} from "../claude-plugin/hooks/receipt-core.ts";

export { clip, GLYPH, LABEL_WIDTH, oneLine, receiptLine, type Outcome, type Paint, type Receipt } from "../claude-plugin/hooks/receipt-core.ts";
export type ToolResultLike = { content?: unknown; details?: unknown; isError?: boolean };

/** La ruta como la lee la persona: relativa al proyecto, o con `~` fuera de él. */
export function shortPath(path: string, cwd: string): string {
  return corePath(path, cwd, homedir());
}

export function resultText(result: ToolResultLike | undefined): string {
  if (!result || !Array.isArray(result.content)) return "";
  return result.content.map((part) => str(record(part).text)).filter(Boolean).join("\n");
}

/** Verbo y objeto de la llamada. Funciona con argumentos a medio llegar. */
export function receiptFor(tool: string, rawArgs: unknown, cwd = ""): Receipt {
  const args = record(rawArgs);
  const path = shortPath(str(args.file_path) || str(args.path), cwd);
  switch (tool) {
    case "read": {
      if (baseName(path) === "SKILL.md") return { label: "skill", target: baseName(dirName(path)) || path };
      const offset = typeof args.offset === "number" ? args.offset : undefined;
      const limit = typeof args.limit === "number" ? args.limit : undefined;
      const range = offset !== undefined || limit !== undefined
        ? `:${offset ?? 1}${limit !== undefined ? `-${(offset ?? 1) + limit - 1}` : ""}`
        : "";
      return { label: "lee", target: path + range };
    }
    case "bash":
    case "powershell":
      return { label: "ejecuta", target: oneLine(str(args.command)) };
    case "edit":
      return { label: "edita", target: path };
    case "write":
      return { label: "escribe", target: path };
    case "grep":
      return { label: "busca", target: [oneLine(str(args.pattern)), path || str(args.glob)].filter(Boolean).join(" en ") };
    case "find":
      return { label: "localiza", target: [oneLine(str(args.pattern)), path].filter(Boolean).join(" en ") };
    case "ls":
      return { label: "lista", target: path || "." };
    case "codegraph_explore":
      return { label: "explora", target: oneLine(str(args.query)) };
    case "nein_set_task":
      return { label: "encargo", target: str(args.clase) };
    case "nein_escalate":
      return { label: "escala", target: oneLine(str(args.reason)) };
    case "nein_ask": {
      const questions = Array.isArray(args.questions) ? args.questions.map((item) => oneLine(str(record(item).question))).filter(Boolean) : [];
      return { label: "pregunta", target: questions.join(` ${GLYPH.sep} `) };
    }
    case "nein_plan":
      return { label: "plan", target: oneLine(str(args.summary)) };
    case "nein_handoff":
      return { label: "relevo", target: `a ${str(args.destination) || "claude"}` };
    default:
      return { label: clip(humanName(tool), LABEL_WIDTH - 1), target: oneLine(firstText(args)) };
  }
}

/** Lo que salió, en pocas palabras. Las herramientas propias contestan al modelo en inglés: aquí se resumen en castellano. */
export function outcomeFor(tool: string, rawArgs: unknown, result: ToolResultLike): Outcome {
  const args = record(rawArgs);
  const details = record(result.details);
  const text = resultText(result);
  const bad = result.isError === true;
  if (bad && !tool.startsWith("nein_")) {
    const exit = text.match(/exited with code (\d+)/i);
    return { meta: exit ? `salió con código ${exit[1]}` : lastLine(text) || "falló", bad };
  }
  switch (tool) {
    case "read": {
      if (baseName(str(args.file_path) || str(args.path)) === "SKILL.md") return { meta: "cargada", bad };
      if (Array.isArray(result.content) && result.content.some((part) => record(part).type === "image")) return { meta: "imagen", bad };
      const lines = lineCount(text);
      return { meta: record(details.truncation).truncated ? `${plural(lines, "línea", "líneas")} ${GLYPH.sep} recortado` : plural(lines, "línea", "líneas"), bad };
    }
    case "bash":
    case "powershell": {
      const lines = lineCount(text.replace(/\n\n\[[^\n]*\]$/, ""));
      return { meta: lines ? plural(lines, "línea", "líneas") : "sin salida", bad };
    }
    case "edit": {
      return { meta: diffCount(str(details.diff).split("\n")) || "editado", bad };
    }
    case "write":
      return { meta: plural(lineCount(str(args.content)), "línea", "líneas"), bad };
    case "grep":
    case "find":
    case "ls": {
      if (/^No (matches|files) found/i.test(text.trim()) || !text.trim()) return { meta: "sin resultados", bad };
      return { meta: plural(text.trim().split("\n").filter((line) => line.trim()).length, "resultado", "resultados"), bad };
    }
    case "codegraph_explore": {
      if (text.startsWith("[ERR]")) return { meta: "índice no disponible", bad: true };
      const found = text.match(/Found (\d+) symbols? across (\d+) files?/);
      return { meta: found ? `${plural(Number(found[1]), "símbolo", "símbolos")} ${GLYPH.sep} ${plural(Number(found[2]), "archivo", "archivos")}` : "explorado", bad };
    }
    case "nein_set_task":
    case "nein_escalate":
      if (bad) return { meta: /manual/i.test(text) ? "modelo manual: se mantiene" : "sin cambio", bad: !/manual/i.test(text) };
      return { meta: tool === "nein_escalate" ? "riesgo desde la próxima petición" : "desde la próxima petición", bad };
    case "nein_plan":
      return { meta: /^The user approved/.test(text) ? "aprobado" : "sin aprobar", bad };
    case "nein_ask": {
      if (bad) return { meta: lastLine(text) || "falló", bad };
      const answered = Number(details.answered) || 0;
      return { meta: answered ? plural(answered, "respuesta", "respuestas") : "sin respuesta", bad };
    }
    case "nein_handoff":
      return bad ? { meta: "no preparado", bad } : { meta: "al terminar esta respuesta", bad };
    default:
      return { meta: bad ? lastLine(text) || "falló" : "hecho", bad };
  }
}
