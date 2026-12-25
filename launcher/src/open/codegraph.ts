// =============================================================================
// [FLOW] ÍNDICE DEL PROYECTO
// Cada agente abre con el índice de CodeGraph creado. Un fallo avisa y no impide
// trabajar: sin índice el agente es más torpe, no inútil.
//   uso: codegraph.ts <paquete> [--open | --bin]   (bin/n-ein-codegraph)
//   sin opciones  crea, reindexa o sincroniza, y espera
//   --open        solo crea o reindexa: lo que hace falta para abrir; imprime el binario
//   --bin         solo imprime el binario
// =============================================================================
import { spawn, spawnSync } from "node:child_process";
import { accessSync, appendFileSync, constants, existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { record } from "../../../pi-package/claude-plugin/hooks/receipt-core.ts";
import { home } from "../home.ts";
import { command, pinned, reasonOf } from "./place.ts";

export type Indexing = {
  root: string;
  /** Al abrir no se sincroniza: quien consulta ya pone el índice al día. */
  opening: boolean;
  say(line: string): void;
  /** Lo que CodeGraph dice mientras indexa: a la terminal, o a `say` si la tiene otro. */
  quiet?: boolean;
  signal?: AbortSignal;
};

/** El CodeGraph que usa n_ein, o por qué no hay. */
function binaryOf(root: string): { bin: string } | { missing: string } {
  const version = pinned(root, "codegraph"), bin = process.env.N_EIN_CODEGRAPH_BIN || (version ? join(home(), "runtimes/codegraph", version, "bin/codegraph") : "");
  if (!bin) return { missing: "runtime.json sin versión de CodeGraph" };
  try { accessSync(bin, constants.X_OK); if (statSync(bin).isFile()) return { bin }; } catch { /* no está o no se ejecuta */ }
  return { missing: `binario ausente: ${bin} | fix: n-ein-install runtime` };
}

const git = (project: string, ...args: string[]): { ok: boolean; out: string } => {
  const { status, stdout } = spawnSync("git", ["-C", project, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  return { ok: status === 0, out: (stdout ?? "").trim() };
};

const TEMPORARY = /^\/(private\/)?(tmp|var\/folders)\//;

/** Por qué no se indexa esta carpeta, si no se debe. */
function unfit(project: string): string | undefined {
  // GUARD -> Nunca indexar el hogar ni temporales: no son proyectos y el índice crecería sin control.
  if (project === "/" || project === homedir() || project === realpathSync(homedir())) return `no se indexa el hogar: ${project}`;
  return TEMPORARY.test(project) && process.env.N_EIN_CODEGRAPH_ALLOW_TEMP !== "1" ? `no se indexan temporales: ${project}` : undefined;
}

/** CodeGraph deja `.codegraph/.gitignore` sin seguimiento y se colaba en los commits del trabajo. */
function hide(project: string, say: Indexing["say"]): void {
  if (git(project, "check-ignore", "-q", "--no-index", ".codegraph/.gitignore").ok) return;
  // El exclude local lo oculta sin tocar archivos con seguimiento, y los worktrees enlazados lo comparten.
  const exclude = git(project, "rev-parse", "--path-format=absolute", "--git-path", "info/exclude").out;
  try {
    mkdirSync(dirname(exclude), { recursive: true });
    const before = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
    appendFileSync(exclude, `${before && !before.endsWith("\n") ? "\n" : ""}.codegraph/\n`);
  } catch { say(`[WARN] :: EXCLUDE_SKIP :: path: ${exclude || "info/exclude"}`); }
}

type State = "init" | "index" | "sync" | "unknown";

function stateIn(status: string, project: string): State {
  // Un estado vacío o ilegible no autoriza init: podría pisar un índice que sí existe.
  let told: Record<string, unknown>;
  try { told = record(JSON.parse(status)); } catch { return "unknown"; }
  if (told.initialized === false) return "init";
  if (told.initialized !== true || typeof told.projectPath !== "string") return "unknown";
  // CodeGraph busca índices en los padres: «initialized» no implica que sea el de este repo.
  if (told.projectPath !== project) return "init";
  return record(told.index).reindexRecommended === true ? "index" : "sync";
}

/** Prepara el índice de la carpeta actual y devuelve el binario, o nada si no hay CodeGraph. */
export async function prepareIndex({ root, opening, say, quiet = false, signal }: Indexing): Promise<string | undefined> {
  const found = binaryOf(root);
  const skip = (reason: string): void => say(`[WARN] :: CODEGRAPH_SKIP :: reason: ${reason}`);
  if ("missing" in found) { skip(found.missing); return undefined; }
  const { bin } = found, top = git(process.cwd(), "rev-parse", "--show-toplevel").out;
  if (!top) { skip(`sin repositorio git en ${process.cwd()}`); return bin; }
  const project = realpathSync(top), refused = unfit(project);
  if (refused) { skip(refused); return bin; }
  hide(project, say);

  // FRICTION CUT -> Quien lo consulta ya lo pone al día: la herramienta de Pi en cada consulta y el servidor
  // de Claude al abrir. Con un índice hecho por este mismo CodeGraph no hay nada que esperar (0,45 s).
  const stamp = join(project, ".codegraph/n-ein-binary");
  const made = (): string => { try { return readFileSync(stamp, "utf8").trim(); } catch { return ""; } };
  if (opening && existsSync(join(project, ".codegraph/codegraph.db")) && made() === bin) return bin;

  // Con la terminal prestada a otro, CodeGraph va en su propio grupo: no la toca y se puede cortar entero.
  const run = (args: string[], stdout: "keep" | "show"): Promise<{ ok: boolean; out: string }> => new Promise((done) => {
    const child = spawn(bin, args, { detached: quiet, stdio: ["ignore", stdout === "keep" ? "pipe" : quiet ? "pipe" : 2, stdout === "keep" ? "ignore" : quiet ? "pipe" : 2], env: { ...process.env, DO_NOT_TRACK: "1" } });
    const said: Buffer[] = [];
    const cut = (): void => { try { process.kill(quiet ? -child.pid! : child.pid!, "SIGTERM"); } catch { /* ya había terminado */ } };
    child.stdout?.on("data", (chunk: Buffer) => said.push(chunk));
    child.stderr?.on("data", (chunk: Buffer) => said.push(chunk));
    signal?.addEventListener("abort", cut, { once: true });
    if (signal?.aborted) cut();
    const end = (ok: boolean): void => {
      signal?.removeEventListener("abort", cut);
      const out = Buffer.concat(said).toString("utf8");
      if (stdout === "show" && out.trim()) say(out.trimEnd());
      done({ ok, out });
    };
    child.once("error", () => end(false));
    child.once("close", (code) => end(code === 0));
  });

  const state = stateIn((await run(["status", "--json", project], "keep")).out, project);
  signal?.throwIfAborted();
  if (state === "unknown") { skip(`estado ilegible en ${project}`); return bin; }
  if (state === "init") say(`// 000 CODEGRAPH · creando índice · ${project}`);
  if (state === "index") say(`// 000 CODEGRAPH · reindexando tras actualizar · ${project}`);
  const { ok } = await run(state === "init" ? ["init", "--yes", project] : state === "index" ? ["index", project] : ["sync", "--quiet", project], "show");
  signal?.throwIfAborted();
  if (!ok) { skip(`${state} falló en ${project}`); return bin; }
  try { writeFileSync(stamp, `${bin}\n`); } catch { /* sin la marca, la próxima apertura vuelve a mirar */ }
  return bin;
}

if (import.meta.main) {
  const [root = "", option = ""] = process.argv.slice(2), say = (line: string): void => console.error(line);
  await command(async () => {
    if (option === "--bin") {
      const found = binaryOf(root);
      if ("bin" in found) console.log(found.bin);
      else say(`[WARN] :: CODEGRAPH_SKIP :: reason: ${found.missing}`);
      return 0;
    }
    try {
      const bin = await prepareIndex({ root, opening: option === "--open", say });
      if (option === "--open" && bin) console.log(bin);
    } catch (error) { say(`[WARN] :: CODEGRAPH_SKIP :: reason: ${reasonOf(error)}`); }
    return 0;
  });
}
