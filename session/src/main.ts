// =============================================================================
// [FLOW] LA INTERFAZ DE SESIÓN
// La abre launcher/src/open/pi.ts en su mismo proceso: se ve en cuanto arranca y
// Pi se prepara detrás. Si no llega o se cae, la interfaz lo cuenta y ofrece
// reabrir; si la que falla es ella, devuelve la terminal antes de decirlo. La
// sesión está siempre en disco.
// =============================================================================
import { isatty } from "node:tty";
import { loadLang } from "../../pi-package/lang.ts";
import type { App, AppOptions } from "./app.ts";
import { DEMO_COPIED, DemoEngine } from "./demo.ts";
import { LateEngine } from "./late-engine.ts";
import type { PiEngine } from "./pi-engine.ts";
import { listenReviews, REVIEW_SOCKET } from "./review.ts";
import { agent, modules } from "./runtime.ts";
import { savedSessions, Stored } from "./stored.ts";
import { clean } from "./text.ts";
import { wordsFor } from "./words.ts";

// Lo que tarda en salir el primer fotograma, con margen: preparar y cargar Pi ocupa el proceso entero.
const FIRST_FRAME_MS = 25;

/** Deja listo Pi y devuelve los argumentos con los que se abre; si se corta, no deja nada en marcha. */
export type Prepare = (signal: AbortSignal) => Promise<string[]>;

function fail(code: string, reason: string, status: number): never {
  console.error(`[ERR] :: ${code} :: reason: ${reason}`);
  process.exit(status);
}

const reasonOf = (error: unknown, stack = false): string => (error instanceof Error ? (stack && error.stack) || error.message : String(error));

function needPi(packageRoot: string): void {
  if (!agent) fail("PI_MODULES_MISSING", `${modules} | fix: n-ein-install runtime --source ${packageRoot}`, 69);
}

/** Lo que toda interfaz necesita saber, y la propia clase: Pi solo se carga si hay terminal y está instalado. */
async function interfaceFor(packageRoot: string): Promise<{ Interface: typeof App; common: Pick<AppOptions, "project" | "channel" | "lang" | "stored"> }> {
  if (!isatty(0) || !isatty(1) || process.env.TERM === "dumb") fail("TTY_MISSING", "la interfaz de sesión necesita una terminal | fix: bin/n-ein-dev --print", 64);
  needPi(packageRoot);
  const channel = process.env.N_EIN_CHANNEL || "dev";
  // Un lang.json ilegible no impide trabajar: se habla en el idioma por defecto.
  let lang = "es";
  try { lang = loadLang(packageRoot, channel).chat; } catch { /* el de siempre */ }
  const { App: Interface } = await import("./app.ts");
  return { Interface, common: { project: process.cwd(), channel, lang, stored: new Stored(packageRoot, channel) } };
}

export async function demo(packageRoot: string): Promise<number> {
  const { Interface, common } = await interfaceFor(packageRoot);
  const app = new Interface(new DemoEngine(), { ...common, packageRoot: "", resumed: false, sessions: async () => [] });
  app.start();
  await app.closed;
  // Lo que usan copiar y avisar: se envía para que se vea si la terminal lo deja pasar.
  const words = wordsFor(common.lang);
  process.stdout.write(`\x1b]52;c;${Buffer.from(DEMO_COPIED).toString("base64")}\x07\x1b]9;${words.demoNotified}\x07${words.demoProbe(DEMO_COPIED)}\n`);
  return 0;
}

/** Las opciones que eligen la conversación: al reabrir se sigue la última en su lugar. */
function continuing(argv: string[]): string[] {
  const kept = argv.filter((arg, index) => arg !== "--continue" && arg !== "-c" && arg !== "--session" && argv[index - 1] !== "--session");
  return [...kept, "--continue"];
}

/** La sesión, hasta que se cierra; devuelve el código con el que terminó. */
export async function session(packageRoot: string, argv: string[], prepare: Prepare): Promise<number> {
  const { Interface, common } = await interfaceFor(packageRoot), { project } = common;
  let app: App | undefined, engine: PiEngine | undefined, args: string[] | undefined, failed = false;
  const reviews = listenReviews(() => app?.session), leaving = new AbortController();
  let crashed = (_code: number): void => {};
  const crash = new Promise<number>((done) => { crashed = done; });
  const caught = (error: unknown): void => {
    // Pi vive aquí dentro: un fallo suyo, o de una extensión, se enseña y deja reabrir la sesión guardada.
    if (app && engine && !failed && app.session.gone === undefined && !app.session.closing) return engine.fail(error);
    if (failed) return;
    failed = true;
    void (app?.stop() ?? Promise.resolve()).finally(() => { console.error(`[ERR] :: SESSION_CRASH :: reason: ${reasonOf(error, true)}`); crashed(70); });
  };
  process.on("uncaughtException", caught);
  process.on("unhandledRejection", caught);
  // SIGHUP llega al cerrar la terminal o la conexión SSH: se guarda igual que al salir a mano.
  for (const signal of ["SIGTERM", "SIGHUP"] as const) process.on(signal, () => { if (app) app.session.quit(); else process.exit(143); });

  const open = async (again = false): Promise<PiEngine> => {
    // Si Pi no llegó a estar listo, reabrir es volver a prepararlo: sin su hogar abriría el del usuario.
    if (args) args = again ? continuing(args) : args;
    else {
      await Bun.sleep(FIRST_FRAME_MS);
      args = await prepare(leaving.signal);
    }
    // BLINDAJE -> Siempre se fija, aunque vacío: un socket heredado sería el de otra terminal.
    process.env[REVIEW_SOCKET] = reviews.path;
    // El agente de Pi tarda en cargar: se trae cuando la pantalla ya se ve.
    const [{ openHost }, { PiEngine }] = await Promise.all([import("./host.ts"), import("./pi-engine.ts")]);
    return (engine = await PiEngine.start(await openHost(args, project)));
  };
  const first = open().catch((error: unknown) => { throw new Error(clean(reasonOf(error)).trim()); });
  app = new Interface(new LateEngine(first), {
    ...common, packageRoot, resumed: argv.includes("--continue") || argv.includes("--session"),
    sessions: () => savedSessions(process.env.PI_CODING_AGENT_SESSION_DIR ?? "", project),
    reopen: () => open(true),
  });
  app.start();
  const code = await Promise.race([app.closed.then(() => 0), crash]);
  // Quien sale a media preparación no espera a que termine: crear el índice de un proyecto puede tardar minutos.
  leaving.abort();
  await first.catch(() => {});
  reviews.close();
  return code;
}

/** Abre Pi con todo lo que lleva una sesión y lo cierra: prueba que esta instalación puede, sin terminal ni modelo. */
export async function check(packageRoot: string, argv: string[]): Promise<number> {
  needPi(packageRoot);
  try {
    const [{ openHost }, { PiEngine }] = await Promise.all([import("./host.ts"), import("./pi-engine.ts")]);
    const engine = await PiEngine.start(await openHost(argv, process.cwd()));
    const commands = await engine.commands();
    await engine.close();
    console.log(`sesión lista: ${commands.length} comandos`);
    return 0;
  } catch (error) {
    console.error(`[ERR] :: SESSION_CHECK :: reason: ${reasonOf(error)}`);
    return 70;
  }
}
