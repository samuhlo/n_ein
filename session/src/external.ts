// =============================================================================
// [FLOW] EL EDITOR DE QUIEN MIRA
// VISUAL o EDITOR, con sus argumentos, y `+línea`, que entienden vi, nvim,
// nano, emacs y hx. Hereda la terminal: quien lo abre la ha soltado antes.
// =============================================================================
import { spawn } from "node:child_process";

const words = (name: string): string[] => (process.env[name] ?? "").split(/\s+/).filter(Boolean);

export function openEditor(path: string, line: number): Promise<void> {
  const [editor = "vi", ...args] = [words("VISUAL"), words("EDITOR")].find((list) => list.length > 0) ?? [];
  return new Promise((resolve, reject) => {
    const child = spawn(editor, [...args, `+${line}`, path], { stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", (code) => (code ? reject(new Error(`${editor}: exit status ${code}`)) : resolve()));
  });
}
