// =============================================================================
// [API] EL BORDE CON PI
// Lo único de n_ein que importa el agente de Pi para la interfaz de sesión. Una
// subida de Pi que rompa algo se arregla aquí o en kit.ts.
// =============================================================================
import { join } from "node:path";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { agent as installed } from "./runtime.ts";

if (!installed) throw new Error("Pi no está instalado");
const agent = installed;

export const pi: typeof import("@earendil-works/pi-coding-agent") = await import(join(agent, "dist/index.js"));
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
