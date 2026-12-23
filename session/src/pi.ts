// =============================================================================
// [API] EL BORDE CON PI
// Lo único de n_ein que importa Pi para la interfaz de sesión. Una subida de Pi
// que rompa algo se arregla aquí. Los paquetes salen del Pi que instala n_ein,
// por ruta, y no del node_modules que haya más cerca: dos copias de Pi en un
// proceso no comparten tema ni componentes.
// =============================================================================
import { join } from "node:path";
import type { Theme } from "@earendil-works/pi-coding-agent";

const modules = process.env.N_EIN_PI_MODULES;
if (!modules) throw new Error("falta N_EIN_PI_MODULES: la sesión se abre con bin/n-ein-dev");
const agent = join(modules, "@earendil-works/pi-coding-agent");

export const pi: typeof import("@earendil-works/pi-coding-agent") = await import(join(agent, "dist/index.js"));
export const tui: typeof import("@earendil-works/pi-tui") = await import(Bun.resolveSync("@earendil-works/pi-tui", agent));

/** Lo que sabe de los modelos el paquete de proveedores de Pi. */
export const models: typeof import("@earendil-works/pi-ai/models") = await import(Bun.resolveSync("@earendil-works/pi-ai/models", agent));

// [HACK] Piezas que el arranque de Pi usa y el paquete no exporta. Son las que hacen que un tema del
// paquete exista por su nombre, que un hogar antiguo se ponga al día y que se respete el proxy.
type ThemeModule = { setRegisteredThemes(themes: Theme[]): void; readonly theme: Theme };
type MigrationModule = { runMigrations(cwd: string): { deprecationWarnings: string[] } };
type HttpModule = { applyHttpProxySettings(proxy: string | undefined): void; configureHttpDispatcher(timeoutMs?: number): void };
type ShellModule = { killTrackedDetachedChildren(): void };

export const themes: ThemeModule = await import(join(agent, "dist/modes/interactive/theme/theme.js"));
export const migrations: MigrationModule = await import(join(agent, "dist/migrations.js"));
export const http: HttpModule = await import(join(agent, "dist/core/http-dispatcher.js"));
export const shell: ShellModule = await import(join(agent, "dist/utils/shell.js"));
