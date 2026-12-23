// =============================================================================
// [FLOW] HERDR
// Herdr organiza la terminal en pestañas y reconoce qué agente hay en cada
// panel. Se le habla por su CLI, que responde JSON. Solo dentro de Herdr
// (HERDR_ENV=1): fuera, nadie abre pestañas ni escribe en otro panel.
// =============================================================================
import { execFile } from "node:child_process";
import { record, str } from "../../../pi-package/claude-plugin/hooks/receipt-core.ts";

const TIMEOUT_MS = 10_000;

/** Lo que Herdr sabe del agente de un panel; `agent` vacío si no hay ninguno. */
export type HerdrAgent = { agent: string; status: string; cwd: string; tab: string };

function parsed(text: string): Record<string, unknown> {
  try { return record(JSON.parse(text)); } catch { return {}; }
}

/** La sesión de Herdr desde la que se llama: su binario y el panel que llama. */
export class Herdr {
  constructor(readonly bin: string, readonly workspace: string, readonly pane: string, readonly tab: string) {}

  /** Dentro de un panel de Herdr con su CLI a mano, o nada. */
  static detect(env: NodeJS.ProcessEnv = process.env): Herdr | undefined {
    const bin = env.HERDR_ENV === "1" && env.HERDR_WORKSPACE_ID ? Bun.which("herdr", { PATH: env.PATH }) : null;
    return bin ? new Herdr(bin, env.HERDR_WORKSPACE_ID ?? "", env.HERDR_PANE_ID ?? "", env.HERDR_TAB_ID ?? "") : undefined;
  }

  private call(...args: string[]): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      execFile(this.bin, args, { timeout: TIMEOUT_MS, encoding: "utf8" }, (error, stdout, stderr) => {
        if (!error) return resolve(record(parsed(stdout).result));
        // Los errores del servidor llegan como JSON por stderr: se enseña su mensaje, no el volcado.
        const said = str(record(parsed(stderr).error).message);
        reject(new Error(said || `herdr ${args[0]}: ${stderr.trim() || error.message}`));
      });
    });
  }

  async tabs(): Promise<{ id: string; label: string }[]> {
    const { tabs } = await this.call("tab", "list", "--workspace", this.workspace);
    if (!Array.isArray(tabs)) throw new Error("herdr tab: respuesta ilegible");
    return tabs.map(record).map((tab) => ({ id: str(tab.tab_id), label: str(tab.label) }));
  }

  async focus(tab: string): Promise<void> { await this.call("tab", "focus", tab); }

  /** Abre una pestaña con foco y devuelve su panel. */
  async createTab(cwd: string, label: string, env: string[]): Promise<string> {
    const result = await this.call("tab", "create", "--workspace", this.workspace, "--cwd", cwd, "--label", label, "--focus", ...env.flatMap((pair) => ["--env", pair]));
    const pane = str(record(result.root_pane).pane_id);
    if (!pane || !str(record(result.tab).tab_id)) throw new Error("herdr tab create: sin pestaña o panel en la respuesta");
    return pane;
  }

  async runIn(pane: string, command: string): Promise<void> { await this.call("pane", "run", pane, command); }

  async agent(pane: string): Promise<HerdrAgent> {
    const found = record((await this.call("agent", "get", pane)).agent);
    return { agent: str(found.agent), status: str(found.agent_status), cwd: str(found.cwd), tab: str(found.tab_id) };
  }

  async prompt(pane: string, text: string): Promise<void> { await this.call("agent", "prompt", pane, text); }
  async notify(title: string, body: string): Promise<void> { await this.call("notification", "show", title, "--body", body, "--sound", "done"); }
}
