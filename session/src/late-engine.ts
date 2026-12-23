// =============================================================================
// [FLOW] UN MOTOR QUE ESTÁ LLEGANDO
// La interfaz se pinta y deja escribir mientras Pi arranca. Lo que se le pide
// entretanto espera a que esté; si no llega, se cuenta como una caída.
// =============================================================================
import type { Answer, Command, Disposition, Engine, EngineEvent, ModelInfo, Stats } from "./engine.ts";

export class LateEngine implements Engine {
  private tell: (event: EngineEvent) => void = () => {};
  private closed = false;
  private engine: Engine | undefined;

  constructor(private readonly arriving: Promise<Engine>) {
    arriving.then((engine) => {
      // CORTE -> Quien salió antes de que llegara no lo quiere abierto.
      if (this.closed) { void engine.close(); return; }
      this.engine = engine;
      engine.listen((event) => this.tell(event));
    }, (error: unknown) => this.end(error instanceof Error ? error.message : String(error)));
  }

  private end(error?: string): void {
    if (this.closed) return;
    this.closed = true;
    this.tell({ type: "exited", ...(error === undefined ? {} : { error }) });
  }

  listen(listener: (event: EngineEvent) => void): void { this.tell = listener; }
  async prompt(text: string, steer?: boolean): Promise<Disposition> { return (await this.arriving).prompt(text, steer); }
  async unqueue(): Promise<string[]> { return (await this.arriving).unqueue(); }
  async abort(): Promise<void> { return (await this.arriving).abort(); }
  answer(question: string, answer: Answer): void { void this.arriving.then((engine) => engine.answer(question, answer), () => {}); }
  async commands(): Promise<Command[]> { return (await this.arriving).commands(); }
  async newSession(): Promise<boolean> { return (await this.arriving).newSession(); }
  async switchSession(path: string): Promise<boolean> { return (await this.arriving).switchSession(path); }
  async compact(): Promise<void> { return (await this.arriving).compact(); }
  async stats(): Promise<Stats> { return (await this.arriving).stats(); }
  async history(): Promise<EngineEvent[]> { return (await this.arriving).history(); }
  async models(): Promise<ModelInfo[]> { return (await this.arriving).models(); }
  async setModel(provider: string, id: string): Promise<void> { return (await this.arriving).setModel(provider, id); }
  async setThinking(level: string): Promise<void> { return (await this.arriving).setThinking(level); }

  async close(): Promise<void> {
    // Salir no espera a un Pi que aún no ha arrancado.
    if (this.engine) return this.engine.close();
    this.end();
  }
}
