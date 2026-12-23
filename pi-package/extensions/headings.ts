// =============================================================================
// [UI] TÍTULOS DE SECCIÓN
// Un título «// 001 Qué cambia» que llega sin sus «##» se pinta como título, con su color. Solo
// cambia lo que se ve en las respuestas: la sesión y lo que lee el modelo quedan como llegaron.
// nein tui hace lo mismo en session/src/markdown.ts.
// =============================================================================

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { withSectionHeadings } from "./brand.ts";

export default function (pi: ExtensionAPI) {
  pi.registerMarkdownTransformer((markdown) => withSectionHeadings(markdown), { messageTypes: ["assistant"] });
}
