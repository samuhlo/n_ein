// =============================================================================
// [DATA] QUIÉN REVISA
// Decisión del usuario (30 de diciembre): revisa una familia de modelo distinta
// de la que escribió el código. Un modelo pasa por alto en la revisión lo mismo
// que al escribir. La pareja está en runtime.json; models.json puede cambiarla.
// =============================================================================

import { AUTHOR_ENV, loadModels, type Family, type ModelChoice } from "../../pi-package/models.ts";

/** La familia de un modelo, o null si no es de ninguna de las dos (o no se sabe). */
export function familyOf(model: string): Family | null {
  if (/claude|anthropic/i.test(model)) return "claude";
  return /(^|\/)(openai|gpt-)/i.test(model) ? "gpt" : null;
}

/** Si revisó la misma familia que escribió: pasa cuando la otra no estaba disponible. */
export const selfReviewed = (author: string | null, reviewer: string): boolean => author !== null && familyOf(author) !== null && familyOf(author) === familyOf(reviewer);

/** El modelo de la sesión que lanza la revisión. Desde una terminal suelta no se sabe. */
export function authorHere(env: NodeJS.ProcessEnv = process.env): string | null {
  // Pi deja el suyo; Claude Code solo dice que es él. Uno abierto desde el otro: manda Pi, que apunta cada mensaje.
  return env[AUTHOR_ENV] || (env.CLAUDECODE ? "claude-code/claude" : null);
}

/** Quién revisa lo que escribió `author` y quién lo hace si ese no arranca. Sin autor cuenta el modelo de trabajo de la tabla. */
export function reviewersFor(packageRoot: string, author: string | null): [ModelChoice, ModelChoice] {
  const { reviewers, routing } = loadModels(packageRoot);
  return familyOf(author ?? routing.ordinario.model) === "claude" ? [reviewers.gpt, reviewers.claude] : [reviewers.claude, reviewers.gpt];
}
