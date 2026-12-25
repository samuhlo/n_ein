// =============================================================================
// [UI] EDITOR DE ENCARGOS
// La entrada de la sesión: enter envía (o encola si ein trabaja), ctrl+p y
// ctrl+n recorren lo ya enviado, `/` ofrece lo que se puede ejecutar y `@`
// completa un fichero del proyecto.
// =============================================================================
import { scrollBy } from "./conversation.ts";
import { openModels } from "./models.ts";
import { setMotion } from "./motion.ts";
import { openSessions } from "./navigate.ts";
import { C } from "./paint.ts";
import { band } from "./screen.ts";
import type { Key, Session } from "./session.ts";
import { Textarea } from "./textarea.ts";
import { INPUT_LIMIT } from "./ask.ts";
import { clean, oneLine, pad, truncate, width as cells, wrap } from "./text.ts";

const ROWS = 6, MENU_ROWS = 8, MATCHES = 50;
const FILES_FRESH_MS = 5_000;

export type OwnCommand = "new" | "model" | "compact" | "motion" | "sessions" | "quit";
type MenuItem = { label: string; note: string };
type Menu = { kind: "slash" | "file"; items: MenuItem[]; cursor: number; query: string };

// Tienen aquí su propio panel, o su sitio es el carril: ofrecerlos dos veces confunde.
const HIDDEN = new Set(["clear", "modelos", "nein:models", "nein:comandos", "nein:contexto", "todo"]);

export function ownCommands(s: Session): { label: string; note: string; own: OwnCommand }[] {
  const w = s.w;
  return [
    { label: `/${w.cmdNew}`, note: w.cmdNewNote, own: "new" },
    { label: "/clear", note: w.cmdNewNote, own: "new" },
    { label: `/${w.cmdModel}`, note: w.cmdModelNote, own: "model" },
    { label: `/${w.cmdCompact}`, note: w.cmdCompactNote, own: "compact" },
    { label: `/${w.cmdMotion}`, note: w.cmdMotionNote, own: "motion" },
    { label: `/${w.cmdSessions}`, note: w.cmdSessionsNote, own: "sessions" },
    { label: `/${w.cmdQuit}`, note: w.cmdQuitNote, own: "quit" },
  ];
}

/** Los comandos, skills y plantillas de Pi que se ofrecen aquí. */
export const piCommands = (s: Session): MenuItem[] =>
  s.commands.filter((command) => !HIDDEN.has(command.name)).map((command) => ({ label: `/${command.name}`, note: command.description }));

export function runOwn(s: Session, own: OwnCommand): void {
  switch (own) {
    case "quit": return s.quit();
    case "model": return openModels(s);
    case "motion": return setMotion(s, "");
    // El resultado, también si falla, llega como evento.
    case "compact": return s.run(() => s.engine.compact().catch(() => {}));
  }
  if (s.working) return s.say("warning", s.w.busyFirst);
  if (own === "sessions") openSessions(s);
  else s.fresh();
}

function subsequence(text: string, query: string): boolean {
  let at = 0;
  for (const char of text) if (char === query[at]) at++;
  return at >= query.length;
}

// Por cercanía: el nombre empieza por lo escrito, lo contiene, lo contiene la ruta, o sus letras aparecen en orden.
function matchFiles(files: string[], wanted: string): string[] {
  const query = wanted.toLowerCase();
  const ranks: string[][] = [[], [], [], []];
  for (const path of files) {
    const lower = path.toLowerCase(), base = lower.split("/").at(-1) ?? "";
    const rank = base.startsWith(query) ? 0 : base.includes(query) ? 1 : lower.includes(query) ? 2 : subsequence(lower, query) ? 3 : -1;
    ranks[rank]?.push(path);
  }
  return ranks.flat().slice(0, MATCHES);
}

export class Editor {
  menu: Menu | undefined;
  private readonly area = new Textarea(ROWS, INPUT_LIMIT);
  private readonly history: string[] = [];
  /** Por dónde va quien recorre lo enviado, y lo que escribía antes de empezar. */
  private recall = 0;
  private draft = "";
  /** El texto con el que se cerró la lista: no vuelve a salir hasta que cambie. */
  private dismissed: string | undefined;
  private files: { list: string[]; at: number } | undefined;

  get value(): string { return this.area.value; }

  /** Pone un texto en la entrada, sin lista. */
  replace(text: string): void {
    this.area.set(clean(text));
    this.menu = undefined;
    this.dismissed = this.value;
  }

  /** Añade una cita al final del borrador, en su propia línea. */
  quote(text: string): void {
    this.area.toEnd();
    this.area.insert(`${this.value && !this.value.endsWith("\n") ? "\n" : ""}${text}\n`);
  }

  /** Guarda el borrador en el historial y vacía la entrada; dice si había algo. */
  shelve(): boolean {
    const draft = this.value.trim();
    if (!draft) return false;
    this.remember(draft);
    this.clear();
    return true;
  }

  private clear(): void {
    this.area.set("");
    this.menu = undefined;
    this.dismissed = undefined;
  }

  private remember(prompt: string): void {
    if (this.history.at(-1) !== prompt) this.history.push(prompt);
    this.recall = this.history.length;
    this.draft = "";
  }

  // ---------------------------------------------------------------------------
  // TECLAS
  // ---------------------------------------------------------------------------

  key(s: Session, key: Key): void {
    if (this.menu && this.menuKey(s, this.menu, key.name)) return;
    switch (key.name) {
      case "?":
        // Con la entrada vacía es la ayuda; con algo escrito, una letra más.
        if (this.value === "") return s.openHelp();
        break;
      case "esc": return this.interrupt(s);
      case "enter": return this.submit(s);
      case "ctrl+p": case "ctrl+n":
        this.walk(key.name === "ctrl+p" ? -1 : 1);
        this.look(s);
        return;
      case "up":
        if (this.area.edges.first) return scrollBy(s, 1);
        break;
      case "down":
        if (this.area.edges.last) return scrollBy(s, -1);
        break;
    }
    if (this.area.key(key.name, clean(key.text))) this.look(s);
  }

  paste(s: Session, text: string): void {
    this.area.insert(clean(text.replaceAll("\r\n", "\n").replaceAll("\r", "\n")));
    this.look(s);
  }

  // Lo que se estaba escribiendo espera al volver abajo.
  private walk(step: number): void {
    const next = this.recall + step;
    if (next < 0 || next > this.history.length) return;
    if (this.recall === this.history.length) this.draft = this.value;
    this.recall = next;
    this.area.set(this.history[next] ?? this.draft);
  }

  /** Devuelve a la entrada lo que no llegó a enviarse, delante de lo que haya. */
  takeBack(prompts: string[]): void {
    if (prompts.length > 0) this.area.set([...prompts, this.value].filter(Boolean).join("\n"));
  }

  private interrupt(s: Session): void {
    this.takeBack(s.early.splice(0));
    if (!s.working || s.stopping) return;
    s.stopping = true;
    s.run(async () => {
      // Lo que espera en la cola vuelve al editor: si no, Pi lo entregaría tras el corte.
      const queued = await s.engine.unqueue();
      if (queued.length > 0) {
        this.takeBack(queued);
        s.sent = [];
        s.changed();
      }
      await s.engine.abort();
    });
  }

  /** Un comando propio se ejecuta aquí; lo demás va a Pi, como encargo o a la cola del turno. */
  submit(s: Session): void {
    const prompt = this.value.trim();
    if (!prompt) return;
    this.clear();
    const own = ownCommands(s).find((command) => command.label === prompt)?.own;
    if (own) return runOwn(s, own);
    const motion = `/${s.w.cmdMotion} `;
    if (prompt.startsWith(motion)) return setMotion(s, prompt.slice(motion.length).trim());
    // Quien pide el panel de modelos de Pi por su nombre llega al de aquí.
    if (prompt === "/nein:models") return runOwn(s, "model");
    this.remember(prompt);
    s.scroll = 0;
    s.send(prompt);
  }

  // ---------------------------------------------------------------------------
  // LISTAS QUE COMPLETAN
  // ---------------------------------------------------------------------------

  // Ver si lo escrito pide una lista. Solo la de ficheros espera al disco, y la primera vez.
  private look(s: Session): void {
    if (this.word().startsWith("@") && !this.fresh(s)) s.run(() => this.refresh(s));
    else this.offer(s);
  }

  private fresh(s: Session): boolean {
    return this.files !== undefined && s.now - this.files.at <= FILES_FRESH_MS;
  }

  async refresh(s: Session): Promise<void> {
    if (this.word().startsWith("@") && !this.fresh(s)) this.files = { list: await s.options.files(), at: s.now };
    this.offer(s);
  }

  // Lo escrito desde el último espacio hasta el cursor.
  private word(): string {
    return /[^ \t]*$/.exec(this.area.before)?.[0] ?? "";
  }

  private offer(s: Session): void {
    const value = this.value;
    if (value === this.dismissed) { this.menu = undefined; return; }
    this.dismissed = undefined;
    const word = this.word();
    let next: Omit<Menu, "cursor"> | undefined;
    if (value.startsWith("/") && !/[ \n]/.test(value)) {
      const query = value.slice(1).toLowerCase();
      const items = [...ownCommands(s), ...piCommands(s)].filter((item) => item.label.slice(1).toLowerCase().includes(query));
      next = { kind: "slash", query: value, items };
    } else if (word.startsWith("@")) {
      next = { kind: "file", query: word, items: matchFiles(this.files?.list ?? [], word.slice(1)).map((label) => ({ label, note: "" })) };
    }
    // El cursor se conserva mientras no cambia lo que se busca.
    const cursor = this.menu && this.menu.query === next?.query ? Math.min(this.menu.cursor, next.items.length - 1) : 0;
    this.menu = next && next.items.length > 0 ? { ...next, cursor } : undefined;
  }

  private menuKey(s: Session, menu: Menu, name: string): boolean {
    const chosen = menu.items[menu.cursor];
    switch (name) {
      case "up": case "ctrl+p": menu.cursor = Math.max(0, menu.cursor - 1); return true;
      case "down": case "ctrl+n": menu.cursor = Math.min(menu.items.length - 1, menu.cursor + 1); return true;
      case "esc": this.dismissed = this.value; this.menu = undefined; return true;
      case "tab": case "enter": break;
      default: return false;
    }
    if (!chosen) return true;
    if (menu.kind === "file") {
      this.area.replaceBefore([...this.word()].length, `@${chosen.label} `);
      this.offer(s);
    } else if (name === "tab") {
      this.area.set(`${chosen.label} `);
      this.offer(s);
    } else {
      this.area.set(chosen.label);
      this.submit(s);
    }
    return true;
  }

  // ---------------------------------------------------------------------------
  // PINTURA
  // ---------------------------------------------------------------------------

  /** La entrada en líneas; con el foco en otra parte queda apagada. */
  lines(s: Session, width: number): string[] {
    const p = s.p;
    this.area.resize(width - 2);
    // Con ein trabajando la marca cede el acento: lo vivo es el recibo en marcha y la pala.
    const mark = p.fg(!s.editing ? C.structure : s.working ? C.concrete : C.yellow, "▸");
    const empty = s.working ? s.w.redirect : s.entries.length === 0 ? s.w.invite : "";
    if (this.value === "") return [empty ? `${mark} ${p.fg(C.faint, (wrap(empty, width - 2)[0] ?? "").trimEnd())}` : mark];
    const { rows, top } = this.area.view();
    // La marca es de la primera fila del texto: si queda fuera por arriba, no se ve.
    return rows.map((row, index) =>
      `${top + index === 0 ? mark : " "} ${p.fg(s.editing ? C.concrete : C.faint, row.replace(/ +$/, ""))}`.replace(/ +$/, ""));
  }

  /** Dónde va el cursor de la terminal dentro de esas líneas. */
  cursor(width: number): { row: number; column: number } {
    this.area.resize(width - 2);
    const { cursor } = this.area.view();
    return { row: cursor.row, column: cursor.column + 2 };
  }

  menuLines(s: Session, width: number, room: number): string[] {
    const menu = this.menu;
    if (!menu) return [];
    const p = s.p;
    const labels = Math.min(Math.max(...menu.items.map((item) => cells(item.label))), Math.max(8, Math.floor(width / 2)));
    const rows = Math.max(1, Math.min(room, MENU_ROWS));
    const start = Math.min(Math.max(0, menu.cursor - Math.floor(rows / 2)), Math.max(0, menu.items.length - rows));
    return menu.items.slice(start, start + rows).map((item, offset) => {
      const label = item.note ? pad(item.label, labels) : truncate(item.label, labels);
      const note = item.note ? `  ${truncate(oneLine(item.note), Math.max(0, width - 2 - labels - 2))}` : "";
      if (start + offset !== menu.cursor) return `  ${p.fg(C.muted, label)}${p.fg(C.faint, note)}`;
      return band(s, `${p.fg(C.yellow, "▸")} ${p.bold(p.fg(C.concrete, label))}${p.fg(C.faint, note)}`, width);
    });
  }
}
