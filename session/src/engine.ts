// =============================================================================
// [CORE] MOTOR DE LA SESIÓN
// La interfaz pinta y recoge teclas; el motor lleva el bucle, las sesiones, los
// modelos y las herramientas. Entre ambos solo cruzan órdenes y eventos: la
// demo y las pruebas son otro motor, y la interfaz no lo nota. Todo el texto de
// los eventos llega ya limpio de secuencias de control.
// =============================================================================

/** `started` abre un turno, `queued` espera en el que hay y `handled` lo consumió un comando. */
export type Disposition = "started" | "queued" | "handled";
export type Command = { name: string; description: string };
export type Stats = {
  session: string;
  model: string;
  thinking: string;
  /** Negativo cuando Pi aún no lo sabe, como justo después de compactar. */
  contextPercent: number;
  /** Los tokens que el modelo lleva escritos en toda la sesión. */
  output: number;
};
export type ModelInfo = { provider: string; id: string; name: string; context: number; levels: string[] };
export type Args = Record<string, unknown>;
export type Block = { index: number; thinking: boolean; text: string };
export type Method = "confirm" | "select" | "input" | "editor";
export type Question = {
  id: string;
  method: Method;
  title: string;
  message?: string;
  options?: string[];
  placeholder?: string;
  prefill?: string;
  /** Milisegundos hasta que se da por cancelada; sin él, espera. */
  timeout?: number;
};
/** Sin valor cancela: es lo seguro. */
export type Answer = { confirmed: boolean } | { value: string } | undefined;

export type EngineEvent =
  | { type: "user"; text: string }
  | { type: "route"; model: string; thinking: string; job: string }
  | { type: "queue"; steering: string[]; followUp: string[] }
  | { type: "text"; block: number; text: string }
  | { type: "thinking"; block: number; text: string }
  | { type: "message"; blocks: Block[]; stop: string; error?: string; /** Quién respondió, tal como lo llama Pi. */ provider?: string }
  | { type: "toolStart"; id: string; name: string; args: Args }
  | { type: "toolEnd"; id: string; name: string; output: string; details?: Args; failed?: boolean; ran: boolean }
  | { type: "question"; question: Question }
  /** La pregunta ya no espera respuesta. */
  | { type: "withdrawn"; id: string }
  | { type: "notice"; level: "info" | "warning" | "error"; text: string }
  | { type: "status"; key: string; text: string }
  | { type: "retrying"; attempt: number; max: number; delay: number; error: string }
  | { type: "retried"; success: boolean; error: string }
  | { type: "compacting" }
  | { type: "compacted"; aborted: boolean; error: string; before: number; after: number }
  | { type: "settled"; aborted: boolean }
  | { type: "exited"; error?: string };

export interface Engine {
  /** Quién recibe los eventos; el motor guarda los que lleguen antes de que haya alguien. */
  listen(listener: (event: EngineEvent) => void): void;
  /** Envía un encargo; con un turno en marcha, lo encola. Falla si Pi no lo acepta. */
  prompt(text: string, steer?: boolean): Promise<Disposition>;
  /** Retira lo que esperaba en la cola y lo devuelve. */
  unqueue(): Promise<string[]>;
  /** Interrumpe el turno; las preguntas abiertas se dan por rechazadas. */
  abort(): Promise<void>;
  answer(question: string, answer: Answer): void;
  commands(): Promise<Command[]>;
  /** Devuelven falso si una extensión lo impidió. */
  newSession(): Promise<boolean>;
  switchSession(path: string): Promise<boolean>;
  /** El resultado, también si falla, llega como evento. */
  compact(): Promise<void>;
  stats(): Promise<Stats>;
  /** La conversación guardada, como los eventos que la habrían contado. */
  history(): Promise<EngineEvent[]>;
  models(): Promise<ModelInfo[]>;
  setModel(provider: string, id: string): Promise<void>;
  setThinking(level: string): Promise<void>;
  close(): Promise<void>;
}
