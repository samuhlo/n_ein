// =============================================================================
// [API] LA CAJA DE TERMINAL DE PI
// Modo crudo, protocolos de teclado y nombres de tecla. Va aparte del resto de
// Pi para que la pantalla no espere a que cargue el agente.
// =============================================================================
import { agent } from "./runtime.ts";

if (!agent) throw new Error("Pi no está instalado | fix: nein-setup");
export const kit: typeof import("@earendil-works/pi-tui") = await import(Bun.resolveSync("@earendil-works/pi-tui", agent));
