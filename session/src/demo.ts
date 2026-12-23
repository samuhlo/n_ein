// =============================================================================
// [UI] DEMO
// Una sesión guionizada, sin Pi ni inferencia: el motor es este fichero. Sirve
// para ver en la terminal de verdad, por SSH y en Herdr, cómo se mueve la
// interfaz. Cualquier encargo reproduce el mismo turno.
// =============================================================================
import type { Answer, Args, Disposition, Engine, EngineEvent, Stats } from "./engine.ts";

/** Lo que la demo deja en el portapapeles al salir, para comprobarlo pegando. */
export const DEMO_COPIED = "n_ein demo";

const THINKING = "Miro cómo se compone el aviso de versión y dónde se recorta.";
const ANSWER = `## // 001 Qué cambia

El aviso ya no se corta en 80 columnas: \`wrapParts\` lo parte por sus separadores y la segunda línea va con la misma sangría. El menú **no se mueve**, porque el alto de la cabecera se reserva antes de pintar.

- el corte cae siempre en \` · \`, nunca a media palabra
- con una sola parte no hay segunda línea

\`\`\`go
func notice(parts []string, width int) []string {
\t// Parte por los separadores, sin cortar una palabra.
\treturn wrapParts(parts, " · ", width-4)
}
\`\`\`

| ancho | líneas | menú |
|---|---|---|
| 120 | 1 | fila 9 |
| 80 | 2 | fila 9 |

## // 002 Cómo comprobarlo

\`go test ./cmd/n-ein -run TestHome\` pasa con el caso de 80 columnas.`;
const DIFF = ` 41 func notice(parts []string, width int) []string {
-42 \treturn []string{center(strings.Join(parts, " · "), width)}
+42 \treturn wrapParts(parts, " · ", width-4)
 43 }`;

type Tool = { name: string; args: Args; output: string; details?: Args; takes: number };
const TOOLS: Tool[] = [
  { name: "read", args: { path: "go/cmd/n-ein/ui.go", offset: 30, limit: 60 }, output: "línea\n".repeat(60), takes: 500 },
  { name: "read", args: { path: "go/cmd/n-ein/ui_test.go" }, output: "línea\n".repeat(140), takes: 400 },
  { name: "grep", args: { pattern: "wrapParts" }, takes: 300,
    output: 'go/cmd/n-ein/ui.go:88:func wrapParts(parts []string, sep string, width int) []string {\ngo/cmd/n-ein/update.go:41:\thead := wrapParts(parts, " · ", total)' },
  { name: "edit", args: { path: "go/cmd/n-ein/ui.go" }, output: "Successfully replaced text in go/cmd/n-ein/ui.go.", details: { diff: DIFF }, takes: 600 },
  { name: "bash", args: { command: "go test ./cmd/n-ein -run TestHome" }, output: "ok  \tn_ein/cmd/n-ein\t0.412s", takes: 2_200 },
];
const OPTIONS = ["sí, con el caso de 80 columnas — añade el test que lo reproduce", "no, solo el arreglo", "enséñame antes el diff"];

export class DemoEngine implements Engine {
  private tell: (event: EngineEvent) => void = () => {};
  private turns = 0;
  private stop: AbortController | undefined;
  private playing = Promise.resolve();
  private chosen: () => void = () => {};

  /** `pause` espera lo que dura un paso del guion; las pruebas la sustituyen. */
  constructor(private readonly pause: (ms: number) => Promise<void> = (ms) => Bun.sleep(ms)) {}

  listen(listener: (event: EngineEvent) => void): void { this.tell = listener; }

  async prompt(text: string): Promise<Disposition> {
    this.turns++;
    this.stop = new AbortController();
    this.playing = this.play(text, this.stop.signal);
    return "started";
  }

  private async play(prompt: string, signal: AbortSignal): Promise<void> {
    // El cierre del turno se cuenta siempre: quien interrumpe espera a verlo.
    await this.turn(prompt, signal).catch(() => {});
    this.tell({ type: "settled", aborted: signal.aborted });
  }

  private async turn(prompt: string, signal: AbortSignal): Promise<void> {
    const wait = async (ms: number): Promise<void> => { await this.pause(ms); signal.throwIfAborted(); };
    // El texto llega por trozos de pocas palabras, con alguna ráfaga, como de un proveedor.
    const stream = async (type: "text" | "thinking", text: string): Promise<void> => {
      const words = text.split(/(?<= )/);
      for (let at = 0; at < words.length;) {
        const size = at % 11 === 6 ? 14 : 3;
        this.tell({ type, block: 0, text: words.slice(at, at + size).join("") });
        at += size;
        await wait(70);
      }
      this.tell({ type: "message", stop: type === "text" ? "stop" : "toolUse", blocks: [{ index: 0, thinking: type === "thinking", text }] });
    };
    this.tell({ type: "user", text: prompt });
    this.tell({ type: "route", model: "demo/guion", thinking: "medium", job: "ordinario" });
    await wait(900);
    await stream("thinking", THINKING);
    for (const [index, tool] of TOOLS.entries()) {
      const id = `demo-${this.turns}-${index}`;
      this.tell({ type: "toolStart", id, name: tool.name, args: tool.args });
      await wait(tool.takes);
      this.tell({ type: "toolEnd", id, name: tool.name, output: tool.output, details: tool.details ?? {}, ran: true });
      await wait(250);
    }
    const id = `demo-ask-${this.turns}`;
    const answered = new Promise<void>((resolve, reject) => {
      this.chosen = resolve;
      signal.addEventListener("abort", () => { this.tell({ type: "withdrawn", id }); reject(signal.reason as Error); }, { once: true });
    });
    this.tell({ type: "question", question: { id, method: "select", title: "¿Dejo también el test?", options: OPTIONS } });
    await answered;
    await wait(600);
    await stream("text", ANSWER);
  }

  async abort(): Promise<void> {
    this.stop?.abort();
    await this.playing;
  }

  answer(_question: string, _answer: Answer): void { this.chosen(); }

  async close(): Promise<void> {
    await this.abort();
    this.tell({ type: "exited" });
  }

  /** Hace crecer el contexto con cada encargo, para ver el medidor avanzar y avisar. */
  async stats(): Promise<Stats> {
    return { session: "demo", model: "nein/auto", thinking: "medium", contextPercent: Math.min(96, 8 + 17 * this.turns), output: 0 };
  }

  // Lo demás no hace nada en la demo: no hay cola, ni sesiones, ni modelos que cambiar.
  async unqueue(): Promise<string[]> { return []; }
  async commands(): Promise<never[]> { return []; }
  async newSession(): Promise<boolean> { return true; }
  async switchSession(): Promise<boolean> { return true; }
  async compact(): Promise<void> {}
  async history(): Promise<never[]> { return []; }
  async models(): Promise<never[]> { return []; }
  async setModel(): Promise<void> {}
  async setThinking(): Promise<void> {}
}
