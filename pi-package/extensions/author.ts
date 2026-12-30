// =============================================================================
// [DATA] QUIÉN ESCRIBE
// Deja en el entorno el modelo que responde: lo que se lance desde aquí lo
// hereda. p_reviewer lo usa para que revise otra familia de modelo.
// =============================================================================

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { AUTHOR_ENV } from "../models.ts";

export default function (pi: ExtensionAPI) {
  // El mensaje lleva el modelo físico, también con nein/auto, y acaba antes de que corran sus herramientas.
  pi.on("message_end", ({ message }) => {
    if (message.role === "assistant" && message.provider && message.model) process.env[AUTHOR_ENV] = `${message.provider}/${message.model}`;
  });
}
