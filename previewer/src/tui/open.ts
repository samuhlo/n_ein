// =============================================================================
// [FLOW] ABRIR LA TUI
// Busca la sesión de la rama (o de la cadena) y la enseña: aquí si hay una
// terminal delante, en Herdr si no, o una vez y sin color. Sin revisiones no
// hay nada que abrir: se dice cómo pedir una, sin revisar por cuenta propia.
// =============================================================================
import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { loadLang } from "../../../pi-package/lang.ts";
import { ReviewData, type Found } from "../data.ts";
import { ReviewStore } from "../store.ts";
import { HerdrApplier } from "./apply.ts";
import { Herdr } from "./herdr.ts";
import { openElsewhere, originKey, originsPath } from "./origin.ts";
import type { World } from "./review.ts";
import { wordsFor } from "./words.ts";

/** Lo que se dijo a quien lo pidió, y si se abrió. */
export type Opened = { ok: boolean; message: string };
export type OpenOptions = { packageRoot: string; project: string; chain?: string };

// Lo que se espera a que una revisión cancelada borre su copia.
const CANCEL_MS = 60_000;
const STDERR_CHARS = 2_048;
/** El ancho de una salida sin terminal. */
const PLAIN_WIDTH = 96;

/** Una revisión lanzada desde la TUI, en segundo plano. */
export class Job {
  private child: ChildProcess | undefined;
  constructor(private readonly packageRoot: string, private readonly repo: string) {}

  /** Revisa la rama y devuelve por qué no terminó, o vacío si terminó bien. */
  run(): Promise<string> {
    return new Promise((resolve) => {
      const child = spawn(join(this.packageRoot, "bin/n-ein-previewer"), ["review", "--no-open", "--json", "--project", this.repo], { cwd: this.repo, stdio: ["ignore", "ignore", "pipe"] });
      this.child = child;
      let said = "";
      const end = (reason: string): void => { this.child = undefined; resolve(reason); };
      child.stderr.setEncoding("utf8").on("data", (part: string) => { said = (said + part).slice(-STDERR_CHARS); });
      child.once("error", (error) => end(error.message));
      child.once("close", (code, signal) => end(code === 0 ? "" : said.trim().split("\n").at(-1)?.trim() || (signal ? `signal: ${signal}` : `exit status ${code}`)));
    });
  }

  /** La cancela como ctrl+c: el motor borra su copia y la deja cancelada. Falso si no había ninguna. */
  async stop(grace = CANCEL_MS): Promise<boolean> {
    const { child } = this;
    if (!child) return false;
    const closed = new Promise<void>((resolve) => { child.once("close", () => resolve()); });
    child.kill("SIGTERM");
    const hurry = setTimeout(() => child.kill("SIGKILL"), grace);
    await closed;
    clearTimeout(hurry);
    return true;
  }
}

type Located = { data: ReviewData; found: Found & { session: string }; lang: "es" | "en"; close(): void };

function locate({ packageRoot, project, chain = "" }: OpenOptions): Located | Opened {
  const lang = loadLang(packageRoot).chat, store = ReviewStore.forPackage(packageRoot), data = new ReviewData(store, packageRoot, lang);
  const { session, ...found } = data.find(project, chain);
  if (session) return { data, found: { ...found, session }, lang, close: () => store.close() };
  store.close();
  return { ok: false, message: wordsFor("es").noSession(found.name) };
}

type Reading = Omit<World, "review" | "notify" | "apply" | "copy" | "edit" | "leave">;

/** El revisor sobre el almacén de este paquete. */
const reading = ({ data, found: { session, repo }, lang }: Located): Reading => ({
  lang, session, now: Date.now,
  view: async (run) => data.view(session, run),
  version: async () => data.version(session),
  progress: async (run) => data.progress(run),
  rate: async (finding, verdict, reason) => data.rate(finding, verdict, reason),
  select: async (finding, selected) => data.select(finding, selected),
  find: async () => data.find(repo),
});

/** La TUI en esta terminal, hasta que se sale. */
export async function openHere(options: OpenOptions): Promise<Opened> {
  const located = locate(options);
  if ("ok" in located) return located;
  const { found } = located, { packageRoot, chain = "" } = options;
  const herdr = Herdr.detect(), job = new Job(packageRoot, found.repo);
  const { run } = await import("./app.ts");
  let cancelled = false;
  try {
    await run({
      ...reading(located), review: () => job.run(),
      // Dentro de Herdr, `a` puede devolver la selección al agente que pidió abrir esta rama.
      ...(herdr ? {
        notify: (title: string, body: string) => herdr.notify(title, body),
        apply: new HerdrApplier({ herdr, origins: originsPath(packageRoot), key: originKey(found), repo: found.repo, branch: chain ? "" : found.name, chain }),
      } : {}),
    });
  } finally {
    // BLINDAJE -> Una revisión lanzada con R no sigue sola al salir, tampoco si la TUI falla: se cancela y borra su copia.
    cancelled = await job.stop();
    located.close();
  }
  return { ok: true, message: cancelled ? "// 003 REVISOR · revisión cancelada al salir" : "" };
}

/** Sin terminal delante (el agente, los comandos de Pi y Claude): una pestaña de Herdr, o qué escribir. */
export async function openAway(options: OpenOptions): Promise<Opened> {
  const located = locate(options);
  if ("ok" in located) return located;
  located.close();
  const { packageRoot, chain = "" } = options;
  // La pestaña nueva usa el mismo hogar y almacén que quien la pide.
  const env = ["N_EIN_HOME", "N_EIN_PREVIEWER_DB"].flatMap((name) => (process.env[name] ? [`${name}=${process.env[name]}`] : []));
  return { ok: true, message: await openElsewhere(Herdr.detect(), located.found, packageRoot, chain, env, originsPath(packageRoot)) };
}

/** La revisión una vez, sin color: para un script, un agente o una terminal sin TUI. */
export async function printOnce(options: OpenOptions): Promise<Opened> {
  const located = locate(options);
  if ("ok" in located) return located;
  try {
    const { printed } = await import("./screen.ts");
    return { ok: true, message: printed(located.data.view(located.found.session), process.stdout.columns || PLAIN_WIDTH) };
  } finally {
    located.close();
  }
}

/** Con una terminal delante, aquí; si no, fuera. */
export const openReviewer = (options: OpenOptions & { here: boolean }): Promise<Opened> => (options.here ? openHere(options) : openAway(options));
