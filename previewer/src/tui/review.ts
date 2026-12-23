// =============================================================================
// [CORE] EL REVISOR EN PANTALLA
// Estado de la navegación (vista, cursor, plegados, saltos) y las decisiones de
// quien revisa. Cada decisión guardada devuelve la vista entera, así marcas y
// contadores no se recalculan aquí. No toca ni la terminal ni el almacén.
// =============================================================================
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import type { Painter } from "../../../session/src/paint.ts";
import type { Key } from "../../../session/src/session.ts";
import { clean, cleanValue, dropLast, limitRunes, width as cells } from "../../../session/src/text.ts";
import type { Found, Progress } from "../data.ts";
import type { Verdict } from "../store.ts";
import type { CitationView, FindingView, ViewModel } from "../view-model.ts";
import { Refusal, type Applier } from "./apply.ts";
import { pageOf, short, type Item, type Page, type Tab } from "./page.ts";
import { FOOT, headerLines, STRIP_FROM_END, TAB_GAP, tabLabel } from "./screen.ts";
import { wordsFor, type Words } from "./words.ts";

/** Lo que la TUI pide al mundo; en las pruebas se sustituye. */
export type World = {
  lang: string;
  session: string;
  now(): number;
  view(run: string): Promise<ViewModel>;
  version(): Promise<string>;
  progress(run: string): Promise<Progress>;
  rate(finding: string, verdict: Verdict, reason: string): Promise<ViewModel>;
  select(finding: string, selected: boolean): Promise<ViewModel>;
  /** La sesión de la rama activa. */
  find(): Promise<Found>;
  /** Revisa la rama otra vez en segundo plano; se cumple al terminar, con el motivo si no terminó bien. */
  review?(): Promise<string>;
  /** Avisa fuera de la TUI cuando termina una revisión. */
  notify?(title: string, body: string): Promise<void>;
  /** Entrega la selección a quien pidió la revisión; no está fuera de Herdr. */
  apply?: Applier;
  copy(text: string): void;
  /** Abre el fichero en $EDITOR con la terminal cedida. */
  edit(path: string, line: number): Promise<void>;
  leave(): void;
};

export const TEXT_WIDTH = 100;
const MAX_WIDTH = 160, LEAST_WIDTH = 40;
const REASON_LIMIT = 500;
/** Lo que desplaza un paso de rueda, como en la sesión. */
const WHEEL_LINES = 3;

/** Un sitio al que `ctrl+o` vuelve: la vista, el elemento y la revisión que se veía. */
type Place = { tab: Tab; key: string; run: string };
type Target = { path: string; line: number; warn: string };

const VERDICTS: Record<string, Verdict> = { 1: "vale", 2: "descartar", 3: "investigar" };
const isYes = (name: string): boolean => name === "s" || name === "y" || name === "enter";
const messageOf = (error: unknown): string => clean(error instanceof Error ? error.message : String(error));

/** Si el archivo del árbol de trabajo ya no es el del head revisado. */
const changedSince = (repo: string, head: string, path: string): boolean => spawnSync("git", ["-C", repo, "diff", "--quiet", head, "--", path], { stdio: "ignore" }).status === 1;

const perTab = (): Record<Tab, number> => ({ tour: 0, findings: 0, changes: 0, chain: 0 });

export class Review {
  w: Words;
  view!: ViewModel;
  loaded = false;
  loadError = "";
  width = 0;
  height = 0;
  tab: Tab = "findings";
  cursor = perTab();
  scroll = perTab();
  readonly expanded = new Set<string>();
  openResolved = false;
  /** Motivos escritos antes de valorar, por hallazgo. */
  readonly drafts = new Map<string, string>();
  input: { finding: string; text: string } | undefined;
  searching = false;
  filter = "";
  help = false;
  message = "";
  messageError = false;
  /** Pregunta si se revisa otra vez, y a quién se entrega lo marcado. */
  asking = false;
  confirm = "";
  progress: Progress | undefined;
  /** Quien pinta; se llama tras cada cambio. */
  changed: () => void = () => {};
  private run = "";
  private busy = false;
  private reviewing = false;
  private folds = new Map<number, boolean>();
  private readonly nextCitation = new Map<string, number>();
  private stack: Place[] = [];
  private restore: Omit<Place, "run"> | undefined;
  private pages = new Map<Tab, { width: number; page: Page }>();
  private readonly tasks = new Set<Promise<void>>();

  constructor(readonly world: World, readonly p: Painter) { this.w = wordsFor(world.lang); }

  get now(): number { return this.world.now(); }

  // ---------------------------------------------------------------------------
  // TAREAS
  // ---------------------------------------------------------------------------

  private start(work: () => Promise<void>): void {
    const task = work().catch((error: unknown) => this.say(messageOf(error), true)).then(() => { this.tasks.delete(task); this.changed(); });
    this.tasks.add(task);
  }

  /** Espera a lo que haya en marcha; solo lo usan las pruebas. */
  async idle(): Promise<void> { while (this.tasks.size > 0) await Promise.all(this.tasks); }

  /** Pide una vista y la pone; mientras tanto no se comprueba si hay otra más nueva. */
  private load(ask: () => Promise<ViewModel>, keep: boolean, then: () => void = () => {}): void {
    this.busy = true;
    this.start(async () => {
      try { this.show(await ask(), keep); then(); }
      catch (error) { if (this.loaded) this.say(messageOf(error), true); else this.loadError = messageOf(error); }
      finally { this.busy = false; }
    });
  }

  open(): void { this.load(() => this.world.view(""), false); }
  private reload(keep = true): void { this.load(() => this.world.view(this.run), keep); }

  /** Cada pocos segundos: si otra revisión o decisión cambió la sesión, se relee. */
  tick(): void {
    if (this.busy || !this.loaded) return;
    const { latest } = this.view;
    // RUIDO -> Un fallo de esta mirada no se cuenta: la siguiente llega en unos segundos.
    if (latest?.status === "running") this.start(async () => { this.progress = cleaned(await this.world.progress(latest.id).catch(() => this.progress)); });
    // La versión cuenta revisiones y decisiones; una vista histórica también la sigue.
    this.start(async () => {
      const version = await this.world.version().catch(() => this.view.version);
      if (version !== this.view.version && !this.busy) this.reload();
    });
  }

  // ---------------------------------------------------------------------------
  // PÁGINAS, CURSOR Y DESPLAZAMIENTO
  // ---------------------------------------------------------------------------

  get tabs(): Tab[] { return ["tour", "findings", "changes", ...(this.view.chain ? ["chain" as const] : [])]; }
  get total(): number { return this.width <= 0 ? 96 : Math.max(LEAST_WIDTH, Math.min(this.width - 1, MAX_WIDTH)); }

  /** Las líneas de la página que caben entre la cabecera y el pie. */
  get room(): number { return this.height <= 0 ? 30 : Math.max(3, this.height - headerLines(this, this.total).length - FOOT); }

  page(tab: Tab = this.tab): Page {
    const width = (tab === "changes" ? this.total : Math.min(this.total, TEXT_WIDTH)) - 2;
    const known = this.pages.get(tab);
    if (known?.width === width) return known.page;
    const page = pageOf(this, tab, width);
    this.pages.set(tab, { width, page });
    return page;
  }

  private repaint(): void { this.pages.clear(); }
  get current(): Item | undefined { return this.page().items[this.cursor[this.tab]]; }
  private get finding(): FindingView | undefined { const at = this.current?.finding; return at === undefined ? undefined : this.view.findings[at]; }
  private get maxScroll(): number { return Math.max(0, this.page().lines.length - this.room); }
  fileOpen(index: number): boolean { return this.folds.get(index) ?? this.view.files[index]!.open; }

  /**
   * Trae a la ventana el elemento enfocado. Uno que cabe se enseña entero; uno más alto que la ventana
   * solo se trae si no se ve nada de él, para poder leerlo por dentro.
   */
  private ensureVisible(): void {
    const { items, lines } = this.page(), room = this.room;
    let top = this.scroll[this.tab];
    this.cursor[this.tab] = Math.max(0, Math.min(this.cursor[this.tab], items.length - 1));
    const it = this.current;
    if (it) {
      const bottom = Math.min(it.line + it.height, lines.length);
      if (bottom - it.line > room) { if (it.line >= top + room || bottom <= top) top = it.line; }
      else if (it.line < top) top = it.line;
      else if (bottom > top + room) top = bottom - room;
    }
    this.scroll[this.tab] = Math.max(0, Math.min(top, this.maxScroll));
  }

  /**
   * Desplaza la página sin pasar de sus extremos. Si el elemento enfocado sale de la ventana, el cursor
   * pasa al primero que se ve en el sentido del desplazamiento.
   */
  private scrollBy(lines: number): void {
    const { items } = this.page(), room = this.room;
    const top = this.scroll[this.tab] = Math.max(0, Math.min(this.scroll[this.tab] + lines, this.maxScroll));
    const seen = (it: Item): boolean => it.line < top + room && it.line + it.height > top;
    // BLINDAJE -> Las teclas valoran y marcan el elemento enfocado: no puede quedar fuera de lo que se ve.
    if (!this.current || seen(this.current)) return;
    const first = items.findIndex(seen), last = items.findLastIndex(seen);
    if (first < 0) return;
    // Se prefiere el que empieza (bajando) o acaba (subiendo) dentro de la ventana al que asoma cortado.
    const cutAbove = items[first]!.line < top, cutBelow = items[last]!.line + items[last]!.height > top + room;
    if (lines > 0) this.cursor[this.tab] = cutAbove && first < last ? first + 1 : first;
    else this.cursor[this.tab] = cutBelow && first < last ? last - 1 : last;
  }

  /**
   * Desplaza media ventana lo que el cursor no alcanza y dice si lo hizo: el resto de un elemento que
   * no se ve entero, y lo que la página tiene antes del primero y tras el último.
   */
  private inside(down: boolean): boolean {
    const { items, lines } = this.page(), room = this.room, top = this.scroll[this.tab], it = this.current;
    const half = Math.max(1, Math.floor(room / 2));
    if (!it) { this.scrollBy(down ? half : -half); return true; }
    // Un elemento no llega más allá del final de la página, aunque contase líneas en blanco ya recortadas.
    const bottom = Math.min(it.line + it.height, lines.length), at = this.cursor[this.tab];
    let next: number;
    if (down && bottom > top + room) next = Math.min(top + half, bottom - room);
    else if (down && at === items.length - 1 && top < this.maxScroll) next = Math.min(top + half, this.maxScroll);
    else if (!down && it.line < top) next = Math.max(it.line, top - half);
    else if (!down && at === 0 && top > 0) next = Math.max(0, top - half);
    else return false;
    this.scroll[this.tab] = next;
    return true;
  }

  private focus(key: string): boolean {
    const index = this.page().items.findIndex((it) => it.key === key);
    if (index < 0) return false;
    this.cursor[this.tab] = index;
    this.ensureVisible();
    return true;
  }

  say(message: string, isError = false): void { this.message = message; this.messageError = isError; }

  /** Pone una vista nueva conservando, si se pide, dónde estaba el cursor en cada pestaña. */
  show(view: ViewModel, keep: boolean): void {
    const kept = keep && this.loaded ? this.tabs.map((tab): [Tab, string | undefined] => [tab, this.page(tab).items[this.cursor[tab]]?.key]) : [];
    const first = !this.loaded;
    this.view = { ...cleaned(view), version: view.version };
    this.loaded = true;
    this.loadError = "";
    this.w = wordsFor(view.lang);
    this.repaint();
    if (!keep) { this.folds = new Map(); this.cursor = perTab(); this.scroll = perTab(); }
    if (first && view.findings.length === 0) this.tab = "tour";
    if (this.tab === "chain" && !view.chain) this.tab = "findings";
    const shown = this.tab;
    for (const [tab, key] of kept) {
      if (key === undefined || !this.tabs.includes(tab)) continue;
      this.tab = tab;
      if (!this.focus(key)) this.ensureVisible();
    }
    this.tab = shown;
    if (this.restore) { this.tab = this.restore.tab; this.focus(this.restore.key); this.restore = undefined; }
    this.ensureVisible();
  }

  /** El elemento siguiente o el anterior, después de enseñar lo que quedaba por ver en ese sentido: con j y k se recorre la página entera. */
  private move(delta: number): void {
    if (this.inside(delta > 0)) return;
    const before = this.cursor[this.tab], next = Math.max(0, Math.min(before + delta, this.page().items.length - 1));
    // En un extremo no hay adónde ir: la página se queda donde la dejó el desplazamiento.
    if (next === before) return;
    this.cursor[this.tab] = next;
    this.ensureVisible();
    // Al llegar a un elemento más alto que la ventana se empieza por su primera línea.
    if (this.current && this.current.height > this.room) this.scroll[this.tab] = Math.min(this.current.line, this.maxScroll);
  }

  /** Media pantalla: dentro de un elemento alto desplaza; si no, salta de elemento. */
  private halfPage(down: boolean): void {
    if (this.inside(down)) return;
    const { items } = this.page(), from = this.current?.line ?? 0, half = Math.max(1, Math.floor(this.room / 2));
    let index = this.cursor[this.tab];
    while (items[index + (down ? 1 : -1)]) {
      index += down ? 1 : -1;
      if (down ? items[index]!.line >= from + half : items[index]!.line <= from - half) break;
    }
    this.cursor[this.tab] = index;
    this.ensureVisible();
  }

  private openTab(tab: Tab): void {
    this.tab = tab;
    this.filter = "";
    this.searching = false;
    this.repaint();
    this.ensureVisible();
  }

  private remember(): void { if (this.current) this.stack.push({ tab: this.tab, key: this.current.key, run: this.run }); }

  /** Salta a un elemento de otra vista, que `ctrl+o` deshace. */
  private jump(tab: Tab, key: string, prepare: () => void): void {
    this.remember();
    this.tab = tab;
    this.filter = "";
    prepare();
    this.repaint();
    this.focus(key);
  }

  // ---------------------------------------------------------------------------
  // RATÓN Y PEGADO
  // ---------------------------------------------------------------------------

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.repaint();
    if (this.loaded) this.ensureVisible();
    this.changed();
  }

  /** Con una pregunta, un texto a medias o la ayuda delante, el ratón no contesta. */
  private get modal(): boolean { return !this.loaded || this.input !== undefined || this.asking || this.confirm !== "" || this.searching || this.help; }

  wheel(_x: number, step: number): void {
    if (this.modal) return;
    this.scrollBy(Math.sign(step) * WHEEL_LINES);
    this.changed();
  }

  /** Enfoca el elemento de la línea pulsada, o abre la vista pulsada en la tira de vistas. */
  mouse(action: "press" | "drag" | "release", x: number, y: number): void {
    if (action !== "press" || this.modal) return;
    const header = headerLines(this, this.total).length;
    if (y === header - STRIP_FROM_END) {
      let at = 2;
      for (const tab of this.tabs) {
        const width = cells(tabLabel(this, tab));
        if (x >= at && x < at + width) { if (tab !== this.tab) this.openTab(tab); break; }
        at += width + TAB_GAP.length;
      }
    } else if (y >= header && y < header + this.room) {
      const line = y - header + this.scroll[this.tab];
      const index = this.page().items.findIndex((it) => line >= it.line && line < it.line + it.height);
      if (index >= 0) this.cursor[this.tab] = index;
    }
    this.changed();
  }

  focused(): void {}

  paste(text: string): void {
    if (this.input) this.input.text = limitRunes(this.input.text + clean(text).replaceAll("\n", " "), REASON_LIMIT);
    this.changed();
  }

  // ---------------------------------------------------------------------------
  // TECLAS
  // ---------------------------------------------------------------------------

  key(key: Key): void {
    this.dispatch(key);
    this.changed();
  }

  private dispatch({ name, text }: Key): void {
    if (name === "ctrl+c") return this.world.leave();
    if (!this.loaded) { if (name === "q" || name === "esc") this.world.leave(); return; }
    if (this.input) return this.reasonKey(name, text);
    if (this.asking) return this.answerReview(isYes(name));
    if (this.confirm) return this.answerApply(name);
    if (this.searching) return this.searchKey(name, text);
    if (this.help) { if (["esc", "?", "q"].includes(name)) this.help = false; return; }
    this.message = "";
    switch (name) {
      case "q": return this.world.leave();
      case "?": this.help = true; return;
      case "tab": case "shift+tab": {
        const { tabs } = this;
        return this.openTab(tabs[(tabs.indexOf(this.tab) + (name === "tab" ? 1 : -1) + tabs.length) % tabs.length]!);
      }
      case "j": case "down": return this.move(1);
      case "k": case "up": return this.move(-1);
      case "g": case "home": this.cursor[this.tab] = 0; this.scroll[this.tab] = 0; return this.ensureVisible();
      case "G": case "shift+g": case "end": this.cursor[this.tab] = this.page().items.length - 1; this.scroll[this.tab] = this.maxScroll; return this.ensureVisible();
      case "shift+down": case "alt+down": return this.scrollBy(WHEEL_LINES);
      case "shift+up": case "alt+up": return this.scrollBy(-WHEEL_LINES);
      case "ctrl+d": case "pgdown": return this.halfPage(true);
      case "ctrl+u": case "pgup": return this.halfPage(false);
      case "/": case "f": this.searching = true; this.filter = ""; return this.repaint();
      case "esc":
        if (this.filter) { this.filter = ""; this.repaint(); this.ensureVisible(); }
        else if (this.view.historical) this.toBalance();
        return;
      case "ctrl+o": return this.back();
      case "r": return this.reload();
      case "a": return this.askApply();
      case "o": return this.edit();
      case "y": return this.copyCurrent();
      case "R": return this.askReview();
    }
    if (this.tab === "findings") this.findingKey(name);
    else if (this.tab === "changes") this.changesKey(name);
    else if (name === "enter") this.openCurrent();
  }

  private searchKey(name: string, text: string): void {
    if (name === "esc") { this.searching = false; this.filter = ""; }
    else if (name === "enter") this.searching = false;
    else if (name === "backspace") this.filter = dropLast(this.filter);
    else this.filter += text;
    this.cursor[this.tab] = 0;
    this.repaint();
    this.ensureVisible();
  }

  /** De la evidencia histórica al balance actual. */
  private toBalance(): void {
    this.run = "";
    this.stack = [];
    this.reload(false);
  }

  private back(): void {
    const last = this.stack.pop();
    if (!last) { if (this.view.historical) this.toBalance(); return; }
    if (last.run !== this.run) { this.run = last.run; this.restore = last; return this.reload(false); }
    this.tab = last.tab;
    this.filter = "";
    this.repaint();
    this.focus(last.key);
  }

  /** `enter` en el recorrido abre el diff de su paso; en la cadena, la revisión de su tramo. */
  private openCurrent(): void {
    const { step, stage } = this.current ?? {};
    if (this.tab === "tour" && step !== undefined) {
      const file = this.view.run!.tour[step]!.files.map((path) => this.view.files.findIndex((one) => one.path === path)).find((index) => index >= 0);
      if (file !== undefined) this.jump("changes", `file:${file}`, () => this.folds.set(file, true));
    }
    if (this.tab !== "chain" || stage === undefined) return;
    const { status, runId } = this.view.chain!.stages[stage]!;
    if (status !== "done" || runId === null) return this.say(this.w.stageNotDone);
    this.remember();
    this.run = runId;
    this.restore = { tab: "findings", key: "" };
    this.reload(false);
  }

  // ---------------------------------------------------------------------------
  // HALLAZGOS
  // ---------------------------------------------------------------------------

  private findingKey(name: string): void {
    if (this.current?.group === "resolved" && name === "enter") {
      this.openResolved = !this.openResolved;
      this.repaint();
      return this.ensureVisible();
    }
    const f = this.finding;
    if (!f) return;
    if (name === "enter") {
      if (!this.expanded.delete(f.thread)) this.expanded.add(f.thread);
      this.repaint();
      return this.ensureVisible();
    }
    if (name === "c") return this.jumpToCitation(f);
    const verdict = VERDICTS[name], picks = name === "space" || name === "x";
    if (!verdict && !picks && name !== "m") return;
    if (this.view.historical) return this.say(this.w.readOnly);
    if (verdict) return this.rate(f, verdict, this.reasonOf(f));
    if (!picks) { this.input = { finding: f.id, text: this.reasonOf(f) }; return; }
    if (!f.canPick) return this.say(f.status === "resolved" ? this.w.resolvedNoPick : this.w.dismissedNoPick);
    this.load(() => this.world.select(f.id, !f.selected), true);
  }

  private reasonOf(f: FindingView): string { return this.drafts.get(f.thread) ?? f.rating?.reason ?? ""; }

  private rate(f: FindingView, verdict: Verdict, reason: string, note = ""): void {
    this.load(() => this.world.rate(f.id, verdict, reason), true, () => {
      this.drafts.delete(f.thread);
      this.repaint();
      if (note) this.say(note);
    });
  }

  private jumpToCitation(f: FindingView): void {
    const placed = f.citations.filter((citation): citation is CitationView & { file: number; row: number } => citation.file !== null && citation.row !== null);
    if (placed.length === 0) return this.say(f.citations.length === 0 ? this.w.noCitation : this.w.citationOut);
    const next = this.nextCitation.get(f.thread) ?? 0, { file, row } = placed[next % placed.length]!;
    this.nextCitation.set(f.thread, next + 1);
    this.jump("changes", `row:${file}:${row}`, () => this.folds.set(file, true));
  }

  private reasonKey(name: string, text: string): void {
    const edit = this.input!;
    if (name === "esc") this.input = undefined;
    else if (name === "backspace") edit.text = dropLast(edit.text);
    else if (name === "ctrl+u") edit.text = "";
    else if (name !== "enter") edit.text = limitRunes(edit.text + text, REASON_LIMIT);
    else {
      this.input = undefined;
      const f = this.view.findings.find((one) => one.id === edit.finding);
      if (!f) return;
      if (f.rating) return this.rate(f, f.rating.verdict, edit.text, this.w.reasonSaved);
      // Sin valoración, el motivo espera a que se elija una.
      this.drafts.set(f.thread, edit.text);
      this.repaint();
      this.say(this.w.chooseVerdict);
    }
  }

  // ---------------------------------------------------------------------------
  // CAMBIOS
  // ---------------------------------------------------------------------------

  private changesKey(name: string): void {
    const { items } = this.page(), it = this.current;
    if (it?.file === undefined) return;
    const marksOf = (one: Item): number[] => (one.row === undefined ? [] : this.view.files[one.file!]!.rows[one.row]!.marks);
    if (name === "enter") {
      const [mark] = marksOf(it);
      if (it.row === undefined) { this.folds.set(it.file, !this.fileOpen(it.file)); this.repaint(); return this.ensureVisible(); }
      const f = mark === undefined ? undefined : this.view.findings.find((one) => one.number === mark);
      if (f) this.jump("findings", `f:${f.thread}`, () => { if (f.group === "resolved") this.openResolved = true; });
      return;
    }
    const marks = name === "n" || name === "N", files = name === "]" || name === "[";
    if (!marks && !files) return;
    const step = name === "n" || name === "]" ? 1 : -1;
    for (let index = this.cursor.changes + step; items[index]; index += step) {
      if (marks ? marksOf(items[index]!).length === 0 : items[index]!.row !== undefined) continue;
      this.cursor.changes = index;
      return this.ensureVisible();
    }
    if (marks) this.say(this.w.noMarks);
  }

  // ---------------------------------------------------------------------------
  // EDITOR Y PORTAPAPELES
  // ---------------------------------------------------------------------------

  /** El archivo y la línea que abre `o`, con un aviso si ya no coinciden con lo revisado. */
  get target(): Target | undefined {
    const { run, session, files } = this.view, it = this.current;
    if (!run || !it) return undefined;
    let path: string, line = 1, warn = "";
    if (this.tab === "findings") {
      const citation = this.finding?.citations[0];
      if (!citation) return undefined;
      ({ path, start: line } = citation);
      if (citation.sha !== run.headSha) warn = this.w.citedElsewhere(short(citation.sha));
    } else if (this.tab === "changes" && it.file !== undefined) {
      const file = files[it.file]!;
      path = file.path;
      // Una línea retirada no existe en el head: se abre en la anterior que sí sigue.
      line = file.rows.slice(0, (it.row ?? -1) + 1).findLast((row) => row.after !== null)?.after ?? 1;
    } else return undefined;
    return { path: join(session.repo, path), line, warn: warn || (changedSince(session.repo, run.headSha, path) ? this.w.fileChanged : "") };
  }

  private edit(): void {
    const { target } = this;
    if (!target) return this.say(this.w.nothingToOpen);
    this.start(async () => {
      try { await this.world.edit(target.path, target.line); }
      catch (error) { return this.say(this.w.editorFailed(messageOf(error)), true); }
      if (target.warn) this.say(target.warn);
    });
  }

  /** Lo útil para pegar del elemento enfocado. */
  private get copyText(): string {
    const { file, row, step, stage } = this.current ?? {}, f = this.finding;
    if (f) return f.probe?.command ?? f.citations[0]?.ref ?? f.title;
    if (file !== undefined) {
      const { path, rows } = this.view.files[file]!, after = row === undefined ? null : rows[row]!.after;
      return after === null ? path : `${path}:${after}`;
    }
    if (step !== undefined) return this.view.run!.tour[step]!.files.join(" ");
    if (stage === undefined) return "";
    const { prUrl, headSha } = this.view.chain!.stages[stage]!;
    return prUrl ?? headSha;
  }

  private copyCurrent(): void {
    const text = this.copyText;
    if (!text) return;
    this.say(this.w.copiedText(text));
    this.world.copy(text);
  }

  // ---------------------------------------------------------------------------
  // REVISAR DE NUEVO
  // ---------------------------------------------------------------------------

  /** Comprueba que se puede revisar aquí y que la rama activa es la de esta sesión, y pregunta. */
  private askReview(): void {
    if (this.view.historical) return this.say(this.w.readOnly);
    if (this.view.chain) return this.say(this.w.chainReview);
    if (this.reviewing || this.view.latest?.status === "running") return this.say(this.w.reviewBusy);
    if (!this.world.review) return;
    this.start(async () => {
      const found = await this.world.find();
      if (found.session === this.world.session) this.asking = true;
      else this.say(this.w.otherBranch(clean(found.name)));
    });
  }

  private answerReview(yes: boolean): void {
    this.asking = false;
    if (!yes) return this.say(this.w.cancelled);
    this.reviewing = true;
    this.say(this.w.reviewStarted);
    this.start(async () => {
      const failure = clean(await this.world.review!());
      this.reviewing = false;
      const { branch } = this.view.session;
      if (failure) this.say(this.w.reviewFailed(failure), true);
      else this.say(this.w.reviewDone);
      this.reload();
      await this.world.notify?.(failure ? this.w.reviewFailed("") : this.w.reviewDone, branch).catch(() => {});
    });
  }

  // ---------------------------------------------------------------------------
  // ENTREGAR LA SELECCIÓN
  // ---------------------------------------------------------------------------

  /** Lo que se diría en n_ein; la skill previewer lo reconoce. */
  get phrase(): string { return this.w.phrase(this.view.chain?.name); }

  /** Pregunta a quién iría lo marcado y espera confirmación; sin Herdr, copia la frase. */
  private askApply(): void {
    const { apply } = this.world;
    if (this.view.historical) return this.say(this.w.readOnly);
    if (this.view.picked === 0) return this.say(this.w.nothingPicked);
    if (!apply) { this.say(this.w.copied(this.phrase)); return this.world.copy(this.phrase); }
    this.start(async () => {
      try { this.confirm = await apply.check(); } catch (error) { this.refused(error); }
    });
  }

  private answerApply(name: string): void {
    const yes = isYes(name);
    if (!yes && !["n", "esc", "q"].includes(name)) return;
    this.confirm = "";
    if (!yes) return this.say(this.w.cancelled);
    const { phrase } = this;
    this.start(async () => {
      try { this.say(this.w.sent(await this.world.apply!.send(phrase), phrase)); } catch (error) { this.refused(error); }
    });
  }

  /** Dice por qué no se entregó y deja la frase copiada para decirla a mano. */
  private refused(error: unknown): void {
    const { refusal, copied } = this.w;
    const why = error instanceof Refusal ? (refusal[error.code] ?? refusal.gone)(clean(error.detail)) : messageOf(error);
    this.say(`${why} · ${copied(this.phrase)}`, true);
    this.world.copy(this.phrase);
  }
}

/** [AUTH] Todo lo que se pinta lo escribieron el modelo o el código revisado: se limpia entero, también un campo nuevo. */
const cleaned = <T>(value: T): T => cleanValue(value) as T;
