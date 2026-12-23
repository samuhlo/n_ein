// =============================================================================
// [UI] PANEL DE MODELOS — /modelos
// Una tabla de usos con su modelo y su esfuerzo: la conversación en curso, el
// principal, cada clase de encargo y Claude. enter abre el catálogo, que se
// estrecha escribiendo. Nada se aplica ni se escribe hasta guardar. La tabla
// puede llevar nombre, un perfil: el activo va en el título y `p` pasa al
// siguiente, con sus modelos en las filas.
// =============================================================================
import {
  CLAUDE_EFFORT, loadModels, replaceModels, validProfileName, type ModelChoice, type Profiles, type Slot,
} from "../../pi-package/models.ts";
import { CLASSES } from "../../pi-package/router.ts";
import type { ModelInfo } from "./engine.ts";
import { windowed } from "./navigate.ts";
import { C, heading } from "./paint.ts";
import { field, fitKeys, plainFoot } from "./screen.ts";
import type { Key, Session, View } from "./session.ts";
import { clean, dropLast, limitRunes, pad, space, truncate, width as cells, wrap } from "./text.ts";

type Row = "sesion" | Slot | "claude";
type Agents = Partial<Record<Slot, ModelChoice>>;
/** `claude` vacío deja el esfuerzo a Claude Code, y `profile` vacío es una tabla sin nombre. */
type Table = { agents: Agents; claude: string; profile: string; profiles: Profiles };

/** El modelo virtual que elige uno por encargo: una clase no puede apuntar a él. */
const ROUTER = "nein/auto";
const THINKING = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
const MODEL_ID = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._:/+-]+$/;
const QUERY_LIMIT = 80;
const ORIGIN = 7;
/** La tabla sin nombre en la rueda de perfiles; ningún perfil puede llamarse así. */
const LOOSE = "/";

export type ModelsView = {
  catalog: ModelInfo[];
  rows: Row[];
  cursor: number;
  session: ModelChoice;
  sessionWas: ModelChoice;
  defaults: Agents;
  saved: Table;
  draft: Table;
  /** Por qué no se pueden editar los ajustes guardados; vacío si se puede. */
  broken: string;
  /** El catálogo abierto para la fila del cursor, con lo escrito y su propio cursor. */
  picking: boolean;
  query: string;
  pick: number;
  /** esc ya avisó de los cambios sin guardar, y por qué no se guardó. */
  warned: boolean;
  failure: string;
  /** El campo del nombre de un perfil, para guardar la tabla o renombrar el activo. */
  naming: "" | "save" | "rename";
  name: string;
  /** La tabla sin nombre que había al pasar a un perfil: se puede volver a ella. */
  loose: Agents | undefined;
};

const nameOf = (model: ModelInfo): string => `${model.provider}/${model.id}`;
const same = (a: ModelChoice | undefined, b: ModelChoice | undefined): boolean => a?.model === b?.model && a?.thinking === b?.thinking;
const shortModel = (model: string): string => model.slice(model.indexOf("/") + 1);
const slotsOf = (agents: Agents): Slot[] => Object.keys(agents) as Slot[];
const sameAgents = (a: Agents, b: Agents): boolean => slotsOf(a).length === slotsOf(b).length && slotsOf(a).every((slot) => same(a[slot], b[slot]));

// -----------------------------------------------------------------------------
// ABRIR
// -----------------------------------------------------------------------------

function stored(s: Session): { defaults: Agents; saved: Table } {
  const { packageRoot, channel } = s.options;
  const table = (models: ReturnType<typeof loadModels>): Record<Slot, ModelChoice> => ({ principal: models.principal, ...models.routing });
  const effective = loadModels(packageRoot, channel);
  const own = table(effective);
  return {
    defaults: table(loadModels(packageRoot, channel, { ignoreSettings: true })),
    saved: {
      agents: Object.fromEntries(effective.overridden.map((slot) => [slot, own[slot]])),
      claude: effective.claudeEffort ?? "", profile: effective.profile ?? "", profiles: effective.profiles,
    },
  };
}

export function openModels(s: Session): void {
  s.run(async () => {
    const [catalog, stats] = await Promise.all([s.engine.models(), s.engine.stats()]);
    const session = { model: stats.model, thinking: stats.thinking };
    let defaults: Agents = {}, saved: Table = { agents: {}, claude: "", profile: "", profiles: {} }, broken = "";
    const rows: Row[] = ["sesion"];
    if (s.options.packageRoot) {
      // Unos ajustes que no se entienden no impiden cambiar el modelo de la sesión.
      try {
        ({ defaults, saved } = stored(s));
        rows.push("principal", ...CLASSES, "claude");
      } catch (error) {
        broken = reasonOf(error);
      }
    }
    s.models = {
      catalog, rows, cursor: 0, session, sessionWas: session, defaults, saved, draft: structuredClone(saved), broken,
      picking: false, query: "", pick: 0, warned: false, failure: "", naming: "", name: "", loose: undefined,
    };
    s.focus = s.changes = false;
  });
}

// -----------------------------------------------------------------------------
// BORRADOR
// -----------------------------------------------------------------------------

const rowOf = (v: ModelsView): Row => v.rows[v.cursor] ?? "sesion";

/** Lo que la fila vale ahora: el borrador o, sin él, el valor del paquete. */
function choiceOf(v: ModelsView, row: Row): ModelChoice {
  if (row === "sesion") return v.session;
  return (row === "claude" ? undefined : v.draft.agents[row] ?? v.defaults[row]) ?? { model: "", thinking: "" };
}

function put(v: ModelsView, row: Row, choice: ModelChoice): void {
  if (row === "sesion") v.session = choice;
  else if (row !== "claude") v.draft.agents[row] = choice;
}

function changed(v: ModelsView, row: Row): boolean {
  if (row === "sesion") return !same(v.session, v.sessionWas);
  if (row === "claude") return v.draft.claude !== v.saved.claude;
  return !same(v.draft.agents[row], v.saved.agents[row]);
}

const profiled = (v: ModelsView): boolean => v.rows.length > 1;

/** Si cambió qué perfil está activo o lo que guarda otro; lo de dentro del activo ya lo marcan sus filas. */
function profileChanged({ draft, saved }: ModelsView): boolean {
  const names = Object.keys(draft.profiles);
  return draft.profile !== saved.profile || names.length !== Object.keys(saved.profiles).length
    || names.some((name) => !saved.profiles[name] || (name !== draft.profile && !sameAgents(draft.profiles[name]!, saved.profiles[name]!)));
}

const dirty = (v: ModelsView): boolean => v.rows.some((row) => changed(v, row)) || profileChanged(v);

function currentProfile({ draft }: ModelsView): string {
  return draft.profile || (slotsOf(draft.agents).length > 0 ? LOOSE : "");
}

/** Pone en las filas el perfil siguiente. Lo editado en el que se deja se queda en él, o apartado si no tenía nombre. */
function nextProfile(v: ModelsView): void {
  const { draft } = v, here = currentProfile(v);
  if (here === LOOSE) v.loose = { ...draft.agents };
  else if (here) draft.profiles[here] = { ...draft.agents } as Record<string, ModelChoice>;
  const wheel = ["", ...Object.keys(draft.profiles).sort(), ...(v.loose ? [LOOSE] : [])];
  const next = wheel[(wheel.indexOf(here) + 1) % wheel.length] ?? "";
  draft.agents = next === LOOSE ? { ...v.loose } : { ...draft.profiles[next] };
  draft.profile = next === LOOSE ? "" : next;
}

/** Cierra el campo del nombre: guarda la tabla como perfil o renombra el activo. Devuelve por qué no se pudo, o nada. */
function named(s: Session, v: ModelsView): string {
  const { draft } = v;
  const name = v.name.split(/\s+/).filter(Boolean).join(" ");
  if (!validProfileName(name)) return s.w.profileBadName;
  // Ni guardar como ni renombrar pisan otro perfil: se perdería sin haberlo visto.
  if (name !== draft.profile && draft.profiles[name]) return s.w.profileTaken(name);
  if (v.naming === "rename") {
    const kept = draft.profiles[draft.profile] ?? {};
    delete draft.profiles[draft.profile];
    draft.profiles[name] = kept;
  } else {
    draft.profiles[name] = { ...draft.agents } as Record<string, ModelChoice>;
    v.loose = undefined;
  }
  draft.profile = name;
  return "";
}

// De un modelo que Pi no lista no se sabe qué niveles admite: todos.
const levelsOf = (v: ModelsView, model: string): string[] => {
  const levels = v.catalog.find((known) => nameOf(known) === model)?.levels ?? [];
  return levels.length > 0 ? levels : THINKING;
};

/** El nivel más cercano al pedido: él mismo, el siguiente más alto que exista o el más alto que quede. */
function nearest(level: string, levels: string[]): string {
  if (levels.includes(level)) return level;
  const wanted = THINKING.indexOf(level);
  if (wanted < 0) return levels[0] ?? level;
  return THINKING.slice(wanted).find((candidate) => levels.includes(candidate)) ?? levels.at(-1) ?? level;
}

function cycle(v: ModelsView, row: Row, step: number): void {
  const turn = (scale: string[], at: number): string => scale[(at + step + scale.length) % scale.length] ?? "";
  if (row === "claude") {
    // El primer paso es dejárselo a Claude Code.
    const scale = ["", ...CLAUDE_EFFORT];
    v.draft.claude = turn(scale, Math.max(0, scale.indexOf(v.draft.claude)));
    return;
  }
  const { model, thinking } = choiceOf(v, row);
  if (!model) return;
  const levels = levelsOf(v, model), at = levels.indexOf(thinking);
  const next = at < 0 ? nearest(thinking, levels) : turn(levels, at);
  if (next !== thinking) put(v, row, { model, thinking: next });
}

function restore(v: ModelsView, row: Row): void {
  if (row === "sesion") v.session = v.sessionWas;
  else if (row === "claude") v.draft.claude = "";
  else delete v.draft.agents[row];
}

type Option = { model: ModelInfo; custom: boolean };

/** Los modelos que se ofrecen a la fila del cursor, estrechados por lo escrito. */
function optionsOf(v: ModelsView): Option[] {
  const row = rowOf(v), id = v.query.trim();
  const words = v.query.toLowerCase().split(/\s+/).filter(Boolean);
  const offered = v.catalog.filter((model) => nameOf(model) !== ROUTER || row === "sesion" || row === "principal");
  const list = offered
    .filter((model) => words.every((word) => `${nameOf(model)} ${model.name}`.toLowerCase().includes(word)))
    .map((model) => ({ model, custom: false }));
  // Un id con forma de proveedor/modelo que Pi no lista se puede usar tal cual.
  if (MODEL_ID.test(id) && id !== ROUTER && !offered.some((model) => nameOf(model) === id)) {
    const at = id.indexOf("/");
    list.push({ model: { provider: id.slice(0, at), id: id.slice(at + 1), name: "", context: 0, levels: [] }, custom: true });
  }
  return list;
}

/** Cambia lo escrito. El cursor va a la primera coincidencia o, sin nada escrito, al modelo que la fila ya tiene. */
function filter(v: ModelsView, query: string): void {
  v.query = limitRunes(query, QUERY_LIMIT);
  const { model } = choiceOf(v, rowOf(v));
  v.pick = v.query ? 0 : Math.max(0, optionsOf(v).findIndex((option) => nameOf(option.model) === model));
}

// -----------------------------------------------------------------------------
// GUARDAR
// -----------------------------------------------------------------------------

function savedValue(s: Session, v: ModelsView, row: Row): string {
  if (row === "claude") return v.draft.claude || s.w.claudeDefault;
  const drafted = row === "sesion" ? undefined : v.draft.agents[row];
  return drafted ? `${drafted.model} · ${drafted.thinking}` : s.w.packageValue;
}

// Qué fichero es ya se sabe, y su ruta no cabe en una línea: queda lo que falla dentro de él.
const reasonOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^(models\.json inválido): .*?(?: \(([^()]+)\))?$/, (_, what: string, where?: string) => (where ? `${what}: ${where}` : what));

const profileName = (s: Session, name: string): string => (name === LOOSE ? s.w.profileLoose : name || s.w.profilePackage);

/** Escribe las filas cambiadas y aplica la de la sesión. Si no se puede escribir, el panel sigue abierto con el motivo. */
function save(s: Session, v: ModelsView): void {
  const { draft } = v, profiles = profileChanged(v);
  const rows = v.rows.filter((row): row is Slot | "claude" => row !== "sesion");
  // Con otro perfil activo la tabla entera es otra: se escriben todas sus filas y se anuncia el perfil.
  const writes = rows.filter((row) => changed(v, row) || (profiles && row !== "claude"));
  const told = rows.filter((row) => changed(v, row) && (!profiles || row === "claude"));
  if (writes.length > 0 || profiles) {
    const agents = Object.fromEntries(writes.filter((row) => row !== "claude").map((row) => [row, draft.agents[row as Slot] ?? null]));
    const table = { agents, claude: writes.includes("claude") ? draft.claude || null : undefined };
    try {
      replaceModels(s.options.packageRoot, profiles ? { ...table, profile: draft.profile || null, profiles: draft.profiles } : table, s.options.channel);
    } catch (error) {
      v.failure = reasonOf(error);
      return;
    }
    if (profiles) s.note("info", s.w.profileSaved(profileName(s, currentProfile(v))));
    for (const row of told) {
      const when = s.w.modelWhen[row === "principal" || row === "claude" ? row : "clase"] ?? "";
      s.note("info", s.w.modelSaved(s.w.modelRows[row] ?? row, savedValue(s, v, row), when));
    }
  }
  s.models = undefined;
  if (same(v.session, v.sessionWas)) return;
  const { model, thinking } = v.session;
  s.run(async () => {
    if (model !== v.sessionWas.model) await s.engine.setModel(model.slice(0, model.indexOf("/")), shortModel(model));
    await s.engine.setThinking(thinking);
    // Un modelo puesto a mano sustituye al enrutador: su última elección ya no es la que responde.
    s.route = undefined;
    s.say("info", s.w.modelSet(model, thinking));
    s.measure();
  });
}

// -----------------------------------------------------------------------------
// TECLAS
// -----------------------------------------------------------------------------

function tableKey(s: Session, v: ModelsView, name: string): void {
  const { warned } = v, row = rowOf(v);
  v.warned = false;
  v.failure = "";
  switch (name) {
    case "esc":
      // Lo cambiado no se pierde con una tecla suelta: la primera vez avisa.
      if (dirty(v) && !warned) v.warned = true;
      else s.models = undefined;
      return;
    case "up": case "k": v.cursor = Math.max(0, v.cursor - 1); return;
    case "down": case "j": v.cursor = Math.min(v.rows.length - 1, v.cursor + 1); return;
    case "e": case "right": return cycle(v, row, 1);
    case "left": return cycle(v, row, -1);
    case "r": return restore(v, row);
    case "enter":
      // Claude usa el modelo de Claude Code: en su fila solo hay esfuerzo.
      if (row === "claude") return cycle(v, row, 1);
      v.picking = true;
      return filter(v, "");
    case "s": case "ctrl+s": return save(s, v);
  }
  if (!profiled(v)) return;
  if (name === "p") nextProfile(v);
  else if (name === "g") { v.naming = "save"; v.name = ""; }
  else if (name === "n" && v.draft.profile) { v.naming = "rename"; v.name = v.draft.profile; }
  else if (name === "x" && v.draft.profile) {
    // Borrar el activo deja la tabla como está, sin nombre.
    delete v.draft.profiles[v.draft.profile];
    v.draft.profile = "";
  }
}

function nameKey(s: Session, v: ModelsView, { name, text }: Key): void {
  v.failure = "";
  if (name === "esc") v.naming = "";
  else if (name === "enter") { v.failure = named(s, v); if (!v.failure) v.naming = ""; }
  else if (name === "backspace") v.name = dropLast(v.name);
  else if (name === "ctrl+u") v.name = "";
  else if (text) v.name = limitRunes(v.name + clean(text), QUERY_LIMIT);
}

function pickKey(v: ModelsView, { name, text }: Key): void {
  const options = optionsOf(v), row = rowOf(v);
  if (name === "esc") v.picking = false;
  else if (name === "up") v.pick = Math.max(0, v.pick - 1);
  else if (name === "down") v.pick = Math.min(Math.max(0, options.length - 1), v.pick + 1);
  else if (name === "enter") {
    const chosen = options[v.pick];
    if (!chosen) return;
    // El esfuerzo que tenía la fila se conserva, ajustado a lo que el modelo nuevo admite.
    const model = nameOf(chosen.model);
    put(v, row, { model, thinking: nearest(choiceOf(v, row).thinking || "medium", levelsOf(v, model)) });
    v.picking = false;
  } else if (name === "backspace") { if (v.query) filter(v, dropLast(v.query)); }
  else if (name === "ctrl+u") filter(v, "");
  else if (text) filter(v, v.query + clean(text));
}

// -----------------------------------------------------------------------------
// PINTAR
// -----------------------------------------------------------------------------

const BAR = THINKING.length + 1;

// Con sitio: modelo, barra de esfuerzo y origen; al estrecharse se van el origen y después la barra.
function columnsOf(width: number): { label: number; model: number; level: number; bar: boolean; origin: boolean; gap: string } {
  if (width >= 64) return { label: 11, level: 11, bar: true, origin: true, gap: "  ", model: width - 11 - 2 - 2 - BAR - 11 - 2 - ORIGIN - 2 };
  if (width >= 50) return { label: 11, level: 11, bar: true, origin: false, gap: "  ", model: width - 11 - 2 - 2 - BAR - 11 - 2 };
  return { label: 9, level: 7, bar: false, origin: false, gap: " ", model: Math.max(4, width - 9 - 1 - 1 - 7 - 2) };
}

function effortBar(s: Session, level: string, scale: string[]): string {
  const filled = scale.indexOf(level) + 1;
  return `${s.p.fg(C.concrete, "▰".repeat(filled))}${s.p.fg(C.structure, "▱".repeat(scale.length - filled))}${space(THINKING.length - scale.length)} `;
}

function titleLine(s: Session, v: ModelsView, width: number): string {
  const p = s.p;
  let title = heading(p, 1, s.w.modelsHeading);
  if (!profiled(v)) return title;
  title += `  ${p.fg(C.faint, s.w.profileLabel)} ${p.fg(C.concrete, profileName(s, currentProfile(v)))}`;
  if (profileChanged(v)) title += ` ${p.fg(C.yellow, "•")}`;
  const keys = v.draft.profile ? s.w.keysProfileNamed : s.w.keysProfile;
  const room = width - cells(title) - 3;
  if (room >= cells(keys.split(" · ")[0] ?? "")) title += `   ${p.fg(C.faint, fitKeys(keys, room))}`;
  return truncate(title, width);
}

function rowLine(s: Session, v: ModelsView, row: Row, width: number): string {
  const p = s.p, w = s.w, columns = columnsOf(width);
  const label = pad(w.modelRows[row] ?? row, columns.label);
  let model: string, level: string, scale = THINKING, held: string, origin: string;
  if (row === "claude") {
    held = v.draft.claude;
    scale = CLAUDE_EFFORT;
    model = p.fg(C.faint, pad(w.claudeModel, columns.model));
    level = held || (columns.bar ? w.effortDefault : w.effortShort);
    origin = held ? w.originSaved : w.originClaude;
  } else {
    const choice = choiceOf(v, row);
    const routed = `${choice.model} → ${shortModel(s.route?.model ?? "")}`;
    // Con el enrutador se ve a quién le tocó este encargo. Si un nombre no cabe, lo que lo distingue es su id.
    let name = choice.model || "–";
    if (row === "sesion" && name === ROUTER && s.route && !changed(v, row) && cells(routed) <= columns.model) name = routed;
    else if (cells(name) > columns.model) name = shortModel(name);
    model = p.fg(C.concrete, pad(name, columns.model));
    level = held = choice.thinking;
    origin = row === "sesion" ? w.originNow : v.draft.agents[row] ? w.originSaved : w.originPackage;
  }
  const effort = (columns.bar ? effortBar(s, held, scale) : "") + p.fg(C.concrete, pad(level, columns.level));
  const parts = [row === rowOf(v) ? p.bold(p.fg(C.concrete, label)) : p.fg(C.muted, label), model, effort];
  if (columns.origin) parts.push(p.fg(C.faint, pad(origin, ORIGIN)));
  return (parts.join(columns.gap) + (changed(v, row) ? ` ${p.fg(C.yellow, "•")}` : "")).replace(/ +$/, "");
}

function tableBody(s: Session, v: ModelsView, width: number, rows: number): { lines: string[]; marked: number } {
  const p = s.p, w = s.w, columns = columnsOf(width);
  const lines = [titleLine(s, v, width), ""];
  // En estrecho las tres columnas se explican solas y la fila de cabecera no cabe entera.
  if (columns.bar) {
    const head = [pad(w.colUse, columns.label), pad(w.colModel, columns.model), pad(w.colEffort, BAR + columns.level), ...(columns.origin ? [w.colOrigin] : [])];
    lines.push(p.fg(C.faint, head.join(columns.gap).replace(/ +$/, "")));
  }
  const marked = lines.length + v.cursor;
  for (const row of v.rows) lines.push(rowLine(s, v, row, width));
  if (v.broken) lines.push("", ...wrap(w.modelsBroken(v.broken), width).map((line) => p.fg(C.muted, line)));
  return windowed(lines, marked, rows);
}

function contextLabel(tokens: number): string {
  if (tokens <= 0) return "";
  if (tokens < 1_000_000) return `${Math.floor(tokens / 1_000)}K`;
  return `${tokens % 1_000_000 === 0 ? tokens / 1_000_000 : (tokens / 1_000_000).toFixed(1)}M`;
}

const CONTEXT = 5;

function catalogBody(s: Session, v: ModelsView, width: number, rows: number): { lines: string[]; marked: number } {
  const p = s.p, w = s.w, row = rowOf(v), options = optionsOf(v);
  const position = options.length > 0 ? ` · ${w.position(Math.min(v.pick, options.length - 1) + 1, options.length)}` : "";
  const title = heading(p, 2, w.pickHeading) + p.fg(C.faint, `  ${w.pickFor(w.modelRows[row] ?? row)}`) + p.fg(C.faint, position);
  const lines = [truncate(title, width), ""];
  if (options.length === 0) return { lines: [...lines, p.fg(C.faint, w.noMatches)], marked: -1 };
  const listed = options.filter((option) => !option.custom).map((option) => option.model);
  // Al estrecharse se van el nombre, la marca de «actual» y el contexto; el id se ve entero mientras quepa,
  // porque dos proveedores pueden servir el mismo modelo.
  const ids = Math.max(0, ...listed.map((model) => cells(nameOf(model))));
  const mark = 2 + cells(w.current);
  const showContext = ids + 2 + CONTEXT <= width, showMark = ids + 2 + CONTEXT + mark <= width;
  const names = Math.min(Math.max(0, ...listed.map((model) => cells(model.name))), width - ids - 2 - 2 - CONTEXT - mark);
  const current = choiceOf(v, row).model;
  const room = Math.max(1, rows - lines.length);
  const top = Math.max(0, Math.min(v.pick - Math.floor(room / 2), options.length - room));
  let marked = -1;
  for (const [offset, { model, custom }] of options.slice(top, top + room).entries()) {
    const focus = top + offset === v.pick;
    if (focus) marked = lines.length;
    if (custom) { lines.push(p.fg(C.concrete, truncate(w.customModel(nameOf(model)), width))); continue; }
    const id = pad(nameOf(model), Math.min(ids, width)), slash = id.indexOf("/") + 1;
    const rest = p.fg(C.concrete, id.slice(slash));
    let line = p.fg(C.faint, id.slice(0, slash)) + (focus ? p.bold(rest) : rest);
    if (names >= 8) line += `  ${p.fg(C.muted, pad(model.name, names))}`;
    if (showContext) line += `  ${p.fg(C.faint, contextLabel(model.context).padStart(CONTEXT))}`;
    if (showMark && nameOf(model) === current) line += `  ${p.fg(C.faint, w.current)}`;
    lines.push(line.replace(/ +$/, ""));
  }
  return { lines, marked };
}

function hintOf(s: Session, v: ModelsView): string {
  const row = rowOf(v);
  // Con el enrutador, la fila de la sesión dice quién responde ahora de verdad.
  if (row === "sesion" && s.route && !changed(v, row)) return `${s.w.answering(shortModel(s.route.model), s.route.thinking, s.route.job)} · ${s.w.sessionShort}`;
  return s.w.modelHints[row] ?? "";
}

export const modelsLayer: View = {
  title: (s) => s.w.modelsTitle,
  key(s, key) {
    const v = s.models!;
    if (v.picking) pickKey(v, key);
    else if (v.naming) nameKey(s, v, key);
    else tableKey(s, v, key.name);
  },
  paste(s, text) {
    const v = s.models!, line = clean(text).split(/\s+/).filter(Boolean).join(" ");
    if (v.picking) filter(v, v.query + line);
    else if (v.naming) v.name = limitRunes(v.name + line, QUERY_LIMIT);
  },
  // La rueda mueve el cursor del panel, como las flechas.
  wheel: (s, step) => modelsLayer.key(s, { name: step < 0 ? "up" : "down", text: "" }),
  body: (s, width, rows) => (s.models!.picking ? catalogBody : tableBody)(s, s.models!, width, rows),
  foot(s, width, across) {
    const v = s.models!, p = s.p, w = s.w, room = Math.max(1, width - 2);
    if (v.picking) return plainFoot(s, width, across, [field(s, v.query, w.filterHint, width), ""], w.keysPick);
    const failure = v.failure && `  ${p.fg(C.removed, truncate(`× ${v.failure}`, room))}`;
    if (v.naming) return plainFoot(s, width, across, [field(s, v.name, w.profileNameHint, width), failure], w.keysProfileName);
    const hint = v.warned ? p.fg(C.concrete, truncate(w.unsaved, room)) : p.fg(C.faint, truncate(hintOf(s, v), room));
    return plainFoot(s, width, across, [failure || `  ${hint}`, ""], w.keysModels);
  },
};
