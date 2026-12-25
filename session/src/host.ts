// =============================================================================
// [FLOW] ABRIR LA SESIÓN
// Lo que hace el arranque de Pi antes de elegir interfaz, con sus propias piezas:
// lee los mismos argumentos que bin/n-ein-dev le da a Pi y devuelve la sesión
// lista. No pinta ni pregunta: quien la abre decide cómo contar lo que pasó.
// =============================================================================
import { readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type {
  AgentSessionRuntime,
  AgentSessionRuntimeDiagnostic,
  Args,
  CreateAgentSessionRuntimeFactory,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { http, migrations, pi } from "./pi.ts";

export type Host = { runtime: AgentSessionRuntime; themeName: string | undefined; notices: AgentSessionRuntimeDiagnostic[] };

/** Un motivo que se le puede enseñar tal cual a quien abre la sesión. */
export class OpenError extends Error {}

// RUIDO -> Un fallo de carga puede traer el módulo entero dentro del mensaje.
const REASON_LIMIT = 300;
const short = (reason: string): string => (reason.length > REASON_LIMIT ? `${reason.slice(0, REASON_LIMIT)}…` : reason);

// Lo que solo tiene sentido sin interfaz, o abre otra cosa que una sesión.
const UNSUPPORTED = ["mode", "print", "export", "listModels", "resume", "fork", "help"] as const satisfies readonly (keyof Args)[];

function parse(argv: string[]): Args {
  const args = pi.parseArgs(argv);
  const wrong = args.diagnostics.find((diagnostic) => diagnostic.type === "error");
  if (wrong) throw new OpenError(wrong.message);
  const unsupported = UNSUPPORTED.find((name) => args[name]);
  if (unsupported) throw new OpenError(`la interfaz de sesión no admite la opción «${unsupported}»`);
  return args;
}

/** La sesión del proyecto con ese id entero, que Pi pone al final del nombre de su fichero. */
function sessionNamed(id: string, cwd: string, dir: string | undefined): SessionManager | undefined {
  if (!dir) return undefined;
  // FRICTION CUT -> `list` lee enteras todas las sesiones guardadas para encontrar una: 90 ms con 46 MB, y crece.
  try {
    const name = readdirSync(dir).find((one) => one.endsWith(`_${id}.jsonl`)), path = name && join(dir, name);
    // GUARD -> Pi escribe una cabecera nueva en un fichero vacío: ese no se abre.
    if (!path || statSync(path).size === 0) return undefined;
    const found = pi.SessionManager.open(path, dir);
    return found.getSessionId() === id && resolve(found.getCwd()) === resolve(cwd) ? found : undefined;
  } catch {
    // Lo que no se pueda abrir así lo decide `list`, como con un id a medias.
    return undefined;
  }
}

async function sessionFor(args: Args, cwd: string, dir: string | undefined): Promise<SessionManager> {
  const sessions = pi.SessionManager;
  if (args.noSession) return sessions.inMemory(cwd);
  if (args.continue) return sessions.continueRecent(cwd, dir);
  if (!args.session) return sessions.create(cwd, dir);
  const wanted = args.session;
  if (wanted.includes("/") || wanted.endsWith(".jsonl")) return sessions.open(resolve(cwd, wanted), dir);
  const named = sessionNamed(wanted, cwd, dir);
  if (named) return named;
  const local = await sessions.list(cwd, dir);
  const found = local.find((session) => session.id === wanted) ?? local.find((session) => session.id.startsWith(wanted));
  if (!found) throw new OpenError(`no hay ninguna sesión «${wanted}» en este proyecto`);
  return sessions.open(found.path, dir);
}

function settingsNotices(settings: SettingsManager): AgentSessionRuntimeDiagnostic[] {
  return settings.drainErrors().map(({ scope, error }) => ({ type: "warning", message: `Ajustes de Pi (${scope}): ${error.message}` }));
}

export async function openHost(argv: string[], cwd: string = process.cwd()): Promise<Host> {
  const args = parse(argv);
  const agentDir = pi.getAgentDir();
  // GUARD -> La confianza por defecto sale de los ajustes del usuario: un proyecto no puede darse permiso.
  const own = pi.SettingsManager.create(cwd, agentDir, { projectTrusted: false });
  http.applyHttpProxySettings(own.getGlobalSettings().httpProxy);
  http.configureHttpDispatcher();
  const { deprecationWarnings } = migrations.runMigrations(cwd);
  const startup = pi.SettingsManager.create(cwd, agentDir);
  const sessionDir = args.sessionDir ?? process.env.PI_CODING_AGENT_SESSION_DIR ?? startup.getSessionDir();
  const sessionManager = await sessionFor(args, cwd, sessionDir);
  const trust = new pi.ProjectTrustStore(agentDir);
  const paths = (list: string[] | undefined): string[] | undefined => list?.map((path) => resolve(cwd, path));

  // Pi vuelve a llamar aquí al abrir una sesión nueva o cambiar de una a otra.
  const create: CreateAgentSessionRuntimeFactory = async ({ cwd: project, agentDir: home, sessionManager: manager, sessionStartEvent }) => {
    // FAIL CLOSED -> Los recursos que trae un proyecto ejecutan código: sin una decisión guardada no se cargan.
    const guarded = pi.hasTrustRequiringProjectResources(project);
    const trusted = args.projectTrustOverride ?? trust.get(project) ?? (!guarded || own.getDefaultProjectTrust() === "always");
    const settingsManager = pi.SettingsManager.create(project, home, { projectTrusted: trusted });
    const services = await pi.createAgentSessionServices({
      cwd: project,
      agentDir: home,
      settingsManager,
      modelRuntimeSignal: AbortSignal.timeout(15_000),
      extensionFlagValues: args.unknownFlags,
      resourceLoaderOptions: {
        packageCommandOutput: "capture",
        additionalExtensionPaths: paths(args.extensions),
        additionalSkillPaths: paths(args.skills),
        additionalPromptTemplatePaths: paths(args.promptTemplates),
        additionalThemePaths: paths(args.themes),
        noExtensions: args.noExtensions,
        noSkills: args.noSkills,
        noPromptTemplates: args.noPromptTemplates,
        noThemes: args.noThemes,
        noContextFiles: args.noContextFiles,
        systemPrompt: args.systemPrompt,
        appendSystemPrompt: args.appendSystemPrompt,
      },
    });
    http.configureHttpDispatcher(settingsManager.getHttpIdleTimeoutMs());
    const extensions = services.resourceLoader.getExtensions();
    const diagnostics: AgentSessionRuntimeDiagnostic[] = [
      ...services.diagnostics,
      ...settingsNotices(settingsManager),
      ...extensions.errors.map(({ path, error }) => ({ type: "error" as const, message: `No carga la extensión ${path}: ${short(error)}` })),
    ];
    const chosen = args.model
      ? pi.resolveCliModel({ cliProvider: args.provider, cliModel: args.model, cliThinking: args.thinking, modelRuntime: services.modelRuntime })
      : undefined;
    if (chosen?.warning) diagnostics.push({ type: "warning", message: chosen.warning });
    if (chosen?.error) diagnostics.push({ type: "error", message: chosen.error });
    const created = await pi.createAgentSessionFromServices({
      services,
      sessionManager: manager,
      sessionStartEvent,
      model: chosen?.model,
      thinkingLevel: args.thinking ?? chosen?.thinkingLevel,
      tools: args.tools,
      excludeTools: args.excludeTools,
      noTools: args.noTools ? "all" : args.noBuiltinTools ? "builtin" : undefined,
    });
    if (created.modelFallbackMessage) diagnostics.push({ type: "warning", message: created.modelFallbackMessage });
    return { ...created, services, diagnostics };
  };

  const runtime = await pi.createAgentSessionRuntime(create, { cwd: sessionManager.getCwd(), agentDir, sessionManager });
  const failed = runtime.diagnostics.filter((diagnostic) => diagnostic.type === "error");
  if (failed.length > 0) {
    await runtime.dispose();
    throw new OpenError(failed.map((diagnostic) => diagnostic.message).join("\n"));
  }
  const notices = [...settingsNotices(startup), ...deprecationWarnings.map((message) => ({ type: "warning" as const, message })), ...runtime.takeUnreportedDiagnostics()];
  return { runtime, themeName: args.useTheme ?? startup.getTheme(), notices };
}
