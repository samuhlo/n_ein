// =============================================================================
// [DATA] MODELOS EFECTIVOS
// runtime.json fija los valores del paquete; models.json conserva las elecciones
// del canal fuera del árbol gestionado por el instalador. `agents` es la tabla
// efectiva, la única que leen el enrutador, el revisor y el launcher; `profiles`
// guarda juegos con nombre y `profile` dice cuál está activo. Al guardar, el
// activo recibe lo que haya en `agents`: editar la tabla edita el perfil.
// =============================================================================

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { CLASSES, DEFAULT_ROUTING, type JobClass } from "./router.ts";

// El principal (nein/auto por defecto) y el modelo de cada clase de encargo.
export type Slot = "principal" | JobClass;
export type ModelChoice = { model: string; thinking: string };
// Claude usa el modelo de Claude Code; n_ein solo guarda su esfuerzo, y sin ajuste decide Claude Code.
export type Profiles = Record<string, Record<string, ModelChoice>>;
/** Las dos familias que se revisan entre sí. */
export type Family = "claude" | "gpt";
export type Settings = { schema: 1; agents: Record<string, ModelChoice>; reviewers?: Partial<Record<Family, ModelChoice>>; claude?: { effort: string }; profile?: string; profiles?: Profiles };
export type EffectiveModels = {
  version: string;
  principal: ModelChoice;
  routing: Record<JobClass, ModelChoice>;
  /** El revisor de cada familia: revisa lo que escribió la otra. */
  reviewers: Record<Family, ModelChoice>;
  claudeEffort: string | null;
  /** El perfil activo, o null si la tabla no tiene nombre (o es la del paquete). */
  profile: string | null;
  profiles: Profiles;
  path: string;
  overridden: Slot[];
};

// Como la tabla de clases: runtime.json puede sobrescribirla y su ausencia no impide leer los modelos.
export const DEFAULT_REVIEWERS: Record<Family, ModelChoice> = {
  claude: { model: "claude-bridge/claude-opus-5-6", thinking: "high" }, gpt: { model: "openai-codex/gpt-6.3-astra", thinking: "high" },
};
/** El modelo que escribe en esta sesión, para lo que se lance desde ella. */
export const AUTHOR_ENV = "N_EIN_AUTHOR_MODEL";
const THINKING = new Set(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
export const CLAUDE_EFFORT = ["low", "medium", "high", "xhigh", "max"];
const MODEL_ID = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._:/+-]+$/;

/** El nombre que los paneles dan a los valores del paquete; ningún perfil guardado puede llamarse así. */
export const PACKAGE_PROFILE = "paquete";
const PROFILE_NAME = /^[\p{L}\p{N}][\p{L}\p{N} _.-]*$/u;
// Cabe en una fila del panel y en la pregunta del límite de uso.
const MAX_PROFILE_NAME = 24;

export function validProfileName(name: string): boolean {
  return PROFILE_NAME.test(name) && [...name].length <= MAX_PROFILE_NAME && name.trim() === name
    && name.toLowerCase() !== PACKAGE_PROFILE;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function validChoice(value: unknown): value is ModelChoice {
  if (!value || typeof value !== "object") return false;
  const choice = value as ModelChoice;
  return typeof choice.model === "string" && MODEL_ID.test(choice.model)
    && typeof choice.thinking === "string" && THINKING.has(choice.thinking);
}

function channelOf(packageRoot: string, requested?: string): string {
  const marker = join(packageRoot, ".n-ein-channel");
  const channel = requested ?? process.env.N_EIN_CHANNEL
    ?? (existsSync(marker) ? readFileSync(marker, "utf8").trim() : "dev");
  if (channel !== "dev" && channel !== "preview" && channel !== "stable") {
    throw new Error(`canal inválido: ${channel}`);
  }
  return channel;
}

/** Datos del usuario para este canal: sobreviven al reemplazo del código instalado. */
export function channelDir(packageRoot: string, requestedChannel?: string): string {
  return join(process.env.N_EIN_HOME || join(homedir(), ".n_ein"), channelOf(packageRoot, requestedChannel));
}

export function modelsPath(packageRoot: string, requestedChannel?: string): string {
  return process.env.N_EIN_MODELS_FILE || join(channelDir(packageRoot, requestedChannel), "models.json");
}

/** Qué falla en models.json sin decir dónde está: su ruta no cabe en una línea. */
export const settingsProblem = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^(models\.json inválido): .*?(?: \(([^()]+)\))?$/, (_, what: string, where?: string) => (where ? `${what}: ${where}` : what));

/** Lo que el usuario fijó en ese fichero. Sin él no hay ajustes; si no se entiende, falla. */
export function readSettings(path: string): Settings {
  if (!existsSync(path)) return { schema: 1, agents: {} };
  let value: unknown;
  try { value = JSON.parse(readFileSync(path, "utf8")); } catch { /* sin objeto que leer, se rechaza abajo */ }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`models.json inválido: ${path}`);
  const settings = value as Settings;
  if (settings.schema !== 1 || !settings.agents || typeof settings.agents !== "object" || Array.isArray(settings.agents)) {
    throw new Error(`models.json inválido: ${path}`);
  }
  for (const [role, choice] of Object.entries(settings.agents)) {
    if (!validChoice(choice)) throw new Error(`models.json inválido: ${path} (${role})`);
  }
  if (settings.reviewers !== undefined && (!isObject(settings.reviewers) || !Object.values(settings.reviewers).every(validChoice))) {
    throw new Error(`models.json inválido: ${path} (reviewers)`);
  }
  if (settings.claude !== undefined && !CLAUDE_EFFORT.includes(settings.claude?.effort)) {
    throw new Error(`models.json inválido: ${path} (claude)`);
  }
  if (settings.profiles !== undefined) {
    if (!isObject(settings.profiles)) throw new Error(`models.json inválido: ${path} (profiles)`);
    for (const [name, profile] of Object.entries(settings.profiles)) {
      if (!validProfileName(name) || !isObject(profile) || !Object.values(profile).every(validChoice)) {
        throw new Error(`models.json inválido: ${path} (perfil ${name})`);
      }
    }
  }
  if (settings.profile !== undefined && (typeof settings.profile !== "string" || !settings.profiles || !Object.hasOwn(settings.profiles, settings.profile))) {
    throw new Error(`models.json inválido: ${path} (profile)`);
  }
  return settings;
}

export function loadModels(packageRoot: string, requestedChannel?: string, options: { ignoreSettings?: boolean } = {}): EffectiveModels {
  const defaults = JSON.parse(readFileSync(join(packageRoot, "runtime.json"), "utf8"));
  if (defaults.schema !== 1 || !/^\d+\.\d+\.\d+$/.test(defaults.pi?.version)
    || !validChoice(defaults.pi)) throw new Error("runtime.json inválido");
  const path = modelsPath(packageRoot, requestedChannel);
  // ignoreSettings da los valores del paquete: el panel los enseña como referencia al restablecer.
  const settings: Settings = options.ignoreSettings ? { schema: 1, agents: {} } : readSettings(path);
  return {
    version: defaults.pi.version,
    principal: settings.agents.principal ?? { model: defaults.pi.model, thinking: defaults.pi.thinking },
    routing: Object.fromEntries(CLASSES.map((clase) => [clase,
      settings.agents[clase] ?? (validChoice(defaults.routing?.[clase]) ? defaults.routing[clase] : DEFAULT_ROUTING[clase])])) as Record<JobClass, ModelChoice>,
    reviewers: Object.fromEntries((["claude", "gpt"] as const).map((family) => [family,
      settings.reviewers?.[family] ?? (validChoice(defaults.reviewers?.[family]) ? defaults.reviewers[family] : DEFAULT_REVIEWERS[family])])) as Record<Family, ModelChoice>,
    claudeEffort: settings.claude?.effort ?? null,
    profile: settings.profile ?? null,
    profiles: settings.profiles ?? {},
    path,
    overridden: (["principal", ...CLASSES] as Slot[]).filter((slot) => slot in settings.agents),
  };
}

export function saveModelChoice(packageRoot: string, role: Slot, choice: ModelChoice | null, requestedChannel?: string): string {
  if (choice !== null && !validChoice(choice)) throw new Error(`modelo o esfuerzo inválido: ${role}`);
  return updateSettings(packageRoot, requestedChannel, (settings) => {
    if (choice === null) delete settings.agents[role];
    else settings.agents[role] = choice;
  });
}

export function saveClaudeEffort(packageRoot: string, effort: string | null, requestedChannel?: string): string {
  if (effort !== null && !CLAUDE_EFFORT.includes(effort)) throw new Error(`esfuerzo de Claude inválido: ${effort}`);
  return updateSettings(packageRoot, requestedChannel, (settings) => {
    if (effort === null) delete settings.claude;
    else settings.claude = { effort };
  });
}

function badName(name: string): Error {
  return new Error(`nombre de perfil inválido: «${name}» (letras, cifras, espacios y _.-, hasta ${MAX_PROFILE_NAME}; «${PACKAGE_PROFILE}» está reservado)`);
}

function existing(settings: Settings, name: string): Record<string, ModelChoice> {
  const profile = settings.profiles && Object.hasOwn(settings.profiles, name) ? settings.profiles[name] : undefined;
  if (!profile) throw new Error(`no hay ningún perfil «${name}»`);
  return profile;
}

export type ProfileTable = { name: string; principal: ModelChoice; routing: Record<JobClass, ModelChoice> };

/**
 * A qué se puede pasar desde lo que hay: cada perfil guardado menos el activo, y el paquete si la
 * tabla actual tiene ajustes. Cada uno con su tabla completa, lo que no fija relleno con el paquete.
 */
export function otherProfiles(packageRoot: string, requestedChannel?: string): ProfileTable[] {
  const effective = loadModels(packageRoot, requestedChannel);
  const fromPackage = loadModels(packageRoot, requestedChannel, { ignoreSettings: true });
  const complete = (name: string, agents: Record<string, ModelChoice>): ProfileTable => ({
    name,
    principal: agents.principal ?? fromPackage.principal,
    routing: Object.fromEntries(CLASSES.map((clase) => [clase, agents[clase] ?? fromPackage.routing[clase]])) as Record<JobClass, ModelChoice>,
  });
  const others = Object.keys(effective.profiles)
    .filter((name) => name !== effective.profile)
    .sort((left, right) => left.localeCompare(right))
    .map((name) => complete(name, effective.profiles[name]!));
  if (effective.overridden.length > 0) others.push(complete(PACKAGE_PROFILE, {}));
  return others;
}

/** Guarda la tabla actual con un nombre y deja ese perfil activo. Un nombre que ya existe se sustituye. */
export function saveProfileAs(packageRoot: string, name: string, requestedChannel?: string): string {
  if (!validProfileName(name)) throw badName(name);
  return updateSettings(packageRoot, requestedChannel, (settings) => {
    settings.profiles = { ...settings.profiles, [name]: { ...settings.agents } };
    settings.profile = name;
  });
}

/** Pone en la tabla los modelos de un perfil; null vuelve a los valores del paquete. */
export function activateProfile(packageRoot: string, name: string | null, requestedChannel?: string): string {
  return updateSettings(packageRoot, requestedChannel, (settings) => {
    if (name === null) {
      settings.agents = {};
      delete settings.profile;
      return;
    }
    settings.agents = { ...existing(settings, name) };
    settings.profile = name;
  });
}

/** Cambia el nombre de un perfil; si era el activo, lo sigue siendo. */
export function renameProfile(packageRoot: string, from: string, to: string, requestedChannel?: string): string {
  return updateSettings(packageRoot, requestedChannel, (settings) => {
    const profile = existing(settings, from);
    if (from === to) return;
    if (!validProfileName(to)) throw badName(to);
    if (Object.hasOwn(settings.profiles!, to)) throw new Error(`ya hay un perfil «${to}»`);
    delete settings.profiles![from];
    settings.profiles![to] = profile;
    if (settings.profile === from) settings.profile = to;
  });
}

/** Borra un perfil. Si era el activo, la tabla se queda como está, sin nombre. */
export function deleteProfile(packageRoot: string, name: string, requestedChannel?: string): string {
  return updateSettings(packageRoot, requestedChannel, (settings) => {
    existing(settings, name);
    delete settings.profiles![name];
    if (settings.profile === name) delete settings.profile;
  });
}

/**
 * Escribe de una vez lo que deja un panel: la tabla, el perfil activo, los perfiles y el esfuerzo de
 * Claude. Un uso o un esfuerzo a null vuelve al paquete; lo que no se nombra, y los usos que esta
 * versión no conoce, no se tocan.
 */
export function replaceModels(
  packageRoot: string,
  next: { agents: Partial<Record<Slot, ModelChoice | null>>; claude?: string | null } & ({ profile: string | null; profiles: Profiles } | { profile?: undefined; profiles?: undefined }),
  requestedChannel?: string,
): string {
  for (const [role, choice] of Object.entries(next.agents)) {
    if (choice && !validChoice(choice)) throw new Error(`modelo o esfuerzo inválido: ${role}`);
  }
  if (next.claude && !CLAUDE_EFFORT.includes(next.claude)) throw new Error(`esfuerzo de Claude inválido: ${next.claude}`);
  for (const [name, profile] of Object.entries(next.profiles ?? {})) {
    if (!validProfileName(name)) throw badName(name);
    if (!Object.values(profile).every(validChoice)) throw new Error(`modelo o esfuerzo inválido en el perfil «${name}»`);
  }
  if (next.profiles && next.profile !== null && !Object.hasOwn(next.profiles, next.profile)) throw new Error(`no hay ningún perfil «${next.profile}»`);
  return updateSettings(packageRoot, requestedChannel, (settings) => {
    for (const [role, choice] of Object.entries(next.agents)) {
      if (choice) settings.agents[role] = choice;
      else delete settings.agents[role];
    }
    if (next.claude) settings.claude = { effort: next.claude };
    else if (next.claude === null) delete settings.claude;
    if (!next.profiles) return;
    settings.profiles = Object.fromEntries(Object.entries(next.profiles).map(([name, profile]) => [name, { ...profile }]));
    if (next.profile === null) delete settings.profile;
    else settings.profile = next.profile;
  });
}

function updateSettings(packageRoot: string, requestedChannel: string | undefined, change: (settings: Settings) => void): string {
  const path = modelsPath(packageRoot, requestedChannel);
  const settings = readSettings(path);
  change(settings);
  // Una versión sin perfiles pudo cambiar la tabla con uno activo: manda la tabla.
  if (settings.profile !== undefined) settings.profiles = { ...settings.profiles, [settings.profile]: { ...settings.agents } };
  if (settings.profiles && Object.keys(settings.profiles).length === 0) delete settings.profiles;
  // Volver al paquete sin nada guardado no crea el fichero.
  if (!existsSync(path) && Object.keys(settings.agents).length === 0 && !settings.claude && !settings.profiles) return path;
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify(settings, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
  return path;
}
