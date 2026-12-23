// =============================================================================
// [UI] COLORES DE LA SESIÓN
// La marca y la escala de grises de las extensiones de Pi, más los tonos del
// tema ein que usan la respuesta, el código y los diffs.
// =============================================================================
import { COLORS as BRAND, flapIndicator, heading, painter, panelLarge, wordmark, type Painter } from "../../pi-package/extensions/brand.ts";

export { flapIndicator, heading, painter, panelLarge, wordmark, type Painter };
export { INTRO_SECONDS, LARGE_HEIGHT, LARGE_WIDTH } from "../../pi-package/extensions/brand.ts";

export const C = {
  ...BRAND,
  added: "#A3B86C",
  removed: "#D96C5F",
  yellowDim: "#D9B15C",
  syntaxComment: "#6E6860",
  syntaxType: "#C9B98F",
  syntaxPunct: "#8E8788",
} as const;

export function colorEnabled(): boolean {
  return !("NO_COLOR" in process.env) && process.env.TERM !== "dumb";
}
