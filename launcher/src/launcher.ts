// =============================================================================
// [CORE] EL LAUNCHER EN PANTALLA
// Qué vista se ve, qué fila está elegida y qué se va a abrir. Cambiar de vista,
// filtrar o tocar el idioma se queda aquí; abrir algo termina el launcher y lo
// hace quien lo llamó. No toca ni la terminal ni la red.
// =============================================================================
import { INTRO_SECONDS } from "../../session/src/paint.ts";
import { dropLast } from "../../session/src/text.ts";
import type { AppState, Row } from "./state.ts";
import { runtimeChanges, withPending, withUpdate, type Found } from "./update.ts";

export type World = {
  now(): number;
  /** Pregunta por versiones nuevas; con `force`, a GitHub aunque se acabe de preguntar. */
  check(force: boolean): Promise<Found | undefined>;
  /** Cambia un eje del idioma y devuelve cómo quedan sus filas. */
  cycleLang(axis: string): Row[];
  /** Termina, con lo que hay que abrir o vacío. */
  leave(action: string): void;
};

/** Lo que dura el parpadeo; después el aviso queda fijo y la portada deja de redibujarse. */
const BLINK_SECONDS = 1.2;
const HOME = 0;

/** La sesión de una fila que se puede seguir tanto en Pi como en `nein tui`. */
export const sharedSession = (action: string): string => /^resume-(?:pi|tui):(.+)$/.exec(action)?.[1] ?? "";

export class Launcher {
  width = 0;
  height = 0;
  row = 0;
  filter = "";
  searching = false;
  /** La versión nueva del canal, cuando la hay, y lo que trae. */
  update: Found | undefined;
  brings: string[] = [];
  changed: () => void = () => {};
  private intro: boolean;
  private readonly started: number;
  /** Cuándo se vio el aviso por primera vez: el parpadeo cuenta desde ahí. */
  private noticedAt = 0;
  private readonly tasks = new Set<Promise<void>>();

  constructor(private readonly world: World, public state: AppState, public view: number, intro: boolean) {
    this.started = world.now();
    this.intro = intro && view === HOME;
  }

  // ---------------------------------------------------------------------------
  // RELOJ Y VERSIONES
  // ---------------------------------------------------------------------------

  /** Los segundos de la apertura; asentada, su final. */
  get elapsed(): number { return this.intro ? (this.world.now() - this.started) / 1000 : INTRO_SECONDS; }
  private get noticeSeconds(): number { return this.noticedAt ? (this.world.now() - this.noticedAt) / 1000 : BLINK_SECONDS; }
  get animated(): boolean { return this.intro || this.noticeSeconds < BLINK_SECONDS; }
  /** El aviso aparece, se apaga y vuelve dos veces, y se queda. */
  get noticeOn(): boolean { return this.noticeSeconds >= BLINK_SECONDS || Math.trunc(this.noticeSeconds / 0.3) % 2 === 0; }

  tick(): void {
    if (this.intro && this.elapsed >= INTRO_SECONDS) this.intro = false;
    this.showNotice();
    this.changed();
  }

  /** Arranca el parpadeo la primera vez que el aviso puede verse: con la portada asentada. */
  private showNotice(): void { if (this.update && !this.intro) this.noticedAt ||= this.world.now(); }

  start(): void { this.ask(false, (found) => { if (found) this.found(found); }); }

  private ask(force: boolean, then: (found: Found | undefined) => void): void {
    const task = this.world.check(force).catch(() => undefined).then(then).then(() => { this.tasks.delete(task); this.changed(); });
    this.tasks.add(task);
  }

  /** Espera a lo que haya en marcha; solo lo usan las pruebas. */
  async idle(): Promise<void> { while (this.tasks.size > 0) await Promise.all(this.tasks); }

  private found(found: Found): void {
    this.state = withPending(this.state, found.pending);
    if (!found.version || this.update) return;
    this.update = found;
    this.brings = runtimeChanges(this.state.home.runtimes, found.runtimes);
    this.state = withUpdate(this.state, found);
    // El foco sigue en lo que estaba: un enter por costumbre no debe actualizar.
    if (this.view === HOME) this.row += 2;
    this.showNotice();
  }

  /** Comprobar ahora pregunta a GitHub sin esperar al plazo de la comprobación automática. */
  private checkNow(): void {
    this.sayUpdate("comprobando…");
    this.ask(true, (found) => {
      if (!found) return this.sayUpdate("sin respuesta de GitHub · enter reintenta");
      this.sayUpdate(`al día · ${this.state.home.version} es la última`);
      this.found(found);
    });
  }

  /** Lo que dice la fila de actualizaciones mientras siga ofreciendo comprobar. */
  private sayUpdate(value: string): void { this.replaceRows((row) => (row.action === "check-update" ? { ...row, value } : row)); }

  private replaceRows(change: (row: Row) => Row): void {
    this.state = { ...this.state, views: this.state.views.map((view) => ({ ...view, rows: view.rows.map(change) })) };
  }

  // ---------------------------------------------------------------------------
  // TECLAS
  // ---------------------------------------------------------------------------

  /** Las filas de la vista que pasan el filtro; en la portada, su menú. */
  get rows(): Row[] {
    const needle = this.filter.toLowerCase();
    return this.state.views[this.view]!.rows.filter((row) => `${row.label} ${row.value}`.toLowerCase().includes(needle));
  }
  private get actions(): string[] { return (this.view === HOME ? this.state.menu : this.rows).map((item) => item.action); }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.changed();
  }

  key(name: string): void {
    this.dispatch(name);
    this.changed();
  }

  private dispatch(name: string): void {
    // Cualquier tecla asienta el Panel: la apertura nunca hace esperar.
    this.intro = false;
    this.showNotice();
    if (name === "ctrl+c") return this.world.leave("");
    if (this.searching) return this.searchKey(name);
    const shortcut = this.view === HOME ? this.state.menu.find((item) => item.key === name) : undefined;
    if (shortcut) return this.choose(shortcut.action);
    const { views } = this.state, last = this.actions.length - 1;
    switch (name) {
      case "q": case "esc": return this.world.leave("");
      case "tab": return this.show((this.view + 1) % views.length);
      case "shift+tab": return this.show((this.view + views.length - 1) % views.length);
      case "j": case "down": this.row = Math.max(0, Math.min(this.row + 1, last)); return;
      case "k": case "up": this.row = Math.max(0, this.row - 1); return;
      case "g": this.row = 0; return;
      case "G": this.row = Math.max(0, last); return;
      case "f": case "/": if (this.view !== HOME) { this.searching = true; this.filter = ""; this.row = 0; } return;
      case "enter": return this.choose(this.actions[this.row] ?? "");
      case "t": case "p": {
        // Una sesión de Pi se puede seguir en Pi o en nein tui, se usase donde se usase.
        const id = sharedSession(this.actions[this.row] ?? "");
        if (id) this.choose(`resume-${name === "t" ? "tui" : "pi"}:${id}`);
      }
    }
  }

  private searchKey(name: string): void {
    if (name === "esc") { this.filter = ""; this.searching = false; this.row = 0; }
    else if (name === "enter") { this.searching = false; this.row = 0; }
    else if (name === "backspace") this.filter = dropLast(this.filter);
    else if (name === "space") this.filter += " ";
    else if ([...name].length === 1) this.filter += name;
  }

  private show(view: number): void {
    this.view = view;
    this.row = 0;
    this.filter = "";
  }

  private choose(action: string): void {
    const [verb = "", what = ""] = action.split(":");
    if (!action) return;
    if (verb === "view") return this.show(Number(what));
    if (verb === "check-update") return this.checkNow();
    if (verb !== "cycle") return this.world.leave(action);
    // Los ajustes que se ciclan se guardan al momento y se repintan sin salir.
    try {
      const fresh = this.world.cycleLang(what);
      this.replaceRows((row) => fresh.find((one) => one.action !== "" && one.action === row.action) ?? row);
    } catch (error) {
      const value = `no se pudo guardar: ${error instanceof Error ? error.message : String(error)}`;
      this.replaceRows((row) => (row.action === action ? { ...row, value } : row));
    }
  }
}
