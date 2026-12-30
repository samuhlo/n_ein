// =============================================================================
// [DATA] LO QUE SE VE AL ABRIR
// La portada y las cuatro vistas, leídas del proyecto, del paquete y del canal.
// Cada fila dice de dónde sale su valor, y lo que no se sabe dice «desconocido»
// en vez de inventarse. Lo que depende de otro programa se pregunta a la vez.
// =============================================================================
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import { ARTIFACTS, CHAT, langPath, loadLang, saveLang, type Lang } from "../../pi-package/lang.ts";
import { readSettings, settingsProblem, type ModelChoice } from "../../pi-package/models.ts";
import { focusOf, isFinished, parseTasks, parseWork, section, taskLabel, taskParts } from "../../pi-package/claude-plugin/hooks/work-core.ts";
import { record, str } from "../../pi-package/claude-plugin/hooks/receipt-core.ts";
import { resolveShownDoc } from "../../pi-package/extensions/work-doc.ts";
import { sessionsIn, type SavedIn } from "../../session/src/saved.ts";
import { clean, oneLine } from "../../session/src/text.ts";
import { claudeBinary, home, managed, readJSON } from "./home.ts";
import { parseVersion } from "./release.ts";
import { pinsFrom, type Pins } from "./update.ts";

export type Row = { label: string; value: string; source: string; action: string };
export type View = { title: string; rows: Row[] };
/** Una entrada de la portada: lo que se viene a hacer, con su atajo. */
export type MenuItem = { label: string; note: string; key: string; action: string };
export type Home = { name: string; branch: string; changes: string; channel: string; version: string; runtimes: Pins };
/** `views[0]` es la portada, que se elige por su menú. */
export type AppState = { views: View[]; menu: MenuItem[]; home: Home };

const COMMAND_MS = 3_000;
const UNKNOWN = "desconocido";
/** [AUTH] Una carpeta, un fichero o la salida de un programa pueden traer órdenes para la terminal: se enseñan sin ellas y en una línea. */
const shown = (text: string): string => clean(text).replaceAll("\n", " ");
const known = (value: string): string => value.trim() || UNKNOWN;
const row = (label: string, value: string, source: string, action = ""): Row => ({ label: shown(label), value: shown(value), source: shown(source), action });

/** Lo que escribe un programa, o nada si no está, falla o tarda. */
async function output(cwd: string, bin: string, ...args: string[]): Promise<string> {
  try {
    // Sin decírselo, Bun busca y ejecuta con el entorno con el que arrancó, sin las dependencias gestionadas.
    const child = Bun.spawn([bin, ...args], { cwd, env: process.env, stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: COMMAND_MS, killSignal: "SIGKILL" });
    const text = await new Response(child.stdout).text();
    return (await child.exited) === 0 ? text.trim() : "";
  } catch { return ""; }
}

// -----------------------------------------------------------------------------
// ENCARGO
// -----------------------------------------------------------------------------

type WorkState = { objective: string; tasks: string; current: string; evidence: string; source: string };

export function workState(project: string): WorkState {
  const path = resolveShownDoc(project);
  let content: string | undefined;
  try { content = path ? readFileSync(path, "utf8") : undefined; } catch { /* sin documento que leer */ }
  if (!path || content === undefined) return { objective: "sin documento", tasks: "sin documento", current: "sin documento", evidence: "desconocida", source: "documento de trabajo" };
  const focus = focusOf(parseTasks(content)), work = parseWork(content), finished = isFinished(path, work.status);
  const waiting = focus.waiting.map((task) => { const { key, title } = taskParts(task.text); return key || title; });
  return {
    objective: known(work.objective.split("\n")[0] ?? ""),
    tasks: focus.total === 0 ? "sin tareas" : `${focus.done}/${focus.total} hechas`,
    current: finished ? "encargo terminado" : focus.total === 0 ? "sin tareas" : focus.current ? taskLabel(focus.current.text) : waiting.length > 0 ? `en espera: ${waiting.join(", ")}` : "todo completado",
    evidence: section(content, "Registro", "Log", "Evidencia", "Evidence") ? "consignada · vigencia desconocida" : "sin comprobaciones",
    // La fuente de las filas del encargo es el documento que se leyó, no un nombre fijo.
    source: relative(project, path).split(sep).join("/"),
  };
}

// -----------------------------------------------------------------------------
// MODELOS E IDIOMA
// -----------------------------------------------------------------------------

const USES = [["principal", "principal"], ["mecánico", "mecanico"], ["ordinario", "ordinario"], ["riesgo", "riesgo"], ["abierto", "abierto"]] as const;

type Models = { rows: Row[]; problem: string };

/** Una fila por uso: el principal (nein/auto elige por encargo), el modelo de cada clase y el esfuerzo de Claude. */
function modelRows(config: Record<string, unknown>, channel: string): Models {
  const path = process.env.N_EIN_MODELS_FILE || join(home(), channel, "models.json");
  try {
    const { agents, claude, profile } = readSettings(path);
    const own = profile ? `perfil ${profile}` : "models.json", effort = claude?.effort ?? "";
    const rows = USES.map(([label, use]) => {
      const fixed = record(use === "principal" ? config.pi : record(config.routing)[use]);
      const choice: ModelChoice = agents[use] ?? { model: str(fixed.model), thinking: str(fixed.thinking) };
      // El puente no se nombra: con él, el esfuerzo no cabía en la columna.
      return row(label, `${known(choice.model.replace(/^claude-bridge\//, ""))} · ${known(choice.thinking)}`, agents[use] ? own : "runtime.json");
    });
    // Claude no elige modelo en n_ein: solo su esfuerzo, si se fijó.
    return { rows: [...rows, effort ? row("claude", `modelo de Claude Code · ${effort}`, "models.json") : row("claude", "modelo de Claude Code · esfuerzo por defecto", "Claude Code")], problem: "" };
  } catch (error) {
    const problem = settingsProblem(error);
    return { rows: [...USES.map(([label]) => row(label, problem, "models.json")), row("claude", problem, "models.json")], problem };
  }
}

const LANGUAGES = { es: "español", en: "inglés", proyecto: "el del proyecto" } as const;
const AXES = { chat: ["conversación", CHAT], artifacts: ["artefactos", ARTIFACTS] } as const;
const axes = Object.keys(AXES) as (keyof Lang)[];

export function langRows(packageRoot: string, channel: string): Row[] {
  try {
    const lang = loadLang(packageRoot, channel), source = existsSync(langPath(packageRoot, channel)) ? "lang.json" : "por defecto";
    return axes.map((axis) => row(AXES[axis][0], `${LANGUAGES[lang[axis]]} · enter cambia`, source, `cycle:${axis}`));
  } catch { return axes.map((axis) => row(AXES[axis][0], "lang.json inválido", "lang.json")); }
}

/** Pasa un eje del idioma a su valor siguiente y lo guarda. */
export function cycleLang(packageRoot: string, channel: string, axis: string): void {
  const lang = loadLang(packageRoot, channel), next = <T extends string>(values: readonly T[], value: T): T => values[(values.indexOf(value) + 1) % values.length]!;
  saveLang(packageRoot, channel, axis === "chat" ? { ...lang, chat: next(CHAT, lang.chat) } : { ...lang, artifacts: next(ARTIFACTS, lang.artifacts) });
}

// -----------------------------------------------------------------------------
// SESIONES
// -----------------------------------------------------------------------------

const RECENT = 100;
const REQUEST_CHARS = 65;
const SESSION = /^[0-9A-Za-z-]{36}$/;

const tuiSessionsPath = (channel: string): string => join(home(), channel, "tui-sessions.json");

/** Las sesiones que se usaron en `nein tui`: las apunta session/src/stored.ts y se reabren ahí. */
function usedInTui(channel: string): string[] {
  const { schema, sessions } = readJSON(tuiSessionsPath(channel)) ?? {};
  return schema === 1 && Array.isArray(sessions) ? sessions.filter((id): id is string => typeof id === "string" && SESSION.test(id)) : [];
}

/** Retira una sesión de lo apuntado: se abrió con Pi a propósito. */
export function forgetTuiSession(channel: string, id: string): void {
  const known = usedInTui(channel), kept = known.filter((one) => one !== id), path = tuiSessionsPath(channel), temporary = `${path}.${process.pid}.tmp`;
  if (kept.length === known.length) return;
  // Se sustituye de una vez: una sesión abierta puede estar leyéndolo.
  writeFileSync(temporary, `${JSON.stringify({ schema: 1, sessions: kept })}\n`, { mode: 0o600 });
  renameSync(temporary, path);
}

/** Lo que publicó cada sesión sobre su trabajo, por id. No se interpretan conversaciones. */
async function published(packageRoot: string, project: string): Promise<Record<string, unknown>[]> {
  const text = await output(project, join(packageRoot, "bin/n-ein-work"), "sessions", "--json");
  try {
    const { sessions } = record(JSON.parse(text));
    return Array.isArray(sessions) ? sessions.map(record) : [];
  } catch { return []; }
}

function requestText(request: string): string {
  const text = [...oneLine(request)];
  return known(text.length > REQUEST_CHARS ? `${text.slice(0, REQUEST_CHARS - 3).join("")}...` : text.join(""));
}

const two = (value: number): string => String(value).padStart(2, "0");
const stamp = (when: Date): string => `${two(when.getDate())}/${two(when.getMonth() + 1)} ${two(when.getHours())}:${two(when.getMinutes())}`;

async function sessionRows(packageRoot: string, project: string, channel: string): Promise<Row[]> {
  const base = join(home(), channel);
  const sources: SavedIn[] = [
    { runtime: "Pi", dir: join(process.env.N_EIN_AGENT_DIR || join(base, "pi-agent"), "sessions") },
    { runtime: "Claude", dir: join(process.env.N_EIN_CLAUDE_DIR || join(base, "claude"), "projects") },
  ];
  const [saved, notes] = await Promise.all([sessionsIn(sources, project, RECENT), published(packageRoot, project)]);
  const tui = new Set(usedInTui(channel));
  return saved.map(({ runtime, id, last, when }) => {
    const note = notes.find((one) => id && str(one.id) === id && str(one.runtime).toLowerCase() === runtime.toLowerCase() && str(one.objective));
    const value = note ? [str(note.objective), str(note.progress), str(note.next)].map(oneLine).concat(note.stale === true ? "resumen antiguo" : "").filter(Boolean).join(" · ") : requestText(last);
    // Una sesión de Pi que se usó en nein tui se reabre ahí.
    if (runtime === "Pi" && tui.has(id)) return row(`tui ${stamp(when)}`, value, "nein tui", `resume-tui:${id}`);
    return row(`${runtime} ${stamp(when)}`, value, "sesión", id && `resume-${runtime.toLowerCase()}:${id}`);
  });
}

// -----------------------------------------------------------------------------
// REVISOR Y VERSIONES
// -----------------------------------------------------------------------------

/** Abre lo ya revisado y propone revisar cuando el head no lo está. Una revisión solo empieza cuando se elige. */
export function previewerItem(status: Record<string, unknown> | undefined): MenuItem {
  const item = (note: string, action = ""): MenuItem => ({ label: "Revisor", note, key: "r", action });
  if (!status?.head) return item("no disponible");
  if (status.running) return item("revisando", "previewer:open");
  if (status.reviewed === status.head) return item(status.current === 0 ? "sin hallazgos" : status.current === 1 ? "1 vigente" : `${status.current} vigentes`, "previewer:open");
  if (status.reviewable !== true) return item("sin cambios propios");
  const last = record(status.last);
  if (last.status === "failed" && last.head === status.head) return item("la última no terminó · revisar otra vez", "previewer:review");
  return item(status.reviewed ? "volver a revisar" : "revisar la rama", "previewer:review");
}

async function previewerStatus(packageRoot: string, project: string): Promise<Record<string, unknown> | undefined> {
  try { return record(JSON.parse(await output(project, join(packageRoot, "bin/n-ein-previewer"), "status"))); } catch { return undefined; }
}

/** La versión del backup que restauraría el instalador: el más reciente que se identifica. */
export function previousInstall(packageRoot: string): string {
  let names: string[] = [];
  try { names = readdirSync(`${packageRoot}.backups`).filter((name) => name.startsWith("backup-")).sort().reverse(); } catch { /* nunca se actualizó */ }
  return names.map((name) => str(readJSON(join(`${packageRoot}.backups`, name, "install.json"))?.version)).find(Boolean) ?? "";
}

export function channelOf(packageRoot: string): string {
  let channel = "dev";
  try { channel = readFileSync(join(packageRoot, ".n-ein-channel"), "utf8").trim(); } catch { /* un checkout no lleva marca */ }
  return ["dev", "preview", "stable"].includes(channel) ? channel : UNKNOWN;
}

// -----------------------------------------------------------------------------
// TODO JUNTO
// -----------------------------------------------------------------------------

export async function loadState(packageRoot: string, project: string): Promise<AppState> {
  const runtimeText = ((): string => { try { return readFileSync(join(packageRoot, "runtime.json"), "utf8"); } catch { return ""; } })();
  const config = readJSON(join(packageRoot, "runtime.json")) ?? {}, runtimes = pinsFrom(runtimeText);
  const channel = channelOf(packageRoot), { rows: models, problem } = modelRows(config, channel);
  const { N_EIN_PI_BIN, N_EIN_CODEGRAPH_BIN } = process.env, claude = claudeBinary(runtimes.claude ?? "");
  const piBin = N_EIN_PI_BIN || managed("pi", runtimes.pi ?? "", "pi") || "", codegraphBin = N_EIN_CODEGRAPH_BIN || managed("codegraph", runtimes.codegraph ?? "", "codegraph") || "";
  const [branchName, status, top, pi, claudeVersion, codegraph, sessions, reviewer] = await Promise.all([
    output(project, "git", "branch", "--show-current"), output(project, "git", "status", "--short"), output(project, "git", "rev-parse", "--show-toplevel"),
    output(project, piBin, "--version").then(known), output(project, claude.bin, "--version").then(known), output(project, codegraphBin, "--version").then(known),
    sessionRows(packageRoot, project, channel), previewerStatus(packageRoot, project),
  ]);
  const branch = known(branchName), paths = status ? status.split("\n").length : 0, work = workState(project);
  const install = readJSON(join(packageRoot, "install.json"));
  const version = install ? known(str(install.version)) : existsSync(join(packageRoot, "go/go.mod")) ? "checkout de desarrollo" : UNKNOWN;

  const piProblem = pi === UNKNOWN ? "no disponible" : problem ? "ajustes de modelos inválidos" : !runtimes.pi ? "versión esperada desconocida"
    : pi === runtimes.pi ? "" : `requiere Pi ${runtimes.pi} · actual ${pi}`;
  const menu: MenuItem[] = [
    // La nota solo explica por qué no se puede abrir: el modelo se elige y se ve dentro.
    { label: "Pi", note: piProblem, key: "p", action: piProblem ? "" : "pi" },
    { label: "Claude Code", note: claudeVersion === UNKNOWN ? "no disponible" : "", key: "c", action: claudeVersion === UNKNOWN ? "" : "claude" },
    { label: "n_ein-tui", note: piProblem || "sobre Pi", key: "t", action: piProblem ? "" : "tui" },
    previewerItem(reviewer),
    { label: "Elegir una sesión", note: sessions.length === 0 ? "sin sesiones" : sessions.length === 1 ? "1 reciente" : `${sessions.length} recientes`, key: "s", action: "view:3" },
    { label: "Estado del proyecto", note: work.tasks, key: "e", action: "view:1" },
    { label: "Encargo y evidencia", note: "vista local", key: "w", action: "work:open" },
  ];

  // El índice vive en la raíz del repositorio; el lanzador lo crea o sincroniza al abrir un agente.
  const index = !top ? "sin repositorio git" : existsSync(join(top, ".codegraph")) ? "presente · sincroniza al abrir" : "se creará al abrir Pi o Claude";
  const previous = previousInstall(packageRoot), installed = install !== undefined && existsSync(join(packageRoot, "bin/n-ein-install"));
  // Una instalación de un canal puede preguntar a GitHub sin esperar a la comprobación automática.
  const asks = parseVersion(version) !== undefined && (channel === "preview" || channel === "stable");
  return {
    menu,
    home: { name: shown(basename(project)), branch: shown(branch), changes: branch === UNKNOWN ? "sin Git" : paths ? `${paths} sin confirmar` : "limpio", channel, version, runtimes },
    views: [
      { title: "INICIO", rows: [] },
      { title: "ESTADO", rows: [
        row("proyecto", project, "cwd"), row("rama", branch, "Git"), row("cambios", branch === UNKNOWN ? UNKNOWN : paths ? `${paths} rutas con cambios` : "limpio", "Git"),
        row("objetivo", work.objective, work.source), row("tareas", work.tasks, work.source), row("siguiente", work.current, work.source),
        row("comprobación", work.evidence, work.source), row("índice", index, "CodeGraph"),
      ] },
      { title: "CONFIGURACIÓN", rows: [...models, row("editar", "abrir Pi y usar /nein:models", "Pi", piProblem ? "" : "pi"), ...langRows(packageRoot, channel), row("canal", channel, ".n-ein-channel")] },
      { title: "SESIONES", rows: sessions.length > 0 ? sessions : [row("recientes", "sin sesiones", "sesiones")] },
      { title: "SISTEMA", rows: [
        row("paquete", version, "install.json"), row("Pi", pi, N_EIN_PI_BIN ? "N_EIN_PI_BIN" : "runtime Pi de n_ein"), row("Claude", claudeVersion, claude.source),
        row("CodeGraph", codegraph === UNKNOWN || codegraph === runtimes.codegraph ? codegraph : `requiere ${runtimes.codegraph ?? ""} · actual ${codegraph}`, N_EIN_CODEGRAPH_BIN ? "N_EIN_CODEGRAPH_BIN" : "runtime CodeGraph de n_ein"),
        row("puente", known(runtimes.claudeBridge ?? ""), "runtime.json"),
        installed ? row("doctor", "integridad y runtimes", "n-ein-install", "doctor") : row("doctor", "sin instalación", "n-ein-install"),
        asks ? row("actualizaciones", "enter comprueba ahora", `releases ${channel}`, "check-update") : row("actualizaciones", UNKNOWN, "sin remoto"),
        // La vuelta atrás restaura el backup que dejó la última actualización, con sus runtimes.
        ...(previous ? [row("versión anterior", `${previous} · enter para volver`, "backup", "restore")] : []),
      ] },
    ],
  };
}
