// [DATA] Proyectos, paquetes y hogares de mentira en los que se abre el launcher, y lo que hay en cada uno.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export type Place = { name: string; root: string; project: string; env: Record<string, string> };

const PINS = {
  schema: 1, node: { version: "24.1.0" }, bun: { version: "1.5.0" }, claude: { version: "2.1.356" }, claudeBridge: { version: "0.13.4" }, codegraph: { version: "1.6.1" },
  pi: { version: "1.11.0", model: "nein/auto", thinking: "medium" },
  routing: { mecanico: { model: "openai-codex/gpt-6-luna", thinking: "high" }, ordinario: { model: "openai-codex/gpt-6.2-sol", thinking: "medium" }, riesgo: { model: "openai-codex/gpt-6.2-sol", thinking: "high" } },
};
const IDS = Array.from({ length: 8 }, (_, index) => `${index}`.repeat(8) + `-1111-4111-8111-${`${index}`.repeat(12)}`);
const area = realpathSync(mkdtempSync(join(tmpdir(), "nein-launcher-")));

type Files = Record<string, string | object>;
function fill(dir: string, files: Files): void {
  for (const [name, content] of Object.entries(files)) {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content), { mode: name.includes("bin/") ? 0o755 : 0o644 });
  }
}
const prints = (text: string): string => `#!/bin/sh\ncat <<'FIN'\n${text}\nFIN\n`;
export const git = (cwd: string, ...args: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "core.quotePath=false", "-C", cwd, ...args], { encoding: "utf8" });

export type PlaceFiles = { root?: Files; project?: Files; home?: Files; git?: (project: string) => void; sessions?: { path: string; lines: object[]; minutes: number }[] };
export function place(name: string, { root = {}, project = {}, home = {}, git: prepare, sessions = [] }: PlaceFiles, env: Record<string, string> = {}): Place {
  const base = join(area, name.replaceAll(" ", "-")), dirs = { root: join(base, "paquete"), project: join(base, "proyecto-ñ"), home: join(base, "hogar") };
  for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true });
  fill(dirs.root, root);
  fill(dirs.project, project);
  fill(dirs.home, home);
  for (const { path, lines, minutes } of sessions) {
    fill(dirs.home, { [path]: lines.map((line) => `${JSON.stringify(line).replaceAll("$PROYECTO", dirs.project)}\n`).join("") });
    const at = new Date(2026, 11, 14, 12, minutes);
    utimesSync(join(dirs.home, path), at, at);
  }
  prepare?.(dirs.project);
  return { name, root: dirs.root, project: dirs.project, env: { N_EIN_HOME: dirs.home, ...Object.fromEntries(Object.entries(env).map(([key, value]) => [key, value.replaceAll("$HOGAR", dirs.home).replaceAll("$PAQUETE", dirs.root)])) } };
}

const TOOLS = { N_EIN_PI_BIN: "$PAQUETE/bin/pi", N_EIN_CLAUDE_BIN: "$PAQUETE/bin/claude", N_EIN_CODEGRAPH_BIN: "$PAQUETE/bin/codegraph" };
const pi = (request: unknown, id: string, minutes: number, dir = "sessions"): { path: string; lines: object[]; minutes: number } => ({
  path: `dev/pi-agent/${dir}/2026-12-14_${id}.jsonl`, minutes,
  lines: [{ type: "session", id, cwd: "$PROYECTO" }, { type: "message", message: { role: "user", content: "el primero" } }, { type: "message", message: { role: "assistant", content: [{ type: "text", text: 'dice "user" sin serlo' }] } }, { type: "message", message: { role: "user", content: request } }, { type: "message", message: { role: "assistant", content: [] } }],
});
const claude = (request: unknown, id: string, minutes: number, cwd = "$PROYECTO"): { path: string; lines: object[]; minutes: number } => ({
  path: `dev/claude/projects/uno/${id}.jsonl`, minutes,
  lines: [{ type: "summary", summary: "x" }, { type: "user", cwd, origin: { kind: "human" }, message: { role: "user", content: request } }, { type: "user", cwd, message: { role: "user", content: [{ type: "text", text: "Base directory for this skill: /x" }] } }],
});
const WORK = `# Encargo\n\nEstado: activo · Rama: feat/x\nObjetivo: que el aviso quepa en 80 columnas.\n\n## Tareas\n\n- [x] T1 · Reproducir — test rojo\n- [ ] T2 · Partir el **aviso** por \`sus\` separadores — detalle. Blocked by: T1.\n- [ ] T3 · Notas — espera: Samu\n- [ ] T4 · Vieja — descartada: sobra\n\n## Registro\n\n- algo\n`;
const repository = (branch: string, dirty = false) => (project: string): void => {
  git(project, "init", "-q", "-b", branch);
  git(project, "add", ".");
  git(project, "commit", "-qm", "base", "--allow-empty");
  if (dirty) fill(project, { "nuevo.txt": "x", "otro ñ.txt": "y" });
};

export const places = (): Place[] => [
  place("sin nada", {}),
  place("un encargo en marcha", {
    root: {
      "runtime.json": PINS, "go/go.mod": "module x\n", "bin/pi": prints("1.11.0"), "bin/claude": prints("2.1.356 (Claude Code)"), "bin/codegraph": prints("1.6.1"),
      "bin/n-ein-previewer": prints(JSON.stringify({ head: "b", reviewable: true, session: "s", reviewed: "b", current: 2 })),
      "bin/n-ein-work": prints(JSON.stringify({ sessions: [
        { id: IDS[2], runtime: "pi", objective: "acabar  el\ninstalador", progress: "2 de 3", next: "", stale: true }, { id: IDS[5], runtime: "claude", objective: "", progress: "nada" }, { id: IDS[4], runtime: "pi", objective: "es de otra" },
      ] })),
    },
    project: { "docs/work/2026-12-23-x.md": WORK, ".codegraph/x": "", ".gitignore": ".codegraph\n" }, git: repository("feat/x", true),
    home: { "dev/tui-sessions.json": { schema: 1, sessions: ["../../otro", IDS[1], ""] }, "dev/models.json": { schema: 1, agents: { principal: { model: "a/b", thinking: "low" }, abierto: { model: "c/d", thinking: "max" }, futuro: { model: "e/f", thinking: "off" } }, claude: { effort: "max" } }, "dev/lang.json": { chat: "en", artifacts: "es" } },
    sessions: [
      pi("corta el aviso\nen dos líneas y sigue con el resto del encargo hasta que quepa entero", IDS[1]!, 30), pi([{ type: "image" }, { type: "text", text: "  mira esto  " }], IDS[2]!, 29), pi("sin id", "corto", 28), pi("", IDS[3]!, 27),
      claude("<command-name>/handoff-pi</command-name><command-args>Vuelve a Pi</command-args>", IDS[4]!, 26), claude([{ type: "text", text: "hola Claude" }], IDS[5]!, 25), claude("de otro", IDS[6]!, 24, "/otro/proyecto"), pi("la más vieja", IDS[7]!, 1, "sessions/sub"),
    ],
  }, TOOLS),
  place("instalado con otra versión de Pi", {
    root: { "runtime.json": PINS, "install.json": { version: "0.13.0-alpha.5" }, ".n-ein-channel": "preview\n", "bin/n-ein-install": prints(""), "bin/pi": prints("1.10.0"), "bin/claude": "#!/bin/sh\nexit 3\n", "bin/codegraph": prints("1.6.0"), "bin/n-ein-previewer": prints(JSON.stringify({ head: "b", reviewable: false })), "../paquete.backups/backup-1/install.json": { version: "0.12.0" }, "../paquete.backups/backup-2/install.json": { version: "0.13.0-alpha.4" }, "../paquete.backups/backup-3/otro": "", "../paquete.backups/otra/install.json": { version: "9.9.9" } },
    project: { "WORK.md": "# Work\n\n## Goal\nShip the parser.\nAnd more.\n\n## Tasks\n- [x] T1\n- [x] T2 · Render\n" }, git: repository("main"),
    home: { "preview/models.json": { schema: 1, agents: { riesgo: { model: "a/b", thinking: "high" } }, profile: "mixto", profiles: { mixto: { riesgo: { model: "a/b", thinking: "high" } } } } },
    sessions: [{ ...pi("una sola", IDS[1]!, 5), path: `preview/pi-agent/sessions/x_${IDS[1]}.jsonl` }],
  }, TOOLS),
  place("ajustes rotos y HEAD suelto", {
    root: { "runtime.json": PINS, ".n-ein-channel": "stable", "install.json": { version: "0.2.0" }, "bin/pi": prints("1.11.0"), "bin/n-ein-previewer": prints(JSON.stringify({ head: "b", reviewable: true, session: "s", reviewed: "a" })) },
    project: { "WORK.md": "# E\n\n## Tareas\n- [x] T1 · Uno\n- [ ] T2 · Del dueño - espera: el dueño\n- [ ] Otra cosa – espera: alguien\n" }, git: (project) => { repository("main")(project); git(project, "checkout", "-q", "--detach"); },
    home: { "stable/models.json": { schema: 1, agents: { riesgo: { model: "bad model", thinking: "high" } } }, "stable/lang.json": "{roto", "stable/tui-sessions.json": "{roto" },
  }, { N_EIN_PI_BIN: "$PAQUETE/bin/pi", N_EIN_CLAUDE_BIN: "/no/existe" }),
  place("sin tareas y sin revisar", {
    root: { "runtime.json": { ...PINS, pi: { model: "x/y" }, routing: {} }, ".n-ein-channel": "raro", "install.json": {}, "bin/pi": prints("1.11.0"), "bin/n-ein-previewer": prints(JSON.stringify({ head: "b", reviewable: true, reviewed: null })) },
    project: { "WORK.md": "# Acuerdo\n\n## Acuerdo confirmado\nCopiar apuntes por fecha.\n" }, git: repository("main"), home: { "ajustes.json": "[]" },
  }, { N_EIN_PI_BIN: "$PAQUETE/bin/pi", N_EIN_MODELS_FILE: "$HOGAR/ajustes.json", N_EIN_LANG_FILE: "$HOGAR/no-hay.json" }),
  place("revisado y limpio", { root: { "runtime.json": PINS, "bin/n-ein-previewer": prints(JSON.stringify({ head: "b", reviewable: true, reviewed: "b", current: 0 })), "bin/n-ein-work": "#!/bin/sh\necho roto\n" }, project: { "docs/work/a.md": "Estado: activo · Rama: a\n", "docs/work/b.md": "Estado: activo · Rama: b\n" }, git: repository("main") }),
  place("revisión en marcha", { root: { "runtime.json": PINS, "bin/n-ein-previewer": prints(JSON.stringify({ head: "b", reviewable: true, reviewed: null, running: { started: "2026-12-30T10:00:00Z", head: "b" }, last: null })) }, git: repository("main") }),
  place("revisión sin terminar", { root: { "runtime.json": PINS, "bin/n-ein-previewer": prints(JSON.stringify({ head: "b", reviewable: true, reviewed: "a", running: null, last: { status: "failed", head: "b" } })) }, git: repository("main") }),
  place("un vigente", { root: { "runtime.json": PINS, "bin/n-ein-previewer": prints(JSON.stringify({ head: "b", reviewable: true, reviewed: "b", current: 1 })) }, project: { "encargo.md": WORK }, git: repository("main") }, { N_EIN_WORK_DOC: "encargo.md" }),
];
