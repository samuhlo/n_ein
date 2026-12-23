// =============================================================================
// [FLOW] ENTRADA DE LA INTERFAZ DE SESIÓN
// La abre bin/n-ein-dev con los argumentos que le daría a Pi. Un fallo sin
// remedio devuelve la terminal antes de contarse; la sesión ya está en disco.
// =============================================================================
import { resolve } from "node:path";
import { loadLang } from "../../pi-package/lang.ts";
import { openHost, OpenError } from "./host.ts";
import { SessionApp } from "./app.ts";

function chatLang(): "es" | "en" {
  // Un lang.json ilegible no impide trabajar: se habla en el idioma por defecto.
  try { return loadLang(resolve(import.meta.dir, "../..")).chat; } catch { return "es"; }
}

if (!process.stdin.isTTY || !process.stdout.isTTY || process.env.TERM === "dumb") {
  console.error("[ERR] :: TTY_MISSING :: reason: la interfaz de sesión necesita una terminal | fix: bin/n-ein-dev --print");
  process.exit(64);
}

try {
  const app = new SessionApp(await openHost(process.argv.slice(2)), { lang: chatLang() });
  const crash = (error: unknown): void => {
    app.abandon();
    console.error(`[ERR] :: SESSION_CRASH :: reason: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
    process.exit(70);
  };
  process.on("uncaughtException", crash);
  process.on("unhandledRejection", crash);
  // SIGHUP llega al cerrar la terminal o la conexión SSH: se guarda igual que al salir a mano.
  for (const signal of ["SIGTERM", "SIGHUP"] as const) process.on(signal, () => { void app.quit(); });
  await app.start();
  await app.closed;
  process.exit(0);
} catch (error) {
  if (!(error instanceof OpenError)) throw error;
  console.error(`[ERR] :: SESSION_OPEN :: reason: ${error.message}`);
  process.exit(69);
}
