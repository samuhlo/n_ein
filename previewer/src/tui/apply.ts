// =============================================================================
// [AUTH] DEVOLVER LA SELECCIÓN AL AGENTE
// `a` entrega «aplica la revisión» a la sesión de origen por su canal privado
// o, para otros clientes, por Herdr. Escribir en un panel ajeno es delicado:
// solo se hace tras confirmar, y solo si ese panel sigue teniendo un agente,
// está libre, trabaja en el mismo repositorio y ese repositorio sigue en la
// rama revisada. Se comprueba al preguntar y otra vez justo antes de enviar.
// =============================================================================
import { connect } from "node:net";
import { activeBranch, phraseOf, within, type ReviewRequest } from "../../../session/src/review.ts";
import type { Herdr } from "./herdr.ts";
import { readOrigin, type Origin } from "./origin.ts";

/** Por qué no se envía; la TUI lo dice con sus palabras. */
export class Refusal extends Error {
  constructor(readonly code: string, readonly detail = "") { super(`${code}: ${detail}`); }
}

export type Applier = {
  /** A quién iría la selección, sin escribir nada. */
  check(): Promise<string>;
  /** Vuelve a comprobar, entrega la frase y enfoca la pestaña del agente. Devuelve quién la recibió. */
  send(phrase: string): Promise<string>;
};

// Lo que tarda una sesión en contestar como mucho, algo más de lo que ella espera.
const CONNECT_MS = 1_000, ANSWER_MS = 10_000, ANSWER_BYTES = 4_096;

/** Pregunta a la sesión que escucha en `socket`, o le entrega la frase. `undefined` si ya no escucha nadie. */
function ask(socket: string, request: ReviewRequest): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const lost = (): void => { connection.destroy(); reject(new Refusal("gone", "n_ein")); };
    let connected = false, text = "";
    const connection = connect(socket, () => {
      connected = true;
      clearTimeout(limit);
      limit = setTimeout(lost, ANSWER_MS);
      connection.write(`${JSON.stringify(request)}\n`);
    });
    let limit = setTimeout(() => { connection.destroy(); resolve(undefined); }, CONNECT_MS);
    connection.setEncoding("utf8");
    connection.on("data", (part: string) => { text += part; if (text.length > ANSWER_BYTES) lost(); });
    connection.on("error", () => { clearTimeout(limit); if (connected) lost(); else resolve(undefined); });
    connection.on("close", () => {
      clearTimeout(limit);
      try {
        const answer: unknown = JSON.parse(text);
        if (typeof answer === "string") return resolve(answer);
      } catch { /* cerró sin contestar: no se sabe si llegó, y no se reintenta por teclado */ }
      lost();
    });
  });
}

/** `branch` es la rama de la sesión; vacía en una cadena, que el agente sitúa en su propia rama de trabajo. */
export type Destination = { herdr: Herdr; origins: string; key: string; repo: string; branch: string; chain: string };

type Reached = { origin: Origin; agent: string; tab: string; direct: boolean };

const same = (a: Origin, b: Origin): boolean => JSON.stringify(a) === JSON.stringify(b);

export class HerdrApplier implements Applier {
  /** El destino que se confirmó, y si era `nein tui` por su socket. */
  private checked: Reached | undefined;
  constructor(private readonly to: Destination) {}

  async check(): Promise<string> {
    this.checked = await this.reach("");
    return `${this.checked.agent} · ${this.checked.origin.pane}`;
  }

  async send(phrase: string): Promise<string> {
    const { origin, agent, tab, direct } = await this.reach(phrase);
    if (!direct) await this.to.herdr.prompt(origin.pane, phrase).catch((error: Error) => { throw new Refusal("gone", error.message); });
    // Enfocar es comodidad: si falla, la frase ya está enviada.
    await this.to.herdr.focus(tab).catch(() => {});
    return agent;
  }

  /** Comprueba el destino. Con `phrase`, además se la entrega a `nein tui`; por Herdr solo comprueba. */
  private async reach(phrase: string): Promise<Reached> {
    const { herdr, origins, key, repo, branch } = this.to;
    const origin = readOrigin(origins, key);
    // GUARD -> Si el revisor se volvió a abrir desde otro sitio tras preguntar, el destino confirmado ya no vale.
    if (!origin || (phrase && this.checked && !same(origin, this.checked.origin))) throw new Refusal("no-origin");
    if (origin.socket && origin.session) {
      if (await this.deliver(origin.socket, origin.session, origin.pane, phrase)) return { origin, agent: "n_ein", tab: origin.tab, direct: true };
      // Sin nadie escuchando, esa terminal ya no tiene `nein tui`: puede haber otro agente (un relevo a Claude).
      // GUARD -> Si lo confirmado fue `nein tui` y se cerró entretanto, otro agente del panel no lo hereda.
      if (phrase && this.checked?.direct) throw new Refusal("no-agent");
    }
    const found = await herdr.agent(origin.pane).catch((error: Error) => { throw new Refusal("gone", error.message); });
    if (!found.agent) throw new Refusal("no-agent");
    // GUARD -> Un agente trabajando o esperando una respuesta recibiría la frase a mitad de otra cosa.
    if (found.status !== "idle" && found.status !== "done") throw new Refusal("busy", found.status);
    if (!found.cwd || !(await within(repo, found.cwd))) throw new Refusal("elsewhere", found.cwd || "?");
    // GUARD -> «aplica la revisión» lee la sesión de la rama activa: con otra, aplicaría otra selección.
    if (branch) {
      const active = await activeBranch(repo);
      if (active !== branch) throw new Refusal("branch", active);
    }
    return { origin, agent: found.agent, tab: found.tab, direct: false };
  }

  /** Pregunta a `nein tui` si puede recibirla (sin frase) o se la entrega. Falso si ya no hay nadie escuchando. */
  private async deliver(socket: string, session: string, pane: string, phrase: string): Promise<boolean> {
    const { repo, branch, chain } = this.to;
    const request: ReviewRequest = { Repo: repo, Pane: pane, Session: session, Branch: branch, Chain: chain, Send: phrase !== "", English: false };
    // GUARD -> Por el socket no viaja texto libre: la frase la compone quien escucha.
    if (phrase && phrase !== phraseOf(chain, false)) {
      if (phrase !== phraseOf(chain, true)) throw new Refusal("gone", "n_ein");
      request.English = true;
    }
    const answer = await ask(socket, request);
    if (!answer) return answer === "";
    const [code = "", ...detail] = answer.split(":");
    throw new Refusal(code, code === "branch" ? await activeBranch(repo) : detail.join(":"));
  }
}
