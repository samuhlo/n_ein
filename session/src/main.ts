// =============================================================================
// [FLOW] ENTRADA DE LA INTERFAZ DE SESIÓN
// La abre bin/n-ein-dev con los argumentos que le daría a Pi. Si Pi cae, la
// interfaz lo cuenta y ofrece reabrir; si la que falla es ella, devuelve la
// terminal antes de decirlo. La sesión ya está en disco en los dos casos.
// =============================================================================
import { resolve } from "node:path";
import { loadLang } from "../../pi-package/lang.ts";
import { App, type AppOptions } from "./app.ts";
import { DEMO_COPIED, DemoEngine } from "./demo.ts";
import { openHost, OpenError } from "./host.ts";
import { PiEngine } from "./pi-engine.ts";
import { listenReviews, REVIEW_SOCKET } from "./review.ts";
import { savedSessions, Stored } from "./stored.ts";
import { wordsFor } from "./words.ts";

const packageRoot = resolve(import.meta.dir, "../..");
const project = process.cwd();
const channel = process.env.N_EIN_CHANNEL || "dev";

function chatLang(): string {
  // Un lang.json ilegible no impide trabajar: se habla en el idioma por defecto.
  try { return loadLang(packageRoot, channel).chat; } catch { return "es"; }
}

function fail(code: string, reason: string, status: number): never {
  console.error(`[ERR] :: ${code} :: reason: ${reason}`);
  process.exit(status);
}

const lang = chatLang();
const common: Pick<AppOptions, "project" | "channel" | "lang" | "stored"> = { project, channel, lang, stored: new Stored(packageRoot, channel) };

async function demo(): Promise<void> {
  const app = new App(new DemoEngine(), { ...common, packageRoot: "", resumed: false, sessions: async () => [] });
  app.start();
  await app.closed;
  // Lo que usan copiar y avisar: se envía para que se vea si la terminal lo deja pasar.
  const words = wordsFor(lang);
  process.stdout.write(`\x1b]52;c;${Buffer.from(DEMO_COPIED).toString("base64")}\x07\x1b]9;${words.demoNotified}\x07${words.demoProbe(DEMO_COPIED)}\n`);
}

/** Las opciones que eligen la conversación: al reabrir se sigue la última en su lugar. */
function continuing(argv: string[]): string[] {
  const kept = argv.filter((arg, index) => arg !== "--continue" && arg !== "-c" && arg !== "--session" && argv[index - 1] !== "--session");
  return [...kept, "--continue"];
}

async function session(argv: string[]): Promise<void> {
  let app: App | undefined, engine: PiEngine | undefined, failed = false;
  const reviews = listenReviews(() => app?.session);
  // BLINDAJE -> Siempre se fija, aunque vacío: un socket heredado sería el de otra terminal.
  process.env[REVIEW_SOCKET] = reviews.path;
  const open = async (args: string[]): Promise<PiEngine> => (engine = await PiEngine.start(await openHost(args, project)));
  const crash = (error: unknown): void => {
    // Pi vive aquí dentro: un fallo suyo, o de una extensión, se enseña y deja reabrir la sesión guardada.
    if (app && engine && !failed && app.session.gone === undefined && !app.session.closing) return engine.fail(error);
    if (failed) return;
    failed = true;
    void (app?.stop() ?? Promise.resolve()).finally(() => fail("SESSION_CRASH", error instanceof Error ? (error.stack ?? error.message) : String(error), 70));
  };
  process.on("uncaughtException", crash);
  process.on("unhandledRejection", crash);
  // SIGHUP llega al cerrar la terminal o la conexión SSH: se guarda igual que al salir a mano.
  for (const signal of ["SIGTERM", "SIGHUP"] as const) process.on(signal, () => { if (app) app.session.quit(); else process.exit(143); });

  const sessionDir = process.env.PI_CODING_AGENT_SESSION_DIR ?? "";
  app = new App(await open(argv), {
    ...common, packageRoot, resumed: argv.includes("--continue") || argv.includes("--session"),
    sessions: () => savedSessions(sessionDir, project), reopen: () => open(continuing(argv)),
  });
  app.start();
  await app.closed;
  reviews.close();
}

if (!process.stdin.isTTY || !process.stdout.isTTY || process.env.TERM === "dumb") {
  fail("TTY_MISSING", "la interfaz de sesión necesita una terminal | fix: bin/n-ein-dev --print", 64);
}
const argv = process.argv.slice(2);
try {
  await (argv.includes("--demo") ? demo() : session(argv));
  process.exit(0);
} catch (error) {
  if (error instanceof OpenError) fail("SESSION_OPEN", error.message, 69);
  throw error;
}
