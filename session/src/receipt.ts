// =============================================================================
// [UI] RECIBOS DE HERRAMIENTA
// Una llamada, una línea: verbo, objeto y lo que salió, en el idioma de la
// interfaz. Los recuentos son los de receipt-core.ts, los mismos de Pi y Claude.
// =============================================================================
import { homedir } from "node:os";
import {
  baseName, diffCount, dirName, humanName, lastLine, lineCount, record, shortPath, str,
} from "../../pi-package/claude-plugin/hooks/receipt-core.ts";
import type { Args } from "./engine.ts";
import { oneLine } from "./text.ts";
import type { Words } from "./words.ts";

export type Call = { tool: string; args: Args; details: Args; output: string; failed: boolean; ran: boolean };

export { record, str };
export const rawPath = (args: Args): string => str(args.file_path) || str(args.path);

const NAMED = ["command", "query", "path", "file_path", "pattern", "prompt", "message", "reason", "action"];
const MANUAL = /manual/i;

/** El verbo y el objeto de una llamada. */
export function receiptOf(w: Words, tool: string, args: Args, project: string): [verb: string, target: string] {
  const path = shortPath(rawPath(args), project, homedir());
  const verb = w.verbs[tool] ?? humanName(tool);
  switch (tool) {
    case "read": {
      if (baseName(path) === "SKILL.md") return ["skill", baseName(dirName(path))];
      const from = typeof args.offset === "number" ? args.offset : undefined;
      const limit = typeof args.limit === "number" ? args.limit : undefined;
      if (limit !== undefined) return [verb, `${path}:${from ?? 1}-${(from ?? 1) + limit - 1}`];
      return [verb, from === undefined ? path : `${path}:${from}`];
    }
    case "bash": return [verb, oneLine(str(args.command))];
    case "edit":
    case "write": return [verb, path];
    case "grep":
    case "find": return [verb, oneLine(str(args.pattern)) + (path ? ` · ${path}` : "")];
    case "ls": return [verb, path || "."];
    case "codegraph_explore": return [verb, oneLine(str(args.query))];
    case "nein_set_task": return [verb, str(args.clase)];
    case "nein_escalate": return [verb, oneLine(str(args.reason))];
    case "nein_ask": {
      const questions = Array.isArray(args.questions) ? args.questions : [];
      return [verb, questions.map((item) => oneLine(str(record(item).question))).filter(Boolean).join(" · ")];
    }
    case "nein_plan": return [verb, oneLine(str(args.summary))];
    case "nein_handoff": return [verb, `a ${str(args.destination) || "claude"}`];
    case "nein_job": return [verb, oneLine(str(args.command)) || oneLine(`${str(args.action)} ${str(args.id)}`)];
  }
  // Se prefieren los nombres habituales: el orden de los argumentos lo decide el modelo.
  return [verb, oneLine(NAMED.map((name) => str(args[name]).trim()).find(Boolean) ?? "")];
}

/** Lo que salió, en pocas palabras. Las herramientas de n_ein contestan al modelo en inglés: aquí se resumen. */
export function outcomeOf(w: Words, call: Call): string {
  const { tool, output, failed } = call;
  if (failed && !call.ran) return w.notRun;
  if (failed && !tool.startsWith("nein_")) {
    // Así cierra Pi el comando que se interrumpe.
    if (output.trim() === "Command aborted") return w.interrupted;
    const code = /exited with code (\d+)/i.exec(output)?.[1];
    return code ? w.exitCode(code) : lastLine(output) || w.failed;
  }
  switch (tool) {
    case "read": {
      if (baseName(rawPath(call.args)) === "SKILL.md") return w.loaded;
      const lines = w.lines(lineCount(output));
      return record(call.details.truncation).truncated === true ? `${lines} · ${w.truncated}` : lines;
    }
    case "bash": {
      const count = lineCount(output);
      return count > 0 && output.trim() !== "(no output)" ? w.lines(count) : w.noOutput;
    }
    case "edit": return diffCount(str(call.details.diff).split("\n")) || w.edited;
    case "write": return w.lines(lineCount(str(call.args.content)));
    case "grep":
    case "find":
    case "ls": {
      const found = output.trim();
      return !found || /^No (matches|files) found/i.test(found) ? w.noResults : w.results(lineCount(found));
    }
    case "codegraph_explore": {
      if (output.startsWith("[ERR]")) return w.noIndex;
      const found = /Found (\d+) symbols? across (\d+) files?/.exec(output);
      if (found) return `${w.symbols(Number(found[1]))} · ${w.files(Number(found[2]))}`;
      break;
    }
    case "nein_set_task":
    case "nein_escalate":
      if (failed) return MANUAL.test(output) ? w.manualKept : w.noChange;
      return tool === "nein_escalate" ? w.riskNext : w.nextRequest;
    case "nein_ask": {
      if (failed) break;
      const answered = call.details.answered;
      return typeof answered === "number" && answered > 0 ? w.answers(answered) : w.noAnswer;
    }
    case "nein_handoff": return failed ? w.notReady : w.handoffWhen;
    case "nein_job":
    case "nein_work":
    case "nein_team": {
      const last = lastLine(output);
      if (last) return last;
    }
  }
  return failed ? lastLine(output) || w.failed : w.done;
}

/**
 * Si el recibo se marca como fallido. Un índice ausente lo es aunque la herramienta no falle, y
 * mantener el modelo que eligió el usuario no lo es aunque Pi lo devuelva como error.
 */
export function isBad(call: Pick<Call, "tool" | "output" | "failed">): boolean {
  if (call.tool === "codegraph_explore" && call.output.startsWith("[ERR]")) return true;
  if ((call.tool === "nein_set_task" || call.tool === "nein_escalate") && call.failed && MANUAL.test(call.output)) return false;
  return call.failed;
}
