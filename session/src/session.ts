// =============================================================================
// [CORE] ESTADO DE LA SESIÓN
// La conversación es una lista de entradas (lo que escribe el usuario, texto y
// razonamiento, recibos y avisos) que crece con los eventos del motor. Aquí
// viven el estado, los eventos y las teclas de toda la sesión; cada vista y
// cada pregunta pinta y atiende lo suyo en su módulo. Nada de esto toca la
// terminal: entra un evento o una tecla y sale una pantalla.
// =============================================================================
import { str } from "../../pi-package/claude-plugin/hooks/receipt-core.ts";
import { activityOf } from "../../pi-package/claude-plugin/hooks/activity-core.ts";
import { stepOf } from "../../pi-package/extensions/ask-core.ts";
import { MODE_STATUS } from "../../pi-package/extensions/permission-words.ts";
import { askLayer, dropAsk, expireAsks, openAsk, type Ask } from "./ask.ts";
import { changesLayer, loadDiff, openChanges } from "./changes.ts";
import {
  anchored, body, foldRun, jumpTurn, maxScroll, reveal, room, scrollBy, spreadRun, stops, total, WHEEL_LINES, type Painted,
} from "./conversation.ts";
import type { DiffRow } from "./difftext.ts";
import { Editor } from "./editor.ts";
import type { Args, Command, Engine, EngineEvent, Stats } from "./engine.ts";
import { modelsLayer, type ModelsView } from "./models.ts";
import { claudeCommand } from "./external.ts";
import { advance, animate, easeRail, SETTLE_MS, TURN_MS, type Motion, type Toast } from "./motion.ts";
import { helpLayer, openPalette, pickerLayer, type Picker } from "./navigate.ts";
import type { Painter } from "./paint.ts";
import { placesOf } from "./project.ts";
import { RAIL_FROM, railWheel, toggleTasks, type Job, type Survey } from "./rail.ts";
import { searchLayer, type Search } from "./search.ts";
import { codeOf, copyable, dragTo, press, release, type Marking } from "./select.ts";
import { changesShown, toggleSteps, type Shown } from "./steps.ts";
import { clean, oneLine } from "./text.ts";
import { wordsFor, type Words } from "./words.ts";

export type Key = { name: string; text: string };
export type Level = "info" | "warning" | "error";

export type Entry = {
  kind: "user" | "text" | "thinking" | "tool" | "note" | "close";
  text: string;
  /** Texto y razonamiento: a qué mensaje y bloque pertenecen, para completarlos por trozos. */
  message: number;
  block: number;
  id: string;
  tool: string;
  args: Args;
  details: Args;
  done: boolean;
  failed: boolean;
  ran: boolean;
  output: string;
  /** Enseña la salida del recibo, y `spread` abre la racha de recibos que este encabeza. */
  open: boolean;
  spread: boolean;
  began: number;
  lasted: number;
  /** Cuándo terminó la herramienta en esta sesión; cero en un recibo reanudado, que no se anima. */
  ended: number;
  /** Cuánto del texto que llega se ha enseñado ya. */
  seen: number;
  /** Cambia con cada modificación: invalida las líneas ya pintadas. */
  rev: number;
  level: Level;
  /** Cierre de turno: segundos, herramientas y contexto, que llega con la medida siguiente. */
  took: number;
  used: number;
  context: number;
  pending: boolean;
};

const EMPTY: Omit<Entry, "kind"> = {
  text: "", message: -1, block: -1, id: "", tool: "", args: {}, details: {}, done: false, failed: false, ran: false, output: "",
  open: false, spread: false, began: 0, lasted: 0, ended: 0, seen: 0, rev: 0, level: "info", took: 0, used: 0, context: -1, pending: false,
};

export type Phase = "idle" | "thinking" | "writing" | "running" | "retrying";
export type SavedSession = { id: string; path: string; last: string; when: Date };

/** Una capa se queda con las teclas y pinta lo que va bajo la conversación. */
export type Layer = {
  key(s: Session, key: Key): void;
  paste(s: Session, text: string): void;
  /** Un paso de rueda: hacia arriba (-1) o hacia abajo (1). */
  wheel(s: Session, step: number): void;
  foot(s: Session, total: number, across: number, height: number): Foot;
};
/** Una vista ocupa además el sitio de la conversación. */
export type View = Layer & {
  title(s: Session): string;
  body(s: Session, total: number, rows: number): { lines: string[]; marked: number };
};
/** Las líneas de abajo y en cuál empieza el editor, que es la siguiente a la regla. */
export type Foot = { lines: string[]; offset: number };

/** Lo que la sesión pide al mundo; en las pruebas se sustituye. */
export type Options = {
  project: string;
  /** Raíz del paquete: de su runtime.json salen los modelos. Vacía, solo se elige el de la sesión. */
  packageRoot: string;
  channel: string;
  lang: string;
  motion: Motion;
  hideThinking: boolean;
  /** La sesión se abrió sobre una ya guardada: su historia llega enseguida. */
  resumed: boolean;
  mouse: boolean;
  notifications: boolean;
  /** Fichero al que va lo copiado cuando la terminal no deja pasar su portapapeles. */
  copyTo: string;
  now(): number;
  /** Mide el proyecto donde se trabaja, siguiendo las rutas visitadas a otro worktree. */
  survey(current: string, visited: string[], last?: Job): Promise<Omit<Survey, "stats">>;
  diff(root: string, change: Shown): Promise<DiffRow[]>;
  files(): Promise<string[]>;
  sessions(): Promise<SavedSession[]>;
  remember(session: string): void;
  saveHideThinking(hide: boolean): void;
  saveMotion(level: Motion): void;
  copy(text: string): void;
  notify(text: string): void;
  /** Abre el fichero en $EDITOR con la terminal cedida. */
  edit(path: string, line: number): Promise<void>;
  /** Abre otro motor sobre la sesión guardada, para cuando Pi se cae. */
  reopen?(): Promise<Engine>;
  /** La interfaz ha terminado: Pi ya está cerrado. */
  leave(): void;
};

export const NO_STATS: Stats = { session: "", model: "", thinking: "", contextPercent: -1, output: 0 };
export const EMPTY_SURVEY: Survey = { doc: false, path: "", closed: false, objective: "", tasks: [], changes: [], commits: [], merged: "", branch: "", root: "", worktree: "", stats: NO_STATS };

// La segunda pulsación de ctrl+c solo sale si llega antes.
const LEAVE_WINDOW_MS = 2_000;
const EDITS = new Set(["edit", "write"]);
// Apuntar algo en los documentos de trabajo no es empezar otro encargo.
const WORK_DOC = /(^|\/)docs\/work\//;
const NO_CREDENTIALS = /no credentials|api key|not logged in|log ?in required|run \/login\b/i;
const CLAUDE = "claude-bridge";
// El arreglo con que Claude Code cierra sus fallos de login. Fuera de n_ein ese comando entra en ~/.claude, que no es el hogar del puente.
const CLAUDE_LOGIN = /[.\s·]*\b(?:please )?run (?:`?claude auth login\b|\/login\b)[^]*$/i;

export class Session {
  readonly w: Words;
  width = 0;
  height = 0;
  entries: Entry[] = [];
  /** El mensaje del asistente que está llegando. */
  message = 0;
  readonly tools = new Map<string, number>();
  readonly status = new Map<string, string>();
  readonly editor: Editor;
  commands: Command[] = [];
  /** Lo que espera en Pi, lo encolado desde aquí tal como se escribió y los encargos que faltan por volver. */
  queue: string[] = [];
  sent: string[] = [];
  /** Lo enviado antes de que llegara la conversación guardada: entra detrás de ella. */
  early: string[] = [];
  echo = 0;
  rail: Survey = EMPTY_SURVEY;
  /** Lo último que se pidió, y el documento terminado que ya le cedió el sitio en el carril. */
  asked = "";
  yielded = "";
  /** Se pidió con el encargo ya terminado: si trae ediciones, es otro. */
  private anew = false;
  route: { model: string; thinking: string; job: string } | undefined;
  railHidden = false;
  /** Líneas que se ha desplazado el carril, y si sus tareas están desplegadas. */
  railTop = 0;
  tasksOpen = false;
  /** Si los pasos de CAMBIOS están abiertos, y los que van al revés que los demás. */
  stepsOpen = false;
  readonly turned = new Set<string>();
  /** Dónde trabaja el agente: la carpeta de la sesión u otro worktree del mismo repositorio. */
  workplace: string;
  /** Las rutas por las que ha pasado desde la última medida. */
  private visited: string[] = [];
  hideThinking: boolean;
  unfolded = false;
  /** Cambia al ocultar el razonamiento o desplegar todos los recibos: repinta lo ya pintado. */
  style = 0;
  models: ModelsView | undefined;
  picker: Picker | undefined;
  search: Search | undefined;
  help = false;
  helpTop = 0;
  changes = false;
  picked = 0;
  diffPath = "";
  diffCommit = "";
  diffRows: DiffRow[] = [];
  line = 0;
  asks: Ask[] = [];
  /** Líneas que quedan por debajo de lo que se ve: cero sigue el final. */
  scroll = 0;
  /** El foco en los bloques, y la entrada elegida. */
  focus = false;
  selected = 0;
  marking: Marking | undefined;
  readonly painted: Painted = { entries: new Map(), streams: new Map() };
  phase: Phase = "idle";
  since = 0;
  turnAt = 0;
  turnFailed = false;
  turnOutput = 0;
  activity = "";
  opened = 0;
  unfocused = false;
  /** Algo terminó sin que se mirase. */
  attention = false;
  motion: Motion;
  toast: Toast = { level: "info", text: "", at: 0, lasts: 0 };
  /** Hasta cuándo hay alguna transición en marcha. */
  until = 0;
  /** Cuándo se enseñó el último trozo del texto que llega. */
  revealed = 0;
  meter = { from: 0, at: 0 };
  flipped = { task: "", at: 0 };
  /** Cuándo cambió el modo de permisos; cero si sigue el de apertura. */
  modeAt = 0;
  stopping = false;
  compacting = false;
  closing = false;
  exited = false;
  reopening = false;
  /** Desde cuándo se espera una conversación guardada; cero si no se espera ninguna. */
  recovering = 0;
  /** Por qué terminó Pi sin que se le pidiera. */
  gone: string | undefined;
  loaded = false;
  private replaying = false;
  private armed = 0;
  private surveying = false;
  /** El proyecto ya se midió alguna vez. */
  private known = false;
  private stale = false;
  private readonly tasks = new Set<Promise<void>>();
  /** Quien pinta; se llama tras cada cambio. */
  changed: () => void = () => {};

  constructor(public engine: Engine, readonly options: Options, readonly p: Painter) {
    this.w = wordsFor(options.lang);
    this.hideThinking = options.hideThinking;
    this.motion = options.motion;
    this.workplace = options.project;
    this.editor = new Editor();
  }

  get now(): number { return this.options.now(); }
  get working(): boolean { return this.phase !== "idle"; }

  /** Escucha al motor y le pregunta lo que hace falta para empezar. */
  start(): void {
    const engine = this.engine;
    if (this.options.resumed) this.recovering ||= this.now;
    engine.listen((event) => { if (engine === this.engine) this.receive(event); });
    this.loadCommands();
    this.loadHistory();
    this.measure();
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.opened ||= this.now;
    this.changed();
  }

  // ---------------------------------------------------------------------------
  // LO QUE TARDA
  // ---------------------------------------------------------------------------

  /** Lanza algo que espera a Pi o al disco; si falla, se dice en la conversación. */
  run(work: () => Promise<void>): void {
    const task = work().catch((error: unknown) => {
      if (!this.closing && this.gone === undefined) this.note("error", clean(error instanceof Error ? error.message : String(error)));
    }).finally(() => { this.tasks.delete(task); this.changed(); });
    this.tasks.add(task);
  }

  /** Se cumple cuando no queda nada lanzado. */
  async idle(): Promise<void> {
    while (this.tasks.size > 0) await Promise.all(this.tasks);
  }

  loadCommands(): void {
    this.run(async () => {
      this.commands = await this.engine.commands();
      await this.editor.refresh(this);
    });
  }

  private loadHistory(): void {
    this.run(async () => {
      const events = await this.engine.history().catch(() => []);
      this.loaded = true;
      if (events.length > 0) this.replay(events);
      this.recovered();
    });
  }

  /** Ya no se espera ninguna conversación: lo enviado entretanto entra en la que haya. */
  recovered(): void {
    this.recovering = 0;
    // GUARD -> En una sesión que se cierra o ya cayó no se abre un turno.
    if (!this.closing && this.gone === undefined) for (const prompt of this.early.splice(0)) this.send(prompt);
  }

  /** Vuelve a medir el carril; si ya hay una medida en marcha, se repite al terminar. */
  measure(): void {
    if (this.surveying) { this.stale = true; return; }
    this.surveying = true;
    this.run(async () => {
      const engine = this.engine;
      try {
        const visited = this.visited.splice(0);
        const measured = engine.stats().catch(() => NO_STATS);
        const found = await this.options.survey(this.workplace, visited, this.rail);
        // Al abrir, el proyecto se enseña sin esperar a que Pi arranque.
        if (!this.known && engine === this.engine) { this.rail = { ...found, stats: this.rail.stats }; this.changed(); }
        this.known = true;
        const stats = await measured;
        // Tras reabrir, lo que midió el motor anterior ya no cuenta.
        if (engine !== this.engine) return;
        this.workplace = found.root || this.options.project;
        this.surveyed({ ...found, stats });
      } finally {
        this.surveying = false;
        if (this.stale) { this.stale = false; this.measure(); }
      }
    });
  }

  surveyed(found: Survey): void {
    const old = this.rail;
    this.rail = found;
    // Con un encargo abierto, lo pedido es parte de él.
    if (!found.closed) { this.yielded = ""; this.anew = false; }
    if (found.stats.session) this.options.remember(found.stats.session);
    easeRail(this, old);
    if (!this.stale) this.closeWith(found.stats.contextPercent);
    if (!this.changes) return;
    // La lista pudo cambiar: se sigue en el mismo fichero si sigue ahí, y su diff se recarga.
    const list = changesShown(this), exact = list.findIndex(({ path, commit }) => path === this.diffPath && commit === this.diffCommit);
    const same = exact >= 0 ? exact : list.findIndex(({ path }) => path === this.diffPath);
    this.picked = same >= 0 ? same : Math.min(this.picked, Math.max(0, list.length - 1));
    if (list.length === 0) this.changes = false;
    else loadDiff(this);
  }

  // ---------------------------------------------------------------------------
  // EVENTOS DEL MOTOR
  // ---------------------------------------------------------------------------

  receive(event: EngineEvent): void {
    this.steady(() => this.apply(event));
    this.changed();
  }

  /** Quien lee más arriba no se mueve cuando llega algo nuevo o el texto ocupa otra línea. */
  steady(change: () => void): void {
    if (this.scroll === 0) return change();
    const before = body(this, total(this)).lines.length;
    change();
    if (this.scroll > 0) this.scroll = Math.max(0, this.scroll + body(this, total(this)).lines.length - before);
  }

  private replay(events: EngineEvent[]): void {
    // La historia se pinta ya asentada: nada de lo que trae acaba de ocurrir.
    this.replaying = true;
    for (const event of events) this.apply(event);
    this.replaying = false;
    this.rest();
    this.echo = 0;
    this.sent = [];
    this.scroll = 0;
    this.measure();
  }

  private add(kind: Entry["kind"], fields: Partial<Entry>): Entry {
    const entry: Entry = { ...EMPTY, ...fields, kind };
    this.entries.push(entry);
    return entry;
  }

  /** Apunta la última petición; un comando de la sesión no lo es, una skill sí. */
  private heed(text: string): void {
    if (/^\/(?!skill:)/.test(text)) return;
    this.asked = oneLine(clean(text));
    this.anew = !this.replaying && (!this.known || this.rail.closed);
  }

  note(level: Level, text: string): void {
    this.add("note", { level, text });
  }

  /** La entrada del bloque que llega, nueva si es su primer trozo. */
  private piece(kind: "text" | "thinking", block: number): Entry {
    for (let index = this.entries.length - 1; index >= 0; index--) {
      const entry = this.entries[index]!;
      if (entry.kind === "user") break;
      if ((entry.kind === "text" || entry.kind === "thinking") && entry.message === this.message && entry.block === block) {
        entry.kind = kind;
        entry.rev++;
        return entry;
      }
    }
    return this.add(kind, { message: this.message, block });
  }

  apply(event: EngineEvent): void {
    switch (event.type) {
      case "user":
        // El encargo propio ya está en pantalla; lo de la cola entra ahora, tal como se escribió.
        if (this.echo > 0) { this.echo--; break; }
        this.heed(this.add("user", { text: this.sent.shift() ?? event.text }).text);
        break;
      case "route":
        this.route = { model: event.model, thinking: event.thinking, job: event.job };
        break;
      case "queue":
        this.queue = [...event.steering, ...event.followUp];
        break;
      case "text":
        this.piece("text", event.block).text += event.text;
        if (this.working) this.phase = "writing";
        break;
      case "thinking":
        this.piece("thinking", event.block).text += event.text;
        break;
      case "message":
        this.finishMessage(event);
        break;
      case "retrying": {
        // El fallo que se reintenta ya está dicho: su aviso de error cede el sitio.
        const said = this.w.retry(event.attempt, event.max, this.w.seconds(Math.floor(event.delay / 1_000 + 0.5)), event.error);
        const last = this.entries.at(-1);
        if (last?.kind === "note" && last.level === "error" && last.text === event.error) {
          last.level = "info";
          last.text = said;
          last.rev++;
        } else this.note("info", said);
        if (this.working) this.phase = "retrying";
        break;
      }
      case "retried":
        if (!event.success) this.note("error", this.w.exhausted(event.error));
        break;
      case "compacting":
        this.compacting = true;
        break;
      case "compacted":
        this.compacting = false;
        if (event.error) this.note("error", this.w.compactFailed(event.error));
        else if (event.aborted) this.note("info", this.w.compactAborted);
        else this.note("info", this.w.compacted(thousands(event.before), thousands(event.after)));
        this.measure();
        break;
      case "toolStart":
        this.tools.set(event.id, this.entries.length);
        this.add("tool", { id: event.id, tool: event.name, args: event.args, began: this.now });
        this.visited.push(...placesOf(event.name, event.args, this.options.project));
        if (this.anew && this.rail.closed && EDITS.has(event.name) && !WORK_DOC.test(str(event.args.path) || str(event.args.file_path))) this.yielded = this.rail.path;
        if (this.working) { this.phase = "running"; this.activity = activityOf(event.name, event.args); }
        break;
      case "toolEnd":
        this.finishTool(event);
        break;
      case "question":
        openAsk(this, event.question);
        this.alert(this.w.alertAsks(oneLine(stepOf(event.question.title)?.question ?? event.question.title)));
        break;
      case "withdrawn":
        dropAsk(this, (ask) => ask.question.id === event.id);
        break;
      case "notice":
        this.note(event.level, event.text);
        break;
      case "status":
        // El primero no es un cambio: solo gira el que sustituye a otro.
        if (event.key === MODE_STATUS && this.status.has(event.key) && this.status.get(event.key) !== event.text) {
          this.modeAt = this.now;
          animate(this, TURN_MS);
        }
        if (event.text) this.status.set(event.key, event.text);
        else this.status.delete(event.key);
        break;
      case "settled":
        this.settle(event.aborted);
        break;
      case "exited":
        this.exit(event.error);
        break;
    }
  }

  private finishMessage(event: Extract<EngineEvent, { type: "message" }>): void {
    const failed = event.stop === "error", error = event.error ?? "", noClaude = failed && event.provider === CLAUDE && CLAUDE_LOGIN.test(error);
    // El contenido definitivo manda sobre lo acumulado; un bloque vacío no deja hueco.
    for (const block of event.blocks) {
      // RUIDO -> El puente manda ese fallo también como respuesta: se dice una vez, en el aviso.
      if (noClaude && block.text.trim() === error.trim()) this.piece("text", block.index).text = "";
      else if (block.text.trim()) this.piece(block.thinking ? "thinking" : "text", block.index).text = block.text;
    }
    this.message++;
    this.turnFailed = failed;
    if (failed) {
      const reason = (noClaude ? error.replace(CLAUDE_LOGIN, "") : error) || this.w.failed;
      this.note("error", reason);
      if (noClaude) this.note("warning", this.w.claudeLogIn(claudeCommand(this.options.packageRoot)));
      else if (NO_CREDENTIALS.test(reason)) this.note("warning", this.w.logIn);
    }
    if (this.working) this.phase = "thinking";
  }

  private finishTool(event: Extract<EngineEvent, { type: "toolEnd" }>): void {
    const receipt = this.entries[this.tools.get(event.id) ?? -1] ?? this.add("tool", { id: event.id, tool: event.name });
    this.tools.delete(event.id);
    Object.assign(receipt, { done: true, failed: event.failed ?? false, ran: event.ran, output: event.output, details: event.details ?? {} });
    if (receipt.began) receipt.lasted = this.now - receipt.began;
    if (!this.replaying) { receipt.ended = this.now; animate(this, SETTLE_MS); }
    receipt.rev++;
    if (this.working) this.phase = "thinking";
    // Una pregunta que era de esta herramienta ya no espera respuesta.
    dropAsk(this, (ask) => ask.tool === event.id);
    // La herramienta puede haber tocado el árbol o el documento de trabajo.
    if (!this.replaying) this.measure();
  }

  private settle(aborted: boolean): void {
    if (aborted) this.note("info", this.w.interrupted);
    else if (this.working && !this.turnFailed) this.closeTurn();
    this.rest();
    this.echo = 0;
    // Quien interrumpe está mirando: no hay de qué avisarle.
    if (!aborted && this.unfocused) { this.attention = true; this.alert(this.w.alertDone); }
    this.measure();
  }

  private exit(error: string | undefined): void {
    this.rest();
    this.asks = [];
    this.queue = [];
    this.compacting = false;
    this.editor.takeBack(this.early.splice(0));
    this.exited = true;
    if (this.closing) { this.options.leave(); return; }
    // Sin causa, Pi se cerró porque una extensión lo pidió: el relevo a Claude, por ejemplo.
    if (error === undefined) { this.closing = true; this.options.leave(); }
    else this.gone = error;
  }

  rest(): void {
    this.phase = "idle";
    this.stopping = false;
  }

  /** Deja la línea que cierra el turno; el contexto llega con la medida que se pide al asentarse. */
  private closeTurn(): void {
    const used = this.entries.slice(this.turnAt).filter((entry) => entry.kind === "tool").length;
    this.add("close", { took: Math.floor((this.now - this.since) / 1_000), used, pending: true });
  }

  private closeWith(percent: number): void {
    const last = this.entries.at(-1);
    if (last?.kind !== "close" || !last.pending) return;
    last.pending = false;
    if (percent >= 0) last.context = Math.floor(percent + 0.5);
    last.rev++;
  }

  // ---------------------------------------------------------------------------
  // TURNOS
  // ---------------------------------------------------------------------------

  /** Envía lo escrito: abre un turno, o espera al que hay o a la conversación que se recupera. */
  send(prompt: string): void {
    if (this.recovering) { this.early.push(prompt); return; }
    if (!this.working) return this.startTurn(prompt);
    this.sent.push(prompt);
    this.run(async () => { await this.engine.prompt(prompt, true); });
  }

  /** Abre un turno; `accepted` recibe si Pi lo aceptó. */
  startTurn(prompt: string, accepted?: (error?: unknown) => void): void {
    this.turnAt = this.entries.length;
    this.turnFailed = false;
    this.turnOutput = this.rail.stats.output;
    this.heed(this.add("user", { text: prompt }).text);
    this.echo++;
    this.phase = "thinking";
    this.since = this.now;
    this.run(async () => {
      // Un encargo rechazado o atendido por una extensión no abre turno ni vuelve como eco.
      const drop = (): void => { this.rest(); this.echo = Math.max(0, this.echo - 1); };
      try {
        if (await this.engine.prompt(prompt) === "handled") drop();
        accepted?.();
      } catch (error) {
        this.note("error", this.w.rejected(clean(error instanceof Error ? error.message : String(error))));
        drop();
        accepted?.(error ?? new Error("rechazado"));
      }
    });
  }

  /** Deja la interfaz como recién abierta: es otra conversación. */
  reset(): void {
    this.entries = [];
    this.message = this.turnAt = this.echo = this.scroll = 0;
    this.tools.clear();
    this.painted.entries.clear();
    this.painted.streams.clear();
    this.queue = [];
    this.sent = [];
    this.asked = this.yielded = "";
    this.anew = false;
    this.asks = [];
    this.route = undefined;
    this.workplace = this.options.project;
    this.visited = [];
    this.focus = this.changes = this.help = false;
    this.models = this.picker = this.search = this.marking = undefined;
  }

  /** Pinta desde su historia la conversación que el motor tiene ahora abierta. */
  reload(): void {
    this.reset();
    this.loaded = false;
    this.options.resumed = true;
    this.loadCommands();
    this.loadHistory();
    this.measure();
  }

  // ---------------------------------------------------------------------------
  // CAPAS
  // ---------------------------------------------------------------------------

  /** La vista abierta. Sigue abierta, tapada, mientras se contesta una pregunta. */
  get view(): View | undefined {
    if (this.models) return modelsLayer;
    if (this.picker) return pickerLayer;
    if (this.help) return helpLayer;
    return this.changes ? changesLayer : undefined;
  }

  /** La capa que recibe las teclas; sin ninguna, son de la sesión. */
  get top(): Layer | undefined {
    if (this.asks.length > 0) return askLayer;
    return this.search ? searchLayer : this.view;
  }

  get asking(): boolean { return this.asks.length > 0 && !this.closing && this.gone === undefined; }
  get editing(): boolean { return !this.top && !this.focus && !this.closing && this.gone === undefined; }

  // ---------------------------------------------------------------------------
  // TECLAS, PEGADO Y RATÓN
  // ---------------------------------------------------------------------------

  key(key: Key): void {
    // Una tecla a medio arrastre abandona la selección.
    this.marking = undefined;
    this.dispatch(key);
    this.changed();
  }

  private dispatch(key: Key): void {
    if (this.gone !== undefined) {
      if (key.name === "r" && this.options.reopen && !this.reopening) this.reopen();
      else if (!this.reopening) this.options.leave();
      return;
    }
    if (key.name === "ctrl+c") return this.leave();
    if (key.name === "ctrl+d" && this.editor.value === "") return this.quit();
    if (this.closing) return;
    const layer = this.top;
    if (layer) return layer.key(this, key);
    if (this.scrollKey(key.name) || this.sessionKey(key.name)) return;
    if (this.focus) this.focusKey(key.name);
    else this.editor.key(this, key);
  }

  /** Las teclas que valen en toda la sesión. Dice si la tecla era una de ellas. */
  sessionKey(name: string): boolean {
    switch (name) {
      case "alt+k": openPalette(this); return true;
      case "alt+t": toggleTasks(this, true); return true;
      case "alt+c": toggleSteps(this); return true;
      case "ctrl+f":
        // Se busca en la conversación: con una vista delante no hay conversación que marcar.
        if (!this.view) { this.search = { query: "", hits: [], at: 0 }; this.focus = false; }
        return true;
      case "f1": this.openHelp(); return true;
      // También con ein trabajando: el modo nuevo vale desde su próxima acción.
      case "alt+p": this.run(async () => { await this.engine.prompt("/permisos"); }); return true;
      case "shift+tab": this.run(async () => { await this.engine.prompt("/permisos siguiente"); }); return true;
      case "ctrl+b":
        if (this.width >= RAIL_FROM) {
          this.railHidden = !this.railHidden;
          if (!this.railHidden) this.measure();
        }
        return true;
      case "ctrl+t":
        this.hideThinking = !this.hideThinking;
        this.restyle();
        this.options.saveHideThinking(this.hideThinking);
        return true;
      case "ctrl+o":
        this.unfolded = !this.unfolded;
        this.restyle();
        return true;
      case "tab":
        // Con una lista abierta bajo el editor, tab es suyo: completa lo elegido.
        if (this.editor.menu && !this.focus && !this.changes) return false;
        this.turnFocus();
        return true;
    }
    return false;
  }

  openHelp(): void {
    this.help = true;
    this.helpTop = 0;
  }

  private restyle(): void {
    this.style++;
    this.scroll = Math.min(this.scroll, maxScroll(this));
  }

  // El foco da la vuelta: editor, bloques, cambios y otra vez el editor.
  private turnFocus(): void {
    const last = stops(this).at(-1);
    if (this.changes) this.changes = false;
    else if (!this.focus && last !== undefined) {
      this.focus = true;
      this.selected = last;
      reveal(this);
    } else if (changesShown(this).length > 0) openChanges(this);
    else this.focus = false;
  }

  private focusKey(name: string): void {
    const list = stops(this);
    if (list.length === 0) { this.focus = false; return; }
    this.selected = anchored(this);
    const at = Math.max(0, list.indexOf(this.selected));
    const entry = this.entries[this.selected]!;
    const go = (to: number): void => { this.selected = list[Math.max(0, Math.min(to, list.length - 1))]!; reveal(this); };
    switch (name) {
      case "esc": this.focus = false; break;
      case "j": case "down": go(at + 1); break;
      case "k": case "up": go(at - 1); break;
      case "g": go(0); break;
      case "G": go(list.length - 1); break;
      case "?": this.openHelp(); break;
      case "[": jumpTurn(this, -1); break;
      case "]": jumpTurn(this, 1); break;
      case "y": this.yank(copyable(this, this.selected), this.w.nothingToCopy); break;
      case "c": this.yank(codeOf(entry.text), this.w.noCode); break;
      case "enter":
        if (entry.kind === "tool") { this.unfold(this.selected); reveal(this); }
        break;
      case "left": case "h": {
        const head = foldRun(this, this.selected);
        if (head !== undefined) { this.selected = head; reveal(this); }
        break;
      }
    }
  }

  /** Una racha plegada se abre; un recibo suelto enseña o guarda su salida. */
  unfold(index: number): void {
    if (spreadRun(this, index)) return;
    const receipt = this.entries[index]!;
    receipt.open = !receipt.open;
    receipt.rev++;
  }

  /** Las teclas que desplazan la conversación. Dice si la tecla era una de ellas. */
  scrollKey(name: string): boolean {
    const half = (): number => Math.max(1, Math.floor(room(this) / 2));
    switch (name) {
      case "pgup": scrollBy(this, half()); break;
      case "pgdown": scrollBy(this, -half()); break;
      // Para teclados sin re pág: las flechas solas son del editor.
      case "shift+up": case "alt+up": scrollBy(this, WHEEL_LINES); break;
      case "shift+down": case "alt+down": scrollBy(this, -WHEEL_LINES); break;
      case "end": this.scroll = 0; break;
      case "home": this.scroll = maxScroll(this); break;
      case "ctrl+up": jumpTurn(this, -1); break;
      case "ctrl+down": jumpTurn(this, 1); break;
      default: return false;
    }
    return true;
  }

  paste(text: string): void {
    if (this.top) this.top.paste(this, text);
    else if (this.editing) this.editor.paste(this, text);
    this.changed();
  }

  wheel(x: number, step: number): void {
    // Sobre el carril la rueda es suya si tiene algo que desplazar.
    if (this.gone === undefined && !this.closing && !railWheel(this, x, step)) {
      if (this.top) this.top.wheel(this, step);
      else scrollBy(this, -step * WHEEL_LINES);
    }
    this.changed();
  }

  mouse(action: "press" | "drag" | "release", x: number, y: number): void {
    if (action === "press") press(this, x, y);
    else if (action === "drag") dragTo(this, x, y);
    else release(this, x, y);
    this.changed();
  }

  /** La terminal avisa de si la interfaz tiene el foco. */
  focused(on: boolean): void {
    this.unfocused = !on;
    if (on) this.attention = false;
    this.changed();
  }

  // ---------------------------------------------------------------------------
  // AVISOS Y COPIAR
  // ---------------------------------------------------------------------------

  /** Deja un aviso pasajero; el anterior cede el sitio. */
  say(level: Level, text: string, lasts = 4_000): void {
    this.toast = { level, text, at: this.now, lasts };
  }

  /** Avisa por la terminal de algo que pide volver, si la interfaz no tiene el foco. */
  private alert(what: string): void {
    if (this.unfocused && this.options.notifications && !this.replaying) this.options.notify(`${this.name}: ${what}`);
  }

  get name(): string {
    return `n_ein · ${clean(this.options.project.replace(/\/+$/, "").split("/").at(-1) ?? "")}`;
  }

  /** El título de la pestaña: trabaja (`▸`), pregunta (`?`), terminó sin que se mirase (`✓`) o se cayó (`×`). */
  get title(): string {
    if (this.gone !== undefined) return `× ${this.name}`;
    if (this.asking) return `? ${this.name}`;
    if (this.working) return `▸ ${this.name} · ${this.doing}`;
    return this.attention ? `✓ ${this.name}` : this.name;
  }

  /** Lo que hace ein ahora, en una palabra. */
  get doing(): string {
    return { idle: "", thinking: this.w.thinking, writing: this.w.writing, running: this.activity, retrying: this.w.retrying }[this.phase];
  }

  /** Copia un texto y lo dice; con nada que copiar dice eso. */
  yank(text: string, nothing: string): void {
    if (!text) return this.say("warning", nothing);
    const lines = text.split("\n").length;
    this.say("info", this.options.copyTo ? this.w.copiedTo(this.options.copyTo, lines) : this.w.copied(lines));
    this.options.copy(text);
  }

  // ---------------------------------------------------------------------------
  // SALIR Y VOLVER
  // ---------------------------------------------------------------------------

  // ctrl+c no sale a la primera: con algo escrito lo guarda y vacía la entrada; sin nada, avisa.
  private leave(): void {
    if (this.closing || this.exited) return this.quit();
    if (this.editor.shelve()) { this.say("info", this.w.draftKept); return; }
    if (this.armed && this.now - this.armed < LEAVE_WINDOW_MS) return this.quit();
    this.armed = this.now;
    this.say("warning", this.w.leaveAgain, LEAVE_WINDOW_MS);
  }

  /** Cierra el motor y espera su salida: la interfaz no se va dejando a Pi detrás. */
  quit(): void {
    if (this.exited) return this.options.leave();
    if (this.closing) return;
    this.closing = true;
    this.run(() => this.engine.close());
  }

  private reopen(): void {
    this.reopening = true;
    this.recovering = this.now;
    this.run(async () => {
      try {
        // La sesión vuelve tal como la guardó Pi: se pinta de nuevo desde su historia.
        this.engine = await this.options.reopen!();
        this.gone = undefined;
        this.exited = false;
        this.surveying = false;
        this.reset();
        this.start();
      } catch (error) {
        this.recovering = 0;
        this.gone = clean(error instanceof Error ? error.message : String(error));
      } finally {
        this.reopening = false;
      }
    });
  }

  /** Una conversación nueva, si las extensiones lo permiten. */
  fresh(): void {
    this.run(async () => {
      if (await this.engine.newSession()) { this.reset(); this.measure(); }
      else this.say("warning", this.w.newRefused);
    });
  }

  // ---------------------------------------------------------------------------
  // RELOJ
  // ---------------------------------------------------------------------------

  tick(): void {
    this.steady(() => advance(this));
    expireAsks(this);
    this.changed();
  }
}

/** Abrevia una cuenta de tokens: 150000 es «150k». */
function thousands(count: number): string {
  return count < 1_000 ? String(count) : `${Math.floor(count / 1_000)}k`;
}
