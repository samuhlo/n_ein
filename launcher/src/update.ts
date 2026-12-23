// =============================================================================
// [FLOW] AVISO DE VERSIÓN NUEVA
// El launcher pregunta a las releases de su canal en segundo plano: la portada
// nunca espera a la red. La respuesta se guarda diez minutos porque la API de
// GitHub sin token admite 60 consultas por hora y por IP, y cada comprobación
// gasta dos; sus respuestas 304 también cuentan, así que un ETag no ahorra nada.
// Con la versión se lee su runtime.json para decir qué runtimes trae: el vigía de CI publica versiones
// que solo suben Pi, el puente, Claude Code o CodeGraph, y la marca de sus notas
// dice de qué versión es el código de n_ein. Sus issues abiertos dicen qué
// versiones no publicó y por qué. Las notas se leen enteras solo al pedir novedades.
// =============================================================================
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { record, str } from "../../pi-package/claude-plugin/hooks/receipt-core.ts";
import { C, heading, type Painter } from "../../session/src/paint.ts";
import { clean } from "../../session/src/text.ts";
import { home } from "./home.ts";
import { newer, openIssues, parseVersion, publishedVersions, releaseFile, releaseUrl, type Issue } from "./release.ts";
import type { AppState, Row } from "./state.ts";

// Con seis horas, una versión publicada después de la última comprobación quedaba oculta media
// jornada. Diez minutos son como mucho doce consultas por hora.
const FRESH_MS = 10 * 60_000;
/** Las novedades enseñan como mucho las notas de estas versiones, empezando por la más nueva. */
const MAX_NOTES = 10;

/** Cómo se nombra cada runtime en el aviso, y cómo se llama su fila en Sistema. */
export const RUNTIMES = { pi: ["Pi", "Pi"], claude: ["Claude Code", "Claude"], claudeBridge: ["puente", "puente"], codegraph: ["CodeGraph", "CodeGraph"] } as const;
export type Runtime = keyof typeof RUNTIMES;
export type Pins = Partial<Record<Runtime, string>>;
const names = Object.keys(RUNTIMES) as Runtime[];

/** Una versión que el vigía no publicó: rompe n_ein o espera revisión. */
type Pending = Partial<Record<Runtime, { version: string; kind: "blocked" | "review" }>>;
export type Found = {
  /** La versión nueva, vacía si no la hay, y las versiones que fija de los runtimes. */
  version: string;
  runtimes: Pins;
  /** Lo que el vigía dejó sin publicar. */
  pending: Pending;
  /** El código de n_ein es el instalado y solo cambian programas base. */
  maintenance: boolean;
  /** Las publicadas después de la instalada, de la más nueva a la más vieja. */
  versions: string[];
};
type Cache = { checked: string; latest: string; versions?: string[]; code?: string; runtimes?: Pins; pending?: Pending };

function parsed(text: string): Record<string, unknown> {
  try { return record(JSON.parse(text)); } catch { return {}; }
}

/** Las versiones de runtimes que fija un runtime.json; las que faltan no aparecen. */
export function pinsFrom(text: string): Pins {
  const raw = parsed(text);
  return Object.fromEntries(names.map((name) => [name, str(record(raw[name]).version)]).filter(([, version]) => version));
}

const RELEASE_MARK = /<!-- n_ein-release (\{.*?\}) -->/;
const RUNTIMES_MARK = /<!-- n_ein-runtimes (\{.*?\}) -->/;

/** La versión de n_ein cuyo código lleva una release de mantenimiento; vacía en las demás. */
export function releaseCode(notes: string): string {
  const code = str(parsed(RELEASE_MARK.exec(notes)?.[1] ?? "").code);
  return parseVersion(code) ? code : "";
}

/** Lo que dejan escrito los marcadores del vigía (scripts/runtimes/resolve.ts); por runtime, la versión más nueva. */
export function pendingFrom(issues: Issue[]): Pending {
  const pending: Pending = {};
  for (const { body } of issues) {
    const { kind, versions } = parsed(RUNTIMES_MARK.exec(body ?? "")?.[1] ?? "");
    if (kind !== "blocked" && kind !== "review") continue;
    for (const name of names) {
      const version = str(record(versions)[name]), known = pending[name];
      if (parseVersion(version) && (!known || newer(version, known.version))) pending[name] = { version, kind };
    }
  }
  return pending;
}

const cachePath = (channel: string): string => join(home(), "cache", `update-${channel}.json`);

function cached(channel: string, now: number): Cache | undefined {
  try {
    const value = JSON.parse(readFileSync(cachePath(channel), "utf8")) as Cache;
    return now - Date.parse(value.checked) < FRESH_MS && typeof value.latest === "string" ? value : undefined;
  } catch { return undefined; }
}

async function ask(channel: string, installed: string, now: number): Promise<Cache | undefined> {
  const published = await publishedVersions(channel).catch(() => []);
  const [latest] = published;
  // Sin red o sin release no hay aviso; tampoco se guarda, para reintentar en la próxima apertura.
  if (!latest) return undefined;
  const value: Cache = { checked: new Date(now).toISOString(), latest, versions: published.slice(0, MAX_NOTES) };
  const [runtimes, notes, issues] = await Promise.all([
    ...(newer(latest, installed) ? [releaseFile(latest, "runtime.json"), releaseFile(latest, notesPath(latest))] as const : ["", ""] as const),
    openIssues("runtimes").catch(() => []),
  ]);
  value.runtimes = pinsFrom(runtimes);
  value.code = releaseCode(notes);
  value.pending = pendingFrom(issues);
  try {
    mkdirSync(dirname(cachePath(channel)), { recursive: true, mode: 0o700 });
    writeFileSync(cachePath(channel), JSON.stringify(value), { mode: 0o600 });
  } catch { /* sin caché se vuelve a preguntar */ }
  return value;
}

/**
 * La última versión del canal si supera a la instalada, y lo que el vigía dejó pendiente. `force` pregunta
 * a GitHub aunque la última comprobación sea reciente. Sin respuesta, nada.
 */
export async function lookForRelease(channel: string, installed: string, force = false, now = Date.now()): Promise<Found | undefined> {
  if (!parseVersion(installed) || (channel !== "preview" && channel !== "stable")) return undefined;
  const known = (force ? undefined : cached(channel, now)) ?? await ask(channel, installed, now);
  if (!known) return undefined;
  const found: Found = { version: "", runtimes: {}, pending: known.pending ?? {}, maintenance: false, versions: [] };
  if (!newer(known.latest, installed)) return found;
  return {
    ...found, version: known.latest, runtimes: known.runtimes ?? {},
    maintenance: parseVersion(known.code ?? "") !== undefined && !newer(known.code ?? "", installed),
    // Una caché anterior a la lista de versiones solo conoce la última.
    versions: (known.versions?.length ? known.versions : [known.latest]).filter((version) => newer(version, installed)),
  };
}

// -----------------------------------------------------------------------------
// EN LAS VISTAS
// -----------------------------------------------------------------------------

const withRows = (state: AppState, change: (rows: Row[], title: string) => Row[]): AppState => ({ ...state, views: state.views.map((view) => ({ ...view, rows: change(view.rows, view.title) })) });

/** Anota en Sistema lo que el vigía no publicó y aún no está instalado; no ofrece actualizar. */
export function withPending(state: AppState, pending: Pending): AppState {
  const rows = names.flatMap((name): Row[] => {
    const item = pending[name], local = state.home.runtimes[name] ?? "";
    if (!item || (parseVersion(local) && !newer(item.version, local))) return [];
    const reason = item.kind === "review" ? "espera tu revisión del código" : "necesita adaptar n_ein";
    return [{ label: "pendiente", value: `${RUNTIMES[name][0]} ${item.version} · ${reason}`, source: "issues runtimes", action: "" }];
  });
  return withRows(state, (own, title) => (title === "SISTEMA" ? [...own, ...rows] : own));
}

/** Los runtimes que la versión nueva cambia respecto a los instalados, con la versión de origen. */
export function runtimeChanges(local: Pins, remote: Pins): string[] {
  return names.flatMap((name) => {
    const from = local[name], to = remote[name];
    return !to || to === from ? [] : [`${RUNTIMES[name][0]} ${from ? `${from} → ${to}` : to}`];
  });
}

/** Pone «Actualizar» y «Novedades» en cabeza del menú y lo anota en Sistema, con los runtimes que cambian. */
export function withUpdate(state: AppState, { version, runtimes }: Found): AppState {
  const menu = [{ label: "Actualizar", note: `→ ${version}`, key: "u", action: "update" }, { label: "Novedades", note: "qué trae", key: "n", action: "notes" }, ...state.menu];
  const brings = runtimeChanges(state.home.runtimes, runtimes);
  const value = [`${version} disponible`, ...(brings.length > 0 ? [`trae ${brings.join(" · ")}`] : []), "u en la portada"].join(" · ");
  return {
    ...withRows(state, (rows, title) => rows.map((row) => {
      if (row.label === "actualizaciones") return { label: row.label, value, source: `releases ${state.home.channel}`, action: "update" };
      const name = title === "SISTEMA" ? names.find((one) => RUNTIMES[one][1] === row.label) : undefined, next = name && runtimes[name];
      return next && next !== state.home.runtimes[name] ? { ...row, value: `${row.value} → ${next} con u` } : row;
    })),
    menu,
  };
}

// -----------------------------------------------------------------------------
// NOVEDADES
// -----------------------------------------------------------------------------

const notesPath = (version: string): string => `docs/releases/${version}.md`;
export const releaseNotes = (version: string): Promise<string> => releaseFile(version, notesPath(version));

/** Las notas de cada versión, de la más nueva a la más vieja; sin ellas, el enlace a la release. */
export function notesText(p: Painter, notes: { version: string; text: string }[]): string {
  return notes.map(({ version, text }, index) => {
    if (!text) return `  ${heading(p, index + 1, `n_ein ${version}`)}\n\n  notas no disponibles: ${releaseUrl(version)}\n`;
    return clean(text).replace(/\n+$/, "").split("\n").filter((line) => !RELEASE_MARK.test(line)).map((line) => {
      if (line.startsWith("# ")) return heading(p, index + 1, line.slice(2));
      if (line.startsWith("## ")) return p.bold(p.fg(C.concrete, line.slice(3)));
      return line.startsWith("### ") ? p.fg(C.yellow, line.slice(4)) : line;
    }).map((line) => `${`  ${line}`.replace(/ +$/, "")}\n`).join("");
  }).join("\n");
}
