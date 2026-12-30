// =============================================================================
// [FLOW] LA SESIÓN EN ESTA TERMINAL
// Une la sesión con la terminal: pinta tras cada cambio, da cuerda al reloj
// mientras algo se mueva y presta la pantalla a $EDITOR. Se cumple `closed`
// cuando Pi ha terminado y la terminal queda libre.
// =============================================================================
import { writeFileSync } from "node:fs";
import type { Terminal } from "@earendil-works/pi-tui";
import { Display } from "./display.ts";
import type { Engine } from "./engine.ts";
import { kit } from "./kit.ts";
import { animated, frameDelay, pace } from "./motion.ts";
import { colorEnabled, painter } from "./paint.ts";
import { openEditor } from "./external.ts";
import { diffOf, filesOf, survey } from "./project.ts";
import { screen } from "./screen.ts";
import { Session, type SavedSession } from "./session.ts";
import type { Stored } from "./stored.ts";

export type AppOptions = {
  project: string;
  /** Vacía en la demo: no hay ajustes que tocar. */
  packageRoot: string;
  channel: string;
  lang: string;
  resumed: boolean;
  stored: Stored;
  sessions(): Promise<SavedSession[]>;
  reopen?(): Promise<Engine>;
  terminal?: Terminal;
};

export class App {
  readonly closed: Promise<void>;
  readonly session: Session;
  private readonly display: Display;
  private frame: ReturnType<typeof setTimeout> | undefined;
  private clock: ReturnType<typeof setTimeout> | undefined;
  private paintedAt = 0;
  private lent = false;

  constructor(engine: Engine, options: AppOptions) {
    const { project, stored } = options;
    // N_EIN_TUI_MOUSE=0 deja el ratón a la terminal y N_EIN_TUI_NOTIFY=0 calla sus avisos. N_EIN_TUI_COPY=file
    // lleva lo copiado a un fichero, para las terminales que no dejan pasar OSC 52.
    const mouse = process.env.N_EIN_TUI_MOUSE !== "0", color = colorEnabled();
    const copyTo = process.env.N_EIN_TUI_COPY === "file" ? `${(process.env.TMPDIR ?? "/tmp").replace(/\/$/, "")}/n-ein-copiado.txt` : "";
    let finish = (): void => {};
    this.closed = new Promise((resolve) => { finish = resolve; });
    this.session = new Session(engine, {
      project, packageRoot: options.packageRoot, channel: options.channel, lang: options.lang, resumed: options.resumed, ...stored.preferences,
      mouse, notifications: process.env.N_EIN_TUI_NOTIFY !== "0", copyTo, now: Date.now,
      survey, diff: diffOf, files: () => filesOf(project), sessions: options.sessions,
      remember: (id) => stored.remember(id),
      saveHideThinking: (hideThinking) => stored.prefer({ hideThinking }),
      saveMotion: (motion) => stored.prefer({ motion }),
      copy: (text) => { if (copyTo) this.session.run(async () => writeFileSync(copyTo, text.endsWith("\n") ? text : `${text}\n`, { mode: 0o600 })); else this.display.copy(text); },
      notify: (text) => this.display.notify(text),
      edit: (path, line) => this.edit(path, line),
      leave: () => { void this.stop().finally(finish); },
      ...(options.reopen ? { reopen: options.reopen } : {}),
    }, painter(color));
    this.display = new Display(options.terminal ?? new kit.ProcessTerminal(), this.session, { mouse, color });
    this.session.changed = () => this.later();
  }

  start(): void {
    this.display.start();
    this.session.start();
  }

  /** Devuelve la terminal sin esperar a Pi; llamarla dos veces no hace nada. */
  async stop(): Promise<void> {
    clearTimeout(this.frame);
    clearTimeout(this.clock);
    this.session.changed = () => {};
    await this.display.stop();
  }

  private later(): void {
    this.frame ??= setTimeout(() => {
      this.frame = undefined;
      this.paintedAt = performance.now();
      if (!this.lent) this.display.paint(screen(this.session), this.session.title);
      this.wind();
    }, frameDelay(performance.now() - this.paintedAt));
  }

  // Un solo reloj, y solo mientras algo de la pantalla cambie con el tiempo.
  private wind(): void {
    if (this.clock || !animated(this.session)) return;
    this.clock = setTimeout(() => { this.clock = undefined; this.session.tick(); }, pace(this.session));
  }

  private async edit(path: string, line: number): Promise<void> {
    this.lent = true;
    await this.display.stop();
    try { await openEditor(path, line); } finally {
      this.lent = false;
      this.display.start();
    }
  }
}
