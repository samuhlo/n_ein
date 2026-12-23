// =============================================================================
// [AUTH] PREGUNTAS DE LAS EXTENSIONES
// Una cada vez, en el sitio de la entrada y por orden de llegada. Cancelar, el
// plazo vencido, una señal de aborto y cerrar la sesión dan la respuesta segura:
// nada se ejecuta sin que alguien lo elija.
// =============================================================================
import type { ExtensionUIDialogOptions } from "@earendil-works/pi-coding-agent";
import type { Component, Container, TUI } from "@earendil-works/pi-tui";

type Panel = Component & { dispose?(): void };
// Lo que se venía escribiendo mientras ein trabaja no puede elegir por nadie.
const GRACE_MS = 600;

type Pending = { open(): void; cancel(): void };

export class Dialogs {
  private readonly waiting: Pending[] = [];
  private closed = false;
  private shownAt = 0;

  /** `rest` es quien recibe las teclas cuando no hay ninguna pregunta. */
  constructor(private readonly tui: TUI, private readonly slot: Container, private readonly rest: Component) {}

  get open(): boolean {
    return this.waiting.length > 0;
  }

  /** La pregunta acaba de aparecer, o aún se está montando: sus teclas no cuentan, salvo la que cancela. */
  get settling(): boolean {
    return this.open && Date.now() - this.shownAt < GRACE_MS;
  }

  /** Abre un panel y espera su respuesta. Sin una elección, devuelve `safe`. */
  ask<T>(build: (answer: (value: T) => void) => Panel | Promise<Panel>, safe: T, options: ExtensionUIDialogOptions = {}): Promise<T> {
    if (this.closed || options.signal?.aborted) return Promise.resolve(safe);
    return new Promise<T>((resolve, reject) => {
      let panel: Panel | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let settled = false;
      const settle = (finish: () => void): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", cancel);
        this.leave(pending, panel);
        finish();
      };
      const answer = (value: T): void => settle(() => resolve(value));
      const cancel = (): void => answer(safe);
      const pending: Pending = {
        cancel,
        open: () => {
          void Promise.resolve().then(() => build(answer)).then((built) => {
            // CORTE -> Un panel que tarda en montarse puede llegar con la pregunta ya cerrada.
            if (settled) return built.dispose?.();
            panel = built;
            this.slot.clear();
            this.slot.addChild(built);
            this.tui.setFocus(built);
            this.tui.requestRender();
          }).catch((error: unknown) => settle(() => reject(error)));
        },
      };
      options.signal?.addEventListener("abort", cancel, { once: true });
      if (options.timeout) timer = setTimeout(cancel, options.timeout);
      this.waiting.push(pending);
      if (this.waiting.length === 1) this.show(pending);
    });
  }

  /** Contesta lo seguro a todo lo pendiente y no admite más. */
  close(): void {
    this.closed = true;
    this.cancelAll();
  }

  cancelAll(): void {
    for (const pending of [...this.waiting].reverse()) pending.cancel();
  }

  private show(pending: Pending): void {
    this.shownAt = Date.now();
    pending.open();
  }

  private leave(pending: Pending, panel: Panel | undefined): void {
    const index = this.waiting.indexOf(pending);
    if (index < 0) return;
    this.waiting.splice(index, 1);
    panel?.dispose?.();
    if (index > 0) return;
    this.slot.clear();
    this.tui.setFocus(this.rest);
    const next = this.waiting[0];
    if (next) this.show(next);
    this.tui.requestRender();
  }
}
