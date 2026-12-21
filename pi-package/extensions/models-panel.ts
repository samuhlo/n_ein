// =============================================================================
// [UI] PANEL DE MODELOS — /nein:models
// Tabla de usos con modelo y esfuerzo, como el panel de Ein: `e` cicla el
// esfuerzo en la fila, enter abre el buscador de modelos y nada se escribe
// hasta guardar. Claude solo tiene esfuerzo: su modelo es el de Claude Code.
// La tabla puede guardarse con un nombre: un perfil. El activo va en el título
// y `p` pasa al siguiente, con sus modelos en las filas.
// Módulo puro: recibe las utilidades de pi-tui para poder probarse sin Pi.
// =============================================================================

import { COLORS, heading, type Painter } from "./brand.ts";

export type PanelKit = {
  matchesKey(data: string, key: string): boolean;
  truncateToWidth(text: string, width: number, ellipsis?: string): string;
  visibleWidth(text: string): number;
};

// Cada fila con modelo es un uso: el principal o una clase de encargo.
export type ModelRole = string;
export type Role = ModelRole | "claude";
export type PanelSlot = { key: ModelRole; label: string };
export type ModelChoice = { model: string; thinking: string };
/** null en un rol = valor del paquete (o de Claude Code); lo que se guarda al final. */
export type Draft = { [slot: string]: ModelChoice | string | null; claude: string | null };
export type Table = Record<ModelRole, ModelChoice>;
/**
 * Los perfiles del borrador: cuál está activo (null: el paquete o una tabla sin nombre), lo que
 * guarda cada uno y, apartada, la tabla sin nombre que había al pasar a un perfil.
 */
export type ProfileDraft = { active: string | null; profiles: Record<string, Table>; loose: Table | null };
export type PanelResult =
  | { kind: "save"; draft: Draft; profiles: ProfileDraft }
  | { kind: "cancel" }
  | { kind: "custom"; role: ModelRole; draft: Draft; profiles: ProfileDraft }
  // El nombre se pide con el input de Pi: el panel se cierra y vuelve con el borrador.
  | { kind: "name"; mode: "save" | "rename"; draft: Draft; profiles: ProfileDraft };

/** Si cambió qué perfil está activo o lo que guarda alguno de los otros; lo del activo ya lo marcan sus filas. */
export function profilesChanged(draft: Pick<ProfileDraft, "active" | "profiles">, saved: Pick<ProfileDraft, "active" | "profiles">): boolean {
  const names = Object.keys(draft.profiles);
  if (draft.active !== saved.active || names.length !== Object.keys(saved.profiles).length) return true;
  return names.some((name) => !Object.hasOwn(saved.profiles, name)
    || (name !== draft.active && !sameTable(draft.profiles[name]!, saved.profiles[name]!)));
}

function sameTable(left: Table, right: Table): boolean {
  const roles = Object.keys(left);
  return roles.length === Object.keys(right).length
    && roles.every((role) => left[role]!.model === right[role]?.model && left[role]!.thinking === right[role]?.thinking);
}

/** La tabla que hay en las filas: solo los usos con ajuste. */
export function tableOf(draft: Draft, roles: ModelRole[]): Table {
  const table: Table = {};
  for (const role of roles) {
    const value = draft[role];
    if (value && typeof value === "object") table[role] = value;
  }
  return table;
}

export const THINKING = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
export const CLAUDE_EFFORT = ["low", "medium", "high", "xhigh", "max"];
export const CUSTOM_MODEL = "id de modelo personalizado…";
// Puestos de la rueda de perfiles que no son un perfil guardado; ningún nombre puede valer esto.
const PACKAGE = "";
const LOOSE = "/";

const VISIBLE_MODELS = 10;

export class ModelsPanel {
  private cursor = 0;
  private picking: ModelRole | null = null;
  private query = "";
  private pickCursor = 0;
  private readonly rows: Role[];
  private readonly roles: ModelRole[];
  private readonly labels: Record<Role, string>;
  private readonly SAVE: number;
  private readonly CANCEL: number;

  constructor(
    slots: PanelSlot[],
    private draft: Draft,
    private readonly defaults: Record<ModelRole, ModelChoice>,
    private readonly saved: Draft,
    private readonly models: string[],
    private readonly kit: PanelKit,
    private readonly p: Painter,
    private readonly done: (result: PanelResult) => void,
    private readonly requestRender: () => void = () => {},
    private profiles: ProfileDraft = { active: null, profiles: {}, loose: null },
    private readonly savedProfiles: Pick<ProfileDraft, "active" | "profiles"> = { active: null, profiles: {} },
  ) {
    this.roles = slots.map((slot) => slot.key);
    this.rows = [...this.roles, "claude"];
    this.labels = Object.fromEntries([...slots.map((slot) => [slot.key, slot.label]), ["claude", "claude"]]);
    this.SAVE = this.rows.length;
    this.CANCEL = this.rows.length + 1;
  }

  private effective(role: ModelRole): ModelChoice {
    const value = this.draft[role];
    return value && typeof value === "object" ? value : this.defaults[role]!;
  }

  // [FLOW] La rueda de perfiles: el paquete, los guardados por orden y, si la hay, la tabla sin nombre.
  private wheel(): string[] {
    const hasTable = Object.keys(tableOf(this.draft, this.roles)).length > 0;
    const loose = this.profiles.loose !== null || (this.profiles.active === null && hasTable);
    return [PACKAGE, ...Object.keys(this.profiles.profiles).sort((left, right) => left.localeCompare(right)), ...(loose ? [LOOSE] : [])];
  }

  private current(): string {
    if (this.profiles.active !== null) return this.profiles.active;
    return Object.keys(tableOf(this.draft, this.roles)).length > 0 ? LOOSE : PACKAGE;
  }

  private profileName(): string {
    const here = this.current();
    return here === PACKAGE ? "paquete" : here === LOOSE ? "sin nombre" : here;
  }

  // Lo editado en el perfil que se deja no se pierde: se queda en su perfil del borrador, o apartado si no tenía nombre.
  private nextProfile(): void {
    const wheel = this.wheel();
    const here = this.current();
    const table = tableOf(this.draft, this.roles);
    let { profiles, loose } = this.profiles;
    if (here === LOOSE) loose = table;
    else if (here !== PACKAGE) profiles = { ...profiles, [here]: table };
    const next = wheel[(wheel.indexOf(here) + 1) % wheel.length]!;
    const target: Table = next === PACKAGE ? {} : next === LOOSE ? loose ?? {} : profiles[next]!;
    this.profiles = { active: next === PACKAGE || next === LOOSE ? null : next, profiles, loose };
    this.draft = { ...this.draft, ...Object.fromEntries(this.roles.map((role) => [role, target[role] ?? null])) };
  }

  private deleteProfile(): void {
    const { active, profiles, loose } = this.profiles;
    if (active === null) return;
    const { [active]: _removed, ...rest } = profiles;
    this.profiles = { active: null, profiles: rest, loose };
  }

  private options(): string[] {
    const query = this.query.trim().toLowerCase();
    const all = [...this.models, CUSTOM_MODEL];
    return query ? all.filter((option) => option.toLowerCase().includes(query)) : all;
  }

  private cycleEffort(role: Role): void {
    if (role === "claude") {
      // null = por defecto de Claude Code, el primer paso del ciclo.
      const cycle = [null, ...CLAUDE_EFFORT];
      this.draft = { ...this.draft, claude: cycle[(cycle.indexOf(this.draft.claude) + 1) % cycle.length] };
      return;
    }
    const current = this.effective(role);
    const next = THINKING[(THINKING.indexOf(current.thinking) + 1) % THINKING.length];
    this.draft = { ...this.draft, [role]: { model: current.model, thinking: next } };
  }

  handleInput(data: string): void {
    const key = (name: string) => this.kit.matchesKey(data, name);
    if (this.picking) {
      const options = this.options();
      if (key("escape")) { this.picking = null; this.query = ""; }
      else if (key("up")) this.pickCursor = Math.max(0, this.pickCursor - 1);
      else if (key("down")) this.pickCursor = Math.min(options.length - 1, this.pickCursor + 1);
      else if (key("enter")) {
        const chosen = options[this.pickCursor];
        const role = this.picking;
        if (chosen === CUSTOM_MODEL) { this.done({ kind: "custom", role, draft: this.draft, profiles: this.profiles }); return; }
        if (chosen) this.draft = { ...this.draft, [role]: { model: chosen, thinking: this.effective(role).thinking } };
        this.picking = null; this.query = "";
      } else if (key("backspace")) { this.query = [...this.query].slice(0, -1).join(""); this.pickCursor = 0; }
      else if ([...data].length === 1 && data >= " " && data !== "\x7f") { this.query += data; this.pickCursor = 0; }
      this.requestRender();
      return;
    }
    const role = this.rows[this.cursor];
    if (key("escape") || data === "q") { this.done({ kind: "cancel" }); return; }
    if (key("ctrl+s")) { this.done({ kind: "save", draft: this.draft, profiles: this.profiles }); return; }
    if (data === "g") { this.done({ kind: "name", mode: "save", draft: this.draft, profiles: this.profiles }); return; }
    if (data === "n" && this.profiles.active !== null) { this.done({ kind: "name", mode: "rename", draft: this.draft, profiles: this.profiles }); return; }
    if (key("up") || data === "k") this.cursor = Math.max(0, this.cursor - 1);
    else if (key("down") || data === "j") this.cursor = Math.min(this.CANCEL, this.cursor + 1);
    else if (data === "e" && role) this.cycleEffort(role);
    else if (data === "r" && role) this.draft = { ...this.draft, [role]: null };
    else if (data === "p") this.nextProfile();
    // Borrar el activo deja la tabla como está, sin nombre.
    else if (data === "x") this.deleteProfile();
    else if (key("enter")) {
      if (this.cursor === this.SAVE) { this.done({ kind: "save", draft: this.draft, profiles: this.profiles }); return; }
      if (this.cursor === this.CANCEL) { this.done({ kind: "cancel" }); return; }
      if (role === "claude") this.cycleEffort(role);
      else if (role) {
        this.picking = role;
        this.query = "";
        this.pickCursor = Math.max(0, this.options().indexOf(this.effective(role).model));
      }
    }
    this.requestRender();
  }

  private bar(level: string | null, scale: string[]): string {
    const filled = level === null ? 0 : scale.indexOf(level) + 1;
    // Todas las barras ocupan lo mismo: la de Claude tiene menos niveles, pero la columna no se mueve.
    const pad = " ".repeat(THINKING.length - scale.length);
    return this.p.fg(COLORS.concrete, "▰".repeat(filled)) + this.p.fg(COLORS.structure, "▱".repeat(scale.length - filled)) + pad;
  }

  private changed(role: Role): boolean {
    return JSON.stringify(this.draft[role]) !== JSON.stringify(this.saved[role]);
  }

  private tableLines(width: number): string[] {
    const p = this.p;
    const modelWidth = Math.max(14, Math.min(34, width - 47));
    const lines = [
      p.fg(COLORS.muted, `   ${"USO".padEnd(15)}${"MODELO".padEnd(modelWidth + 2)}ESFUERZO`),
      p.fg(COLORS.structure, `   ${"─".repeat(Math.max(10, width - 6))}`),
    ];
    this.rows.forEach((role, index) => {
      const focus = index === this.cursor;
      const pointer = focus ? p.fg(COLORS.yellow, "▸") : " ";
      const label = (focus ? p.bold(p.fg(COLORS.concrete, this.labels[role]!.padEnd(15))) : p.fg(COLORS.muted, this.labels[role]!.padEnd(15)));
      let model: string, effort: string, origin: string;
      if (role === "claude") {
        model = p.fg(COLORS.faint, "el de Claude Code".padEnd(modelWidth + 2));
        effort = `${this.bar(this.draft.claude, CLAUDE_EFFORT)} ${p.fg(COLORS.concrete, (this.draft.claude ?? "por defecto").padEnd(13))}`;
        origin = this.draft.claude === null ? "claude code" : "ajuste";
      } else {
        const choice = this.effective(role);
        model = p.fg(COLORS.concrete, this.kit.truncateToWidth(choice.model, modelWidth, "…").padEnd(modelWidth + 2));
        effort = `${this.bar(choice.thinking, THINKING)} ${p.fg(COLORS.concrete, choice.thinking.padEnd(13))}`;
        origin = this.draft[role] === null ? "paquete" : "ajuste";
      }
      const pending = this.changed(role) ? p.fg(COLORS.yellow, " •") : "";
      lines.push(` ${pointer} ${label}${model}${effort}${p.fg(COLORS.faint, origin)}${pending}`);
    });
    const button = (index: number, text: string) =>
      `${index === this.cursor ? p.fg(COLORS.yellow, "▸") : " "} ${index === this.cursor ? p.bold(p.fg(COLORS.concrete, text)) : p.fg(COLORS.muted, text)}`;
    lines.push("", ` ${button(this.SAVE, "✓ guardar")}      ${button(this.CANCEL, "✗ cancelar")}`, "");
    lines.push(p.fg(COLORS.faint, " ↑↓ mover · enter modelo · e esfuerzo · r paquete · ctrl+s guardar · esc salir"));
    const dirty = this.rows.some((role) => this.changed(role)) || profilesChanged(this.profiles, this.savedProfiles);
    if (dirty) lines.push(p.fg(COLORS.faint, " • sin guardar: principal al reiniciar Pi, cada clase en el próximo encargo, claude al abrirlo"));
    return lines;
  }

  private pickerLines(width: number): string[] {
    const p = this.p;
    const options = this.options();
    const lines = [
      `   ${p.fg(COLORS.muted, "buscar")}  ${this.query ? p.fg(COLORS.concrete, this.query) : p.fg(COLORS.faint, "escribe para filtrar")}`,
      p.fg(COLORS.structure, `   ${"─".repeat(Math.max(10, width - 6))}`),
    ];
    if (options.length === 0) lines.push(p.fg(COLORS.faint, "   sin modelos coincidentes"));
    const start = Math.max(0, Math.min(this.pickCursor - Math.floor(VISIBLE_MODELS / 2), options.length - VISIBLE_MODELS));
    options.slice(start, start + VISIBLE_MODELS).forEach((option, offset) => {
      const focus = start + offset === this.pickCursor;
      const slash = option.lastIndexOf("/");
      const text = slash > 0 && option !== CUSTOM_MODEL
        ? p.fg(COLORS.faint, option.slice(0, slash + 1)) + (focus ? p.bold(p.fg(COLORS.concrete, option.slice(slash + 1))) : p.fg(COLORS.concrete, option.slice(slash + 1)))
        : p.fg(focus ? COLORS.concrete : COLORS.muted, option);
      lines.push(` ${focus ? p.fg(COLORS.yellow, "▸") : " "} ${text}`);
    });
    if (start + VISIBLE_MODELS < options.length) lines.push(p.fg(COLORS.faint, `   ··· ${options.length - start - VISIBLE_MODELS} más`));
    lines.push("", p.fg(COLORS.faint, " ↑↓ mover · enter elegir · escribe para buscar · esc volver"));
    return lines;
  }

  render(width: number): string[] {
    const p = this.p;
    const title = this.picking
      ? `${heading(p, 1, "MODELO")}  ${p.fg(COLORS.muted, "para")} ${p.fg(COLORS.concrete, this.labels[this.picking]!)}`
      : `${heading(p, 0, "MODELOS")}  ${this.profileTitle()}`;
    const rule = p.fg(COLORS.structure, "─".repeat(Math.max(0, width)));
    const body = this.picking ? this.pickerLines(width) : this.tableLines(width);
    // Las reglas de arriba y abajo separan el panel de la conversación sin cerrarlo en una caja.
    return [rule, "", ` ${title}`, "", ...body, "", rule].map((line) => {
      const fitted = this.kit.truncateToWidth(line, width, "…");
      return fitted + " ".repeat(Math.max(0, width - this.kit.visibleWidth(fitted)));
    });
  }

  private profileTitle(): string {
    const p = this.p;
    const pending = profilesChanged(this.profiles, this.savedProfiles) ? p.fg(COLORS.yellow, " •") : "";
    const keys = this.profiles.active === null ? "p cambia · g guarda como" : "p cambia · g guarda como · n renombra · x borra";
    return `${p.fg(COLORS.faint, "perfil")} ${p.fg(COLORS.concrete, this.profileName())}${pending}   ${p.fg(COLORS.faint, keys)}`;
  }

  invalidate(): void {}
}
