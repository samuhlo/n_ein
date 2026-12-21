// =============================================================================
// [UI] SELECTOR DE MODELOS — /nein:models
// Abre el panel de modelos sobre la conversación: el principal, el modelo de
// cada clase de encargo y el esfuerzo de Claude. Pi aporta el catálogo real y
// lo elegido se guarda en models.json del canal, fuera del código instalado.
// =============================================================================

import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { loadModels, replaceModels, saveClaudeEffort, saveModelChoice, validProfileName } from "../models.ts";
import { painter } from "./brand.ts";
import {
  ModelsPanel, profilesChanged, tableOf,
  type Draft, type ModelChoice, type ModelRole, type PanelKit, type PanelResult, type PanelSlot, type ProfileDraft,
} from "./models-panel.ts";

const SLOTS: PanelSlot[] = [
  { key: "principal", label: "principal" },
  { key: "mecanico", label: "mecánico" },
  { key: "ordinario", label: "ordinario" },
  { key: "riesgo", label: "riesgo" },
  { key: "abierto", label: "abierto" },
];
const slots = (): PanelSlot[] => SLOTS;
const LABELS = Object.fromEntries(SLOTS.map((slot) => [slot.key, slot.label]));
const ROLES = SLOTS.map((slot) => slot.key);
type SavedProfiles = Pick<ProfileDraft, "active" | "profiles">;

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

function savedDraft(): { saved: Draft; defaults: Record<ModelRole, ModelChoice>; profiles: SavedProfiles } {
  const effective = loadModels(packageRoot);
  const fromPackage = loadModels(packageRoot, undefined, { ignoreSettings: true });
  const saved = { claude: effective.claudeEffort } as Draft;
  const defaults = {} as Record<ModelRole, ModelChoice>;
  // Una clase vive en la tabla de enrutado; el principal, en su propio campo.
  const pick = (models: typeof effective, key: string): ModelChoice => (key in models.routing ? models.routing[key as never] : models[key as "principal"]);
  for (const { key } of slots()) {
    saved[key] = effective.overridden.includes(key as never) ? pick(effective, key) : null;
    defaults[key] = pick(fromPackage, key);
  }
  return { saved, defaults, profiles: { active: effective.profile, profiles: effective.profiles } };
}

/** Guarda la tabla del borrador con un nombre o renombra el perfil activo; lanza si el nombre no vale. */
function named(mode: "save" | "rename", name: string, draft: Draft, profiles: ProfileDraft): ProfileDraft {
  if (!validProfileName(name)) throw new Error(`nombre de perfil inválido: «${name}» (letras, cifras, espacios y _.-, hasta 24; «paquete» está reservado)`);
  // Ni guardar como ni renombrar pisan otro perfil: se perdería sin haberlo visto.
  if (name !== profiles.active && Object.hasOwn(profiles.profiles, name)) throw new Error(`ya hay un perfil «${name}»`);
  if (mode === "save" || profiles.active === null) {
    // La tabla ya tiene nombre: no queda ninguna suelta a la que volver.
    return { active: name, profiles: { ...profiles.profiles, [name]: tableOf(draft, ROLES) }, loose: null };
  }
  if (name === profiles.active) return profiles;
  const { [profiles.active]: renamed, ...rest } = profiles.profiles;
  return { active: name, profiles: { ...rest, [name]: renamed! }, loose: profiles.loose };
}

function persist(saved: Draft, draft: Draft, savedProfiles: SavedProfiles, profiles: ProfileDraft): string[] {
  const applied: string[] = [];
  // [DATA] Con otro perfil activo la tabla entera es otra: se escribe de una vez y se anuncia el perfil, no cada fila.
  const switched = profilesChanged(profiles, savedProfiles);
  if (switched) {
    const table = tableOf(draft, ROLES);
    replaceModels(packageRoot, {
      agents: Object.fromEntries(ROLES.map((role) => [role, table[role] ?? null])),
      profile: profiles.active,
      profiles: profiles.profiles,
    });
    const name = profiles.active ?? (Object.keys(table).length > 0 ? "sin nombre" : "paquete");
    applied.push(`perfil: ${name} (clases en el próximo encargo; principal al reiniciar Pi)`);
  }
  for (const { key: role } of switched ? [] : slots()) {
    if (JSON.stringify(saved[role]) === JSON.stringify(draft[role])) continue;
    const choice = draft[role];
    const selected = choice && typeof choice === "object" ? choice : null;
    saveModelChoice(packageRoot, role as never, selected);
    const value = selected ? `${selected.model} · ${selected.thinking}` : "valor del paquete";
    applied.push(`${LABELS[role]}: ${value} (${role === "principal" ? "reinicia Pi" : "próximo encargo"})`);
  }
  if (saved.claude !== draft.claude) {
    saveClaudeEffort(packageRoot, draft.claude);
    applied.push(`claude: ${draft.claude ?? "esfuerzo por defecto"} (al abrir Claude)`);
  }
  return applied;
}

export async function openModels(ctx: ExtensionContext, kit: PanelKit): Promise<void> {
  if (!ctx.hasUI) {
    ctx.ui.notify("Abre la TUI de Pi para usar /nein:models.", "warning");
    return;
  }
  let state;
  try {
    state = savedDraft();
  } catch (error) {
    ctx.ui.notify(`[ERR] :: MODELS_BAD :: reason: ${error instanceof Error ? error.message : String(error)}`, "warning");
    return;
  }
  const models = (await ctx.modelRegistry.getAvailable())
    .map((model) => `${model.provider}/${model.id}`)
    .sort((left, right) => left.localeCompare(right));
  if (models.length === 0) ctx.ui.notify("Catálogo vacío en este hogar de Pi; /login lo habilita.", "warning");

  let draft: Draft = { ...state.saved };
  let profiles: ProfileDraft = { ...state.profiles, loose: null };
  // El id personalizado necesita el input nativo de Pi: el panel se cierra, se pregunta y se reabre con el borrador.
  while (true) {
    const result = await ctx.ui.custom<PanelResult>(
      (tui, _theme, _keybindings, done) => new ModelsPanel(slots(), draft, state.defaults, state.saved, models, kit, painter(), done, () => tui.requestRender(), profiles, state.profiles),
      { overlay: true, overlayOptions: { anchor: "center", width: "80%", minWidth: 70, maxHeight: "85%" } },
    );
    if (result.kind === "cancel") return;
    ({ draft, profiles } = result);
    if (result.kind === "name") {
      const name = (await ctx.ui.input(result.mode === "save" ? "Nombre del perfil" : "Nuevo nombre del perfil"))?.trim().replace(/\s+/g, " ");
      if (!name) continue;
      try {
        profiles = named(result.mode, name, draft, profiles);
      } catch (error) {
        ctx.ui.notify(error instanceof Error ? error.message : String(error), "warning");
      }
      continue;
    }
    if (result.kind === "custom") {
      const model = (await ctx.ui.input("Id proveedor/modelo"))?.trim();
      if (model) {
        const choice = draft[result.role];
        const current = choice && typeof choice === "object" ? choice : state.defaults[result.role];
        draft = { ...draft, [result.role]: { model, thinking: current.thinking } };
      }
      continue;
    }
    try {
      const applied = persist(state.saved, draft, state.profiles, profiles);
      ctx.ui.notify(applied.length ? applied.join("\n") : "Sin cambios.", "info");
    } catch (error) {
      ctx.ui.notify(`[ERR] :: MODELS_BAD :: reason: ${error instanceof Error ? error.message : String(error)}`, "warning");
    }
    return;
  }
}

export default function (pi: ExtensionAPI): void {
  const panel: Parameters<ExtensionAPI["registerCommand"]>[1] = {
    description: "Modelo y esfuerzo del principal y de cada clase de encargo (mecánico, ordinario, riesgo, abierto); esfuerzo de Claude",
    handler: async (_args, ctx) => {
      const { matchesKey, truncateToWidth, visibleWidth } = await import("@earendil-works/pi-tui");
      await openModels(ctx, { matchesKey: (data, key) => matchesKey(data, key as never), truncateToWidth, visibleWidth });
    },
  };
  pi.registerCommand("nein:models", panel);
  pi.registerCommand("modelos", panel);
}
