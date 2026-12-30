// =============================================================================
// [FLOW] LO QUE SE ABRE FUERA
// El editor de quien mira y el Claude de esta instalación. VISUAL o EDITOR, con sus argumentos, y `+línea`, que entienden vi, nvim,
// nano, emacs y hx. Hereda la terminal: quien lo abre la ha soltado antes.
// =============================================================================
import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const words = (name: string): string[] => (process.env[name] ?? "").split(/\s+/).filter(Boolean);

export function openEditor(path: string, line: number): Promise<void> {
  const [editor = "vi", ...args] = [words("VISUAL"), words("EDITOR")].find((list) => list.length > 0) ?? [];
  return new Promise((resolve, reject) => {
    const child = spawn(editor, [...args, `+${line}`, path], { stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", (code) => (code ? reject(new Error(`${editor}: exit status ${code}`)) : resolve()));
  });
}

/**
 * Cómo se abre en otra terminal el Claude que usa esta sesión. El `nein` del PATH vale si es el de este
 * paquete; desde un checkout, o con otro canal instalado, abriría un Claude con otro login.
 */
export function claudeCommand(packageRoot: string): string {
  const own = join(packageRoot, "bin/n-ein-claude-dev"), nein = Bun.which("nein");
  try { if (!packageRoot || (nein && realpathSync(nein) === realpathSync(join(packageRoot, "bin/nein")))) return "nein --runtime claude"; } catch { /* ese nein no es de aquí */ }
  return own.startsWith(`${homedir()}/`) ? `~${own.slice(homedir().length)}` : own;
}
