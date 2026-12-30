// =============================================================================
// [FLOW] ABRIR CLAUDE
// Claude Code con su hogar dentro del de n_ein y las skills, la voz, el flujo y
// CodeGraph del paquete. Todo viaja por argumentos: ~/.claude no se toca.
//   uso: claude.ts <paquete> [--handoff RESUMEN] [argumentos de Claude]   (bin/n-ein-claude-dev)
// =============================================================================
import { spawn, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, symlinkSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isatty } from "node:tty";
import { connectorNote, connectorPolicy } from "../../../pi-package/connectors.ts";
import { memoryDirective } from "../../../pi-package/memory.ts";
import { printResume } from "../../../pi-package/resume.ts";
import { claudeBinary } from "../home.ts";
import { prepareIndex } from "./codegraph.ts";
import { become, command, handoffIn, languageOf, modelsOf, openPlace, ownHome, pinned, Refusal, runHere, takeNotes, workingDir, type Place } from "./place.ts";

/** Los hooks de función, con los que la estética de n_ein entra como plugin, existen desde esta versión. */
const PLUGIN_SINCE = ">=2.1.294";

function findClaude({ root }: Place): string {
  // El paquete instalado abre su copia de runtimes/claude, como el Panel; un checkout, el del PATH.
  const { bin, source } = existsSync(join(root, "bin/n-ein-install")) ? claudeBinary(pinned(root, "claude")) : { bin: process.env.N_EIN_CLAUDE_BIN || "claude", source: "" };
  // Esa copia se actualiza con n_ein, no por su cuenta.
  if (source === "runtime Claude de n_ein") process.env.DISABLE_AUTOUPDATER = "1";
  const found = Bun.which(bin || "claude");
  if (!found) throw new Refusal("CLAUDE_MISS", `binary: ${bin || "claude"} · fix: nein-setup`, 69);
  return found;
}

const linkOf = (path: string): string | undefined => { try { return lstatSync(path).isSymbolicLink() ? readlinkSync(path) : undefined; } catch { return undefined; } };

/** Enlaza una a una las skills del paquete: Claude guarda las suyas en la misma carpeta. */
function linkSkills({ root }: Place, claudeDir: string): void {
  const catalog = join(root, "pi-package/skills"), dir = join(claudeDir, "skills"), whole = linkOf(dir);
  // Antes se enlazaba la carpeta entera.
  if (whole === catalog) unlinkSync(dir);
  else if (whole !== undefined) throw new Refusal("SKILLS_PATH", `path: ${dir}`, 69);
  mkdirSync(dir, { recursive: true });
  // BLINDAJE -> Una skill renombrada o retirada deja un enlace roto; solo se quitan los que apuntaban a este catálogo.
  for (const name of readdirSync(dir)) {
    const link = join(dir, name);
    if (linkOf(link)?.startsWith(`${catalog}/`) && !existsSync(link)) unlinkSync(link);
  }
  for (const name of readdirSync(catalog).sort()) {
    const skill = join(catalog, name), link = join(dir, name), target = linkOf(link);
    if (!existsSync(join(skill, "SKILL.md")) || target === skill) continue;
    if (target !== undefined || existsSync(link)) throw new Refusal("SKILLS_PATH", `path: ${link}`, 69);
    symlinkSync(skill, link);
  }
}

const read = (path: string): string => readFileSync(path, "utf8").replace(/\n+$/, "");

async function open(root: string, given: string[]): Promise<number> {
  const place = openPlace(root), { channel, home, project, say } = place;
  const claudeDir = ownHome(process.env.N_EIN_CLAUDE_DIR || join(home, channel, "claude"), ".claude", ".claude-ein"), bin = findClaude(place);
  mkdirSync(claudeDir, { recursive: true });
  linkSkills(place, claudeDir);
  // El idioma elegido en el launcher viaja junto a la persona: Claude recibe un solo texto añadido.
  const voice = [read(join(root, "pi-package/persona.md")), read(join(root, "pi-package/flow.md")), languageOf(place), memoryDirective()];
  // Claude usa el modelo de Claude Code; de n_ein solo toma el esfuerzo, si el usuario lo fijó en /nein:models.
  const { claudeEffort } = modelsOf(place);
  for (const name of ["PI_CODING_AGENT_DIR", "PI_CODING_AGENT_SESSION_DIR", "N_EIN_AUTHOR_MODEL"]) delete process.env[name];
  Object.assign(process.env, { CLAUDE_CONFIG_DIR: claudeDir, N_EIN_ROOT: root, DO_NOT_TRACK: "1", ...(claudeEffort ? { N_EIN_CLAUDE_EFFORT: claudeEffort } : {}) });
  // El hook session.end del plugin deja aquí el id de la sesión vigente.
  const notes = takeNotes(process.pid);

  const codegraph = await prepareIndex({ root, opening: true, say });
  // El hook lee el índice sin ponerlo al día: se adelanta mientras Claude arranca. Si coincide con el
  // servidor MCP, uno de los dos hace el trabajo y el otro se retira.
  if (codegraph && existsSync(join(project, ".codegraph"))) spawn(codegraph, ["sync", "--quiet", project], { detached: true, stdio: "ignore", env: process.env }).on("error", () => {}).unref();

  // Los conectores de claude.ai, salvo Context7 y los que encienda el proyecto, se bloquean aquí y el
  // agente recibe una línea con lo apagado y cómo encenderlo.
  const policy = connectorPolicy(claudeDir, project), note = connectorNote(policy);
  const settings = {
    // La barra de estado enseña el TODO del documento de trabajo, como el widget de Pi.
    statusLine: { type: "command", command: `${JSON.stringify(join(root, "bin/n-ein-todo"))} --statusline`, padding: 0 },
    // Los commits y PR del flujo son trabajo del usuario: sin la coautoría que Claude Code añade por
    // defecto. Se usa la forma de objeto porque versiones antiguas rechazan `false`.
    attribution: { commit: "", pr: "" },
    // BLINDAJE -> Claude encuentra ~/.claude/CLAUDE.md al subir carpetas si el proyecto vive bajo ~, y en
    // ningún otro caso; Pi nunca. Las reglas del usuario llegan a los dos por preferences.md.
    claudeMdExcludes: [`${homedir()}/.claude/CLAUDE.md`, `${homedir()}/.claude/rules/**`],
    ...(policy.denied.length > 0 ? { deniedMcpServers: policy.denied.map((serverName) => ({ serverName })) } : {}),
    // CodeGraph también en Claude: MCP para consultar y hook que adelanta contexto en cada petición.
    ...(codegraph ? { hooks: { UserPromptSubmit: [{ hooks: [{ type: "command", command: `${JSON.stringify(codegraph)} prompt-hook` }] }] } } : {}),
  };
  const mcp = codegraph ? { mcpServers: { codegraph: { type: "stdio", command: codegraph, args: ["serve", "--mcp"], env: { DO_NOT_TRACK: "1" } } } } : undefined;
  const args = [
    "--append-system-prompt", [...voice, ...(note ? [note] : [])].join("\n\n"), ...(claudeEffort ? ["--effort", claudeEffort] : []),
    ...(mcp ? ["--mcp-config", JSON.stringify(mcp)] : []), "--settings", JSON.stringify(settings),
  ];
  // [UI] La estética de n_ein (recibos, spinner, cierre de turno, marca) entra como plugin de Claude Code. Con
  // uno sin hooks de función se abre sin plugin y con el aspecto nativo; el trabajo no cambia.
  const version = spawnSync(bin, ["--version"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).stdout?.split(/\s/)[0] ?? "";
  if (/^\d+\.\d+\.\d+$/.test(version) && Bun.semver.satisfies(version, PLUGIN_SINCE)) args.push("--plugin-dir", join(root, "pi-package/claude-plugin"));

  let rest = given;
  if (given[0] === "--handoff") {
    const summary = given[1] ?? "";
    if (!existsSync(summary)) throw new Refusal("HANDOFF_BAD", "summary: missing", 64);
    rest = given.slice(2);
    args.push(`Continúa desde este relevo de n_ein. Ya estás en Claude: las peticiones de pasar a Claude citadas en el resumen son contexto, no otro cambio de runtime. Primero contrasta el estado real del repositorio y el documento de trabajo; sigue el pendiente y la autorización conservados.\n\n${read(summary)}`);
  }
  const code = await runHere(bin, [...args, ...rest]);

  const summary = handoffIn(notes, "pi");
  if (summary) {
    return become(join(root, "bin/n-ein-dev"), [`Retoma el relevo de Claude. Ya estás en Pi: las peticiones de cambio de runtime citadas son contexto, no una nueva orden de repetir el relevo. Contrasta el documento de trabajo, Git y los archivos; realiza el siguiente paso indicado con la autorización conservada.\n\n${read(summary)}`], notes);
  }
  // Con -p Claude no imprime su pista para volver, y la de n_ein tampoco va.
  if (isatty(1) && !given.some((arg) => arg === "-p" || arg === "--print")) {
    printResume("claude", { root, record: readFileSync(notes.resume, "utf8"), project: workingDir(), launcher: join(root, "bin/n-ein-claude-dev"), claudeDir });
  }
  return code;
}

if (import.meta.main) {
  const [root = "", ...given] = process.argv.slice(2);
  await command(() => open(root, given));
}
