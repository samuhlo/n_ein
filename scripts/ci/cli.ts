// =============================================================================
// [FLOW] DECISIONES DE CI
// Dos preguntas que los workflows hacen a la API de GitHub:
//   retry  ¿este run falló solo porque GitHub no dio máquina a algún job? (true|false)
//   reuse  ¿hay un run verde de la matriz sobre este commit con sus paquetes? (id o vacío)
// Los diagnósticos van a stderr; stdout queda para el resultado.
// =============================================================================

export type Job = { id: number; name: string; conclusion: string | null; steps: unknown[] };
export type Run = { id: number; head_sha: string; event: string; conclusion: string | null; path: string };
export type Artifact = { name: string; expired: boolean };

/** Aviso que GitHub deja en un job cancelado tras 15 minutos en cola sin runner. */
export const NO_RUNNER = /not acquired by Runner/i;
const MATRIX = ".github/workflows/check.yml";
const PACKAGES = ["candidate-darwin-arm64", "candidate-linux-amd64"];

const log = (line: string): void => void process.stderr.write(`${line}\n`);

// -----------------------------------------------------------------------------
// [CORE] Reglas
// -----------------------------------------------------------------------------

export function shouldRetry(input: { attempt: number; max: number; jobs: Job[]; annotations: Record<number, string[]> }): { retry: boolean; reason: string } {
  const failed = input.jobs.filter((job) => job.conclusion !== null && job.conclusion !== "success" && job.conclusion !== "skipped");
  if (failed.length === 0) return { retry: false, reason: "sin jobs fallidos" };
  // FAIL CLOSED -> Un cancelado sin el aviso lo paró alguien o la concurrencia; un fallo real al lado no se tapa.
  const other = failed.find((job) => job.conclusion !== "cancelled" || job.steps.length > 0
    || !(input.annotations[job.id] ?? []).some((message) => NO_RUNNER.test(message)));
  if (other) return { retry: false, reason: `fallo propio: ${other.name}` };
  if (input.attempt >= input.max) return { retry: false, reason: `tope de ${input.max} intentos` };
  return { retry: true, reason: `sin runner: ${failed.map((job) => job.name).join(", ")}` };
}

/** Run cuyos paquetes puede publicar el tag de ese commit; los runs llegan del más nuevo al más viejo. */
export function reusableRun(runs: Run[], artifacts: Record<number, Artifact[]>, sha: string): number | null {
  // GUARD -> Solo push: un run de PR puede construir código de un fork.
  const found = runs.find((run) => run.head_sha === sha && run.event === "push" && run.conclusion === "success" && run.path === MATRIX
    && PACKAGES.every((name) => (artifacts[run.id] ?? []).some((artifact) => artifact.name === name && !artifact.expired)));
  return found?.id ?? null;
}

// -----------------------------------------------------------------------------
// [API] GitHub
// -----------------------------------------------------------------------------

async function github<T>(path: string): Promise<T> {
  const headers: Record<string, string> = { "User-Agent": "n-ein-ci", Accept: "application/vnd.github+json" };
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`https://api.github.com/${path}`, { headers, signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return (await response.json()) as T;
}

function flag(args: string[], name: string, fallback?: string): string {
  const index = args.indexOf(`--${name}`);
  if (index >= 0 && args[index + 1] !== undefined) return args[index + 1];
  if (fallback !== undefined) return fallback;
  throw new Error(`falta --${name}`);
}

async function main(argv: string[]): Promise<void> {
  const [command, ...args] = argv;
  const repo = flag(args, "repo");
  switch (command) {
    case "retry": {
      const run = flag(args, "run");
      const attempt = Number(flag(args, "attempt"));
      const { jobs } = await github<{ jobs: Job[] }>(`repos/${repo}/actions/runs/${run}/attempts/${attempt}/jobs?per_page=100`);
      const annotations: Record<number, string[]> = {};
      for (const job of jobs.filter((item) => item.conclusion === "cancelled")) {
        annotations[job.id] = (await github<{ message: string }[]>(`repos/${repo}/check-runs/${job.id}/annotations`)).map((item) => item.message);
      }
      const decision = shouldRetry({ attempt, max: Number(flag(args, "max", "8")), jobs, annotations });
      log(`[CI] :: RETRY :: run: ${run} | attempt: ${attempt} | retry: ${decision.retry} | reason: ${decision.reason}`);
      process.stdout.write(`${decision.retry}\n`);
      return;
    }
    case "reuse": {
      const sha = flag(args, "sha");
      const { workflow_runs: runs } = await github<{ workflow_runs: Run[] }>(`repos/${repo}/actions/workflows/check.yml/runs?head_sha=${sha}&event=push&status=success&per_page=20`);
      const artifacts: Record<number, Artifact[]> = {};
      for (const run of runs) {
        artifacts[run.id] = (await github<{ artifacts: Artifact[] }>(`repos/${repo}/actions/runs/${run.id}/artifacts?per_page=100`)).artifacts;
      }
      const found = reusableRun(runs, artifacts, sha);
      log(`[CI] :: REUSE :: sha: ${sha} | run: ${found ?? "ninguno"}`);
      process.stdout.write(`${found ?? ""}\n`);
      return;
    }
    default:
      throw new Error(`comando desconocido: ${command ?? ""}`);
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    log(`[ERR] :: CI :: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
