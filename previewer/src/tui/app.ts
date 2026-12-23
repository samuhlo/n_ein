// =============================================================================
// [FLOW] EL REVISOR EN ESTA TERMINAL
// Une el revisor con la terminal: pinta tras cada cambio, mira cada pocos
// segundos si hay algo nuevo y presta la pantalla a $EDITOR.
// =============================================================================
import type { Terminal } from "@earendil-works/pi-tui";
import { Display } from "../../../session/src/display.ts";
import { openEditor } from "../../../session/src/external.ts";
import { kit } from "../../../session/src/kit.ts";
import { colorEnabled, painter } from "../../../session/src/paint.ts";
import { Review, type World } from "./review.ts";
import { screen } from "./screen.ts";

const POLL_MS = 3_000;
// Los cambios que llegan juntos se pintan una vez.
const FRAME_MS = 16;

/** Abre la TUI hasta que quien revisa sale; la terminal queda libre al cumplirse. */
export async function run(world: Omit<World, "copy" | "edit" | "leave">, terminal: Terminal = new kit.ProcessTerminal()): Promise<void> {
  // La misma salida que `nein tui`: con el ratón pedido, seleccionar texto exige mayús.
  const mouse = process.env.N_EIN_TUI_MOUSE !== "0", color = colorEnabled();
  let frame: ReturnType<typeof setTimeout> | undefined, lent = false, leave = (): void => {};
  const left = new Promise<void>((resolve) => { leave = resolve; });
  const review = new Review({
    ...world, leave, copy: (text) => display.copy(text),
    edit: async (path, line) => {
      lent = true;
      await display.stop();
      try { await openEditor(path, line); } finally { lent = false; display.start(); }
    },
  }, painter(color));
  const display = new Display(terminal, review, { mouse, color });
  const paint = (): void => {
    frame = undefined;
    if (lent) return;
    const { lines } = screen(review);
    // Una terminal muy baja no llega al pie: lo que no cabe no se escribe.
    display.paint({ lines: lines.slice(0, terminal.rows) }, "");
  };
  review.changed = () => { frame ??= setTimeout(paint, FRAME_MS); };
  // SIGHUP llega al cerrar la terminal o la conexión SSH.
  for (const signal of ["SIGTERM", "SIGHUP"] as const) process.once(signal, leave);
  display.start();
  review.open();
  const poll = setInterval(() => review.tick(), POLL_MS);
  await left;
  clearInterval(poll);
  clearTimeout(frame);
  review.changed = () => {};
  await display.stop();
}
