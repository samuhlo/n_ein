// =============================================================================
// [DATA] DESDE DÓNDE SE REVISA
// Decisión del usuario (30 de diciembre): una rama ya revisada se revisa desde
// la última revisión terminada, y entera solo si se pide. Aquí se elige esa
// revisión y se junta su recorrido con el de lo nuevo.
// =============================================================================

import type { TourStep } from "./finding.ts";
import { tryGit, type Range } from "./git.ts";
import type { Run } from "./store.ts";

type Commits = { baseSha: string; headSha: string };
export const sameCommits = (one: Commits | null, other: Commits): boolean => one?.headSha === other.headSha && one.baseSha === other.baseSha;

/** La revisión desde la que se puede partir, o null si hay que mirar la rama entera. */
export function reviewedBefore(runs: Run[], range: Range, full = false): Run | null {
  // Con la base cambiada, lo posterior trae trabajo ajeno: no se puede separar de lo nuevo.
  const done = runs.filter((run) => run.status === "done" && run.baseSha === range.baseSha);
  // Repetir los mismos commits es pedir otra mirada: no hay nada nuevo que enseñar.
  if (full || done.some((run) => sameCommits(run, range))) return null;
  // Tras reescribir la historia puede quedar dentro de la rama una revisión más antigua.
  return done.findLast((run) => tryGit(range.repo, "merge-base", "--is-ancestor", run.headSha, range.headSha) !== null) ?? null;
}

/** El recorrido de antes, sin lo que ha vuelto a cambiar ni lo que la rama ya no toca. */
export function earlierTour(tour: TourStep[], still: string[], fresh: string[]): TourStep[] {
  const left = new Set(still.filter((path) => !fresh.includes(path)));
  return tour.map((step) => ({ ...step, files: step.files.filter((path) => left.has(path)), earlier: true })).filter((step) => step.files.length > 0);
}
