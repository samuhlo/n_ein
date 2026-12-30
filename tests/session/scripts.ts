// [DATA] Guiones de la sesión: lo que se teclea, lo que cuenta el motor y los tamaños por los que pasa.
// Los escritos a mano recorren cada función; los aleatorios buscan lo que a nadie se le ocurrió.
import type { EngineEvent, Stats } from "../../session/src/engine.ts";
import type { Change, Commit } from "../../session/src/steps.ts";
import type { TaskState } from "../../pi-package/claude-plugin/hooks/work-core.ts";

export type SurveyData = {
  doc: boolean; path?: string; closed?: boolean; objective: string; branch: string; stats: Stats;
  tasks: { state: TaskState; text: string }[];
  changes: Change[]; commits?: Commit[]; merged?: string;
};
/** `differs`: Go deja el cursor fuera de la vista al pegar o recuperar más filas de las que caben, hasta la tecla siguiente. */
export type Step =
  | { resize: [number, number] } | { key: string; differs?: true } | { text: string } | { paste: string; differs?: true } | { wait: number } | { event: EngineEvent }
  | { survey: SurveyData } | { mouse: "press" | "drag" | "release"; at: [number, number] } | { wheel: number; at: [number, number] }
  | { focus: boolean } | { queue: string[] }
  /** Pi rechaza lo que se le pida con ese motivo; una extensión impide cambiar de sesión; otro proceso escribe models.json. */
  | { reject: string } | { keep: boolean } | { stored: string };
export type Script = {
  name: string; lang: "es" | "en"; motion: "full" | "calm" | "off"; color: boolean; resumed: boolean;
  /** Con catálogo y ajustes de modelos; `settings` es lo guardado antes de empezar. */
  models: boolean; settings: string; reopen: boolean;
  survey: SurveyData; history: EngineEvent[]; commands: { name: string; description: string }[];
  files: string[]; patch: string; sessions: { id: string; path: string; last: string; when: number }[];
  steps: Step[];
};

const stats = (contextPercent: number, output = 0): Stats => ({ session: "s-1", model: "nein/auto", thinking: "medium", contextPercent, output });
export const SURVEY: SurveyData = {
  doc: true,
  objective: "el aviso de versión nueva cabe en 80 columnas sin mover el menú",
  tasks: [
    { state: "done", text: "T1 · reproducir en 80 columnas — test rojo" },
    { state: "done", text: "T2 · test del recorte — verde" },
    { state: "open", text: "T3 · partir el aviso por sus separadores sin cortar ninguna palabra — lo que entrega. Blocked by: T2." },
    { state: "waiting", text: "T4 · notas de versión — espera: Samu" },
    { state: "dropped", text: "T5 · otra cosa — descartada: no hace falta" },
    { state: "open", text: "T6 · revisar en **Herdr** y por `ssh`" },
  ],
  changes: [
    { path: "go/cmd/n-ein/ui.go", added: 9, removed: 3 }, { path: "go/cmd/n-ein/ui_test.go", added: 14, removed: 0 },
    { path: "docs/una/carpeta/bastante/larga/para/que/no/quepa/notas-de-version.md", added: 120, removed: 1040 }, { path: "imagen.png", added: 0, removed: 0 },
  ],
  branch: "feat/aviso-80col",
  stats: stats(38.2),
};
const FINISHED: SurveyData = { ...SURVEY, path: "docs/work/closed/aviso.md", closed: true, tasks: SURVEY.tasks.filter((task) => task.state !== "waiting").map((task) => (task.state === "open" ? { ...task, state: "done" } : task)) };
const BARE: SurveyData = { doc: false, objective: "", tasks: [], changes: [], branch: "", stats: { ...stats(-1), session: "" } };
const LONG: SurveyData = {
  ...SURVEY,
  tasks: Array.from({ length: 24 }, (_, index) => ({ state: index < 9 ? "done" : "open", text: `T${index + 1} · tarea número ${index + 1} con un título que pide más de una línea en el carril — detalle` })),
  changes: Array.from({ length: 15 }, (_, index) => ({ path: `src/modulo-${index}/fichero.ts`, added: index * 3, removed: index })),
};
/** Una rama con commits propios: dos ficheros se están tocando y debajo hay seis pasos, uno de ellos con pruebas y documentación. */
const HOUR = 3_600_000, MORNING = Date.UTC(2026, 11, 11, 9);
const OWN: SurveyData = {
  ...SURVEY, changes: SURVEY.changes.slice(0, 2),
  commits: [
    { id: "c6", title: "el aviso sale una vez y se cambia con /limite", when: MORNING - HOUR / 12, changes: [{ path: "src/avisos.ts", added: 41, removed: 18 }, { path: "tests/avisos.ts", added: 9, removed: 0 }, { path: "tests/limite.ts", added: 5, removed: 0 }, { path: "docs/guia.md", added: 1, removed: 0 }] },
    { id: "c5", title: "corto", when: MORNING - HOUR, changes: [{ path: "docs/closed/plan.md", from: "docs/plan.md", added: 1, removed: 0 }] },
    { id: "c4", title: "un título tan largo que ni en dos líneas del carril más ancho cabe entero, así que se corta donde toca y lo dice con sus puntos", when: MORNING - 30 * HOUR, changes: SURVEY.changes.slice(2) },
    ...["c3", "c2", "c1"].map((id) => ({ id, title: `paso ${id}`, when: MORNING - 90 * HOUR, changes: [{ path: `src/${id}.ts`, added: 2, removed: 1 }] })),
  ],
};
/** Con todo guardado y la rama ya en main. */
const LANDED: SurveyData = { ...OWN, changes: [], merged: "main" };
const PATCH = `diff --git a/ui.go b/ui.go
--- a/ui.go
+++ b/ui.go
@@ -38,7 +38,9 @@ func notice(parts []string) string {
 \tif len(parts) == 0 {
 \t\treturn ""
 \t}
-\treturn center(strings.Join(parts, " · "), width)
+\t// Parte por los separadores.
+\treturn wrapParts(parts, " · ", width-4)
 }
@@ -90,3 +92,20 @@
 func otra() {
${Array.from({ length: 30 }, (_, index) => `+\tlinea${index} := "una línea añadida bastante larga para que haya que recortarla en una terminal de ochenta columnas"`).join("\n")}
 }
`;
const COMMANDS = [
  { name: "permisos", description: "Cambiar el modo de permisos" }, { name: "nein:estado", description: "Estado del encargo" },
  { name: "nein:models", description: "oculto" }, { name: "skill:review", description: "Review the changes since a fixed point against what was asked and the repo's standards, probing the behaviour" },
];
const FILES = ["go/cmd/n-ein/ui.go", "go/cmd/n-ein/ui_test.go", "README.md", "docs/guia.md", "notas.md", "src/ñandú/índice.ts"];

const base: Omit<Script, "name" | "steps"> = {
  lang: "es", motion: "calm", color: true, resumed: false, models: false, settings: "", reopen: false,
  survey: SURVEY, history: [], commands: COMMANDS, files: FILES, patch: PATCH, sessions: [],
};

/** Una sesión sin nada en marcha, para medir qué se mueve. */
export const STILL: Script = { ...base, name: "quieta", steps: [] };

const ANSWER = `## // 001 Qué cambia

El aviso ya no se corta en 80 columnas: \`wrapParts\` lo parte por sus separadores y la **segunda línea** va con la misma sangría. Mira [la guía](docs/guia.md) o https://ejemplo.org/una/direccion/muy/larga/que/no/cabe/en/ningun/sitio/estrecho.

// 002 Sin marca de título

- el corte cae siempre en \` · \`, nunca a media palabra, y si la línea del elemento es larga sigue con sangría
  - un nivel más, con *énfasis* y _otro_ y un_nombre_con_guiones
1. primero
2) segundo

> una cita que también es lo bastante larga como para ocupar más de una línea en ochenta columnas de ancho

\`\`\`go title=ui.go
func notice(parts []string, width int) []string {
\t// Parte por los separadores, sin cortar una palabra. /* no */
\treturn wrapParts(parts, " · ", 0x1F-4) // fin
}
\`\`\`

\`\`\`diff
@@ -1 +1 @@
-antes
+después
\`\`\`

| ancho | líneas | qué hace el menú en cada caso, contado con detalle |
|---|---|---|
| 120 | 1 | se queda en la **fila 9** porque el alto se reserva antes de pintar |
| 80 | 2 | fila 9 \\| igual |

---
日本語のテキストも幅を守る。 Fin.`;

const tool = (id: string, name: string, args: Record<string, unknown>, output = "", more: Partial<Extract<EngineEvent, { type: "toolEnd" }>> = {}): Step[] => [
  { event: { type: "toolStart", id, name, args } }, { wait: 700 },
  { event: { type: "toolEnd", id, name, output, ran: true, ...more } },
];
const P = "/home/samu/proyecto";
const lines = (count: number): string => Array.from({ length: count }, (_, index) => `línea ${index + 1}`).join("\n");
const TOOLS: Step[] = [
  ...tool("a", "read", { path: `${P}/go/cmd/n-ein/ui.go`, offset: 30, limit: 60 }, 'package main // x\n\nconst a = "b\\"c" /* abre\nsigue */ + 12\n'),
  ...tool("b", "read", { path: `${P}/pi-package/skills/tdd/SKILL.md` }, "# x"),
  ...tool("c", "grep", { pattern: "wrapParts", path: "go" }, "go/ui.go:88:func wrapParts()\notra cosa"),
  ...tool("d", "edit", { path: "go/ui.go" }, "ok", { details: { diff: " 41 func a\n-42 \treturn b\n+42 \treturn c\n 43 }" } }),
  ...tool("e", "bash", { command: "cd go &&\n go test ./cmd/n-ein -run TestHome" }, lines(60)),
  ...tool("f", "bash", { command: "false" }, "Command exited with code 1\nFAIL", { failed: true }),
  ...tool("g", "write", { path: "notas.sql", content: "SELECT * FROM notas -- todas\nWHERE id = 1" }, "ok"),
  ...tool("h", "nein_ask", { questions: [{ question: "¿Uno?" }, { question: "¿Dos?" }] }, "", { details: { answered: 2 } }),
  ...tool("i", "codegraph_explore", { query: "quién llama a X" }, "Found 12 symbols across 1 file"),
  ...tool("j", "mcp__context7__get_docs", { zeta: 1, query: "react" }, "x"),
  ...tool("k", "ls", {}, "No files found"),
  ...tool("l", "nein_set_task", { clase: "riesgo" }, "manual selection", { failed: true }),
  ...tool("m", "bash", { command: "rm -rf /" }, "", { failed: true, ran: false }),
  ...tool("n", "nein_job", { action: "start", command: "bun test" }, "a\nlisto"),
];
const say = (text: string, stop = "stop"): Step[] => [
  { event: { type: "text", block: 1, text: text.slice(0, 40) } }, { event: { type: "text", block: 1, text: text.slice(40) } },
  { event: { type: "message", stop, blocks: [{ index: 0, thinking: true, text: "Miro cómo se **compone** el aviso.\n\n- y dónde" }, { index: 1, thinking: false, text }] } },
];
const SIZES: Step[] = ([[200, 50], [120, 34], [110, 30], [109, 30], [80, 24], [60, 20], [40, 10], [39, 10], [120, 34]] as const).map(([w, h]) => ({ resize: [w, h] }));
const turn = (prompt: string, ...steps: Step[]): Step[] => [
  { text: prompt }, { key: "enter" }, { event: { type: "user", text: prompt } }, { wait: 300 }, { event: { type: "thinking", block: 0, text: "Miro cómo se compone" } },
  ...steps, { event: { type: "settled", aborted: false } }, { survey: { ...SURVEY, stats: stats(41.6, 1_234) } },
];
const keys = (...names: string[]): Step[] => names.map((key) => ({ key }));

const GUARD: Step = { event: { type: "question", question: { id: "q1", method: "confirm", title: "Comando destructivo", message: "rm recursivo fuera del temporal.\n\nrm -rf victima\n\n¿Lo ejecuto?" } } };
const SELECT: Step = { event: { type: "question", question: { id: "q2", method: "select", title: "// 002  DECISIÓN · 2 de 4 · quedan 2\n¿Dejo también el test?", options: ["sí, con el caso de 80 columnas — añade el test que lo reproduce y deja constancia de todo lo que se ha visto por el camino", "no, solo el arreglo", "enséñame antes el diff — sin tocar nada"] } } };
const LIST: Step = { event: { type: "question", question: { id: "q3", method: "select", title: "// 004 PROCESOS", options: Array.from({ length: 30 }, (_, index) => `proceso ${index + 1} — detalle ${index + 1}`) } } };

const CURATED: Script[] = [
  { ...base, name: "vacía", steps: [...SIZES, { focus: false }, { focus: true }, ...keys("?"), ...SIZES, ...keys("down", "pgdown", "k", "esc")] },
  { ...base, name: "vacía sin color ni carril", color: false, survey: BARE, lang: "en", steps: [...SIZES, ...keys("alt+t", "ctrl+b", "tab", "ctrl+c"), { wait: 500 }, { wait: 1600 }, ...keys("ctrl+c")] },
  { ...base, name: "apertura animada", motion: "full", steps: [{ resize: [120, 34] }, ...Array.from({ length: 30 }, () => ({ wait: 80 }))] },
  {
    ...base, name: "un turno entero",
    steps: [
      { resize: [120, 34] }, { event: { type: "status", key: "nein-branch", text: "rama feat/aviso" } }, { event: { type: "status", key: "nein-usage", text: "Codex 5h 23% (1h 5m) · sem 76% (23h 59m) │ Claude 5h 92%" } },
      { event: { type: "status", key: "nein-permissions", text: "// AUTOMÁTICO" } }, { event: { type: "route", model: "openai-codex/gpt-6.2-sol", thinking: "high", job: "riesgo" } },
      ...turn("corta el aviso en dos líneas", ...TOOLS, ...say(ANSWER)), ...SIZES, ...keys("ctrl+o"), ...SIZES, ...keys("home", "pgdown", "ctrl+t", "end", "ctrl+o", "ctrl+t"),
      ...keys("tab", "k", "k", "enter", "j", "left", "y", "c", "g", "y", "G", "[", "]", "?", "esc", "tab", "j", "down", "down", "c"),
      ...keys("ctrl+up", "ctrl+up", "ctrl+down", "ctrl+down", "shift+up", "alt+down"),
    ],
  },
  {
    ...base, name: "lo que sigue por su cuenta",
    steps: [{ resize: [120, 40] }, ...["revisor · empezando", "revisor · 6 min", "revisor · 3 por valorar"].map((text): Step => ({ event: { type: "status", key: "nein-reviewer", text } })),
      { event: { type: "status", key: "nein-jobs", text: "proceso build de la documentación entera · /nein:procesos" } }, ...SIZES, { event: { type: "status", key: "nein-reviewer", text: "" } }, { event: { type: "status", key: "nein-jobs", text: "" } }],
  },
  ...(["full", "off"] as const).map((motion): Script => ({
    ...base, name: `movimiento ${motion}`, motion,
    steps: [{ resize: [120, 34] }, { wait: 3000 }, { text: "hola" }, { key: "enter" }, { wait: 80 }, { event: { type: "user", text: "hola" } }, { wait: 90 },
      { event: { type: "text", block: 0, text: "Una respuesta que llega a golpes, sin acentos, para ver como se revela poco a poco en la pantalla.\n\nY otro parrafo mas." } },
      ...Array.from({ length: 12 }, () => ({ wait: 80 })), { event: { type: "message", stop: "toolUse", blocks: [] } }, { event: { type: "toolStart", id: "a", name: "bash", args: { command: "bun test" } } }, { wait: 80 },
      { event: { type: "toolEnd", id: "a", name: "bash", output: "ok", ran: true } }, { wait: 80 }, { wait: 80 }, { wait: 80 }, { wait: 80 }, GUARD, { wait: 80 }, { wait: 80 }, { wait: 300 }, { key: "esc" },
      ...["// AUTOMÁTICO", "// ACEPTAR EDICIONES"].map((text): Step => ({ event: { type: "status", key: "nein-permissions", text } })), ...Array.from({ length: 6 }, () => ({ wait: 80 })),
      { survey: { ...SURVEY, tasks: SURVEY.tasks.map((task, index) => (index === 2 ? { ...task, state: "done" } : task)), stats: stats(88, 900) } }, { wait: 80 }, { wait: 80 }, { wait: 80 }, { wait: 200 },
      { event: { type: "settled", aborted: false } }, { text: "/movimiento" }, ...keys("enter"), { wait: 3700 }, { wait: 100 }, { wait: 100 }, { wait: 200 }, { text: "/movimiento nada" }, ...keys("enter")],
  })),
  {
    ...base, name: "preguntas",
    steps: [{ resize: [120, 34] }, { text: "limpia" }, { key: "enter" }, { event: { type: "toolStart", id: "t", name: "bash", args: { command: "rm -rf victima" } } }, GUARD, ...keys("down", "enter"), { wait: 700 }, { text: "jk" },
      ...SIZES, ...keys("tab", "up", "tab", "pgup", "down", "enter"), SELECT, LIST, { wait: 700 }, ...SIZES, ...keys("j", "enter"), { wait: 700 }, ...keys("down", "down", "down", "down", "down"), ...SIZES, ...keys("enter"),
      { event: { type: "question", question: { id: "q5", method: "input", title: "Nombre del perfil", placeholder: "escribe un nombre", timeout: 30_000 } } }, { wait: 800 }, { text: "día" }, { paste: "a\nb\x1b[31mc" }, ...keys("backspace"), ...SIZES, ...keys("enter"),
      { event: { type: "question", question: { id: "q6", method: "editor", title: "Notas", prefill: "una\ndos" } } }, { wait: 800 }, { text: " más" }, ...keys("enter"), { text: "tres" }, ...SIZES, ...keys("ctrl+s"),
      { event: { type: "question", question: { id: "q7", method: "confirm", title: "¿Seguro?", message: "piénsalo", timeout: 2_000 } } }, { wait: 1_000 }, { wait: 1_100 }, { event: { type: "settled", aborted: true } }],
  },
  {
    ...base, name: "modos", survey: { ...SURVEY, changes: SURVEY.changes.slice(0, 2) },
    steps: [{ resize: [120, 34] }, ...(["// AUTOMÁTICO", "// MANUAL", "// ACEPTAR EDICIONES", "// PLAN", "// SIN PERMISOS"].flatMap((text): Step[] => [{ event: { type: "status", key: "nein-permissions", text } }, { key: "shift+tab" }])), ...SIZES,
      { event: { type: "status", key: "nein-permissions", text: "// MANUAL" } }, { text: "compila" }, ...keys("enter"), { event: { type: "user", text: "compila" } }, ...keys("shift+tab", "alt+p"), { text: "/mo" }, ...keys("ctrl+u"),
      { event: { type: "toolStart", id: "t", name: "bash", args: { command: "bun run build" } } }, { event: { type: "question", question: { id: "p1", method: "select", title: "Permiso para ejecutar\nbun run build", options: ["Sí", "Sí, siempre — este comando exacto, durante la sesión", "Sí, y automático — en adelante un modelo revisa lo arriesgado", "No"] } } },
      { wait: 700 }, ...keys("j"), ...SIZES, ...keys("down", "enter"), { event: { type: "toolEnd", id: "t", name: "bash", output: "ok", ran: true } },
      { event: { type: "toolStart", id: "u", name: "edit", args: { path: "src/a.ts" } } }, { event: { type: "question", question: { id: "p2", method: "select", title: "Permiso para editar\nsrc/a.ts\n- const a = 1;\n+ const a = 2;", options: ["Sí", "Sí, y aceptar ediciones — las del proyecto, sin preguntar más", "No"] } } }, { wait: 700 }, ...keys("esc"),
      { event: { type: "settled", aborted: false } }],
  },
  {
    ...base, name: "editor y listas",
    steps: [{ resize: [80, 24] }, { text: "una línea bastante larga que se parte en varias filas porque no cabe entera en el ancho de la terminal, ni por asomo" }, ...keys("up", "up", "left", "ctrl+left", "ctrl+right", "ctrl+w", "alt+d", "ctrl+a", "ctrl+k", "ctrl+u"),
      { paste: "uno\r\ndos\ttab\ntres\ncuatro\ncinco\nseis\nsiete\nocho", differs: true }, ...keys("up", "up", "up", "up", "up", "up", "up", "ctrl+e", "backspace", "delete", "shift+enter", "ctrl+j", "down", "down"), ...SIZES, ...keys("ctrl+c"), { key: "ctrl+p", differs: true }, ...keys("ctrl+n"),
      { text: "/" }, ...keys("down", "down", "up"), { text: "mo" }, ...SIZES, ...keys("tab", "ctrl+u"), { text: "/rev" }, ...keys("esc", "backspace"), ...keys("ctrl+u"), { text: "mira @uig" }, ...SIZES, ...keys("down", "enter"), { text: "y @índ" }, ...keys("tab"),
      ...keys("enter"), { text: "otra cosa" }, ...keys("enter"), { event: { type: "queue", steering: ["otra cosa", "y una más larga\ncon dos líneas"], followUp: ["luego"] } }, ...SIZES, { queue: ["otra cosa", "luego"] }, ...keys("esc"),
      { event: { type: "settled", aborted: true } }, ...keys("ctrl+u", "ctrl+p", "ctrl+p", "ctrl+p", "ctrl+n", "ctrl+n", "ctrl+n")],
  },
  {
    ...base, name: "carril largo", survey: LONG, color: false,
    steps: [{ resize: [120, 34] }, { resize: [120, 60] }, { resize: [160, 24] }, { wheel: 1, at: [150, 5] }, { wheel: 1, at: [150, 5] }, { wheel: 1, at: [10, 5] }, { wheel: -1, at: [150, 5] }, ...keys("alt+t"), { resize: [240, 40] }, ...keys("tab", "j", "j", "j", "j", "j", "j", "j", "j", "j", "k"),
      { wheel: 1, at: [20, 5] }, ...keys("pgdown", "pgup", "ctrl+b", "ctrl+b", "esc", "alt+t"), { mouse: "press", at: [230, 12] }, { mouse: "release", at: [230, 12] }, ...keys("ctrl+b", "alt+t"), { resize: [100, 30] }, ...keys("alt+t")],
  },
  {
    ...base, name: "ratón y búsqueda",
    steps: [{ resize: [120, 34] }, ...turn("explica", ...TOOLS.slice(0, 9), ...say(ANSWER)), ...turn("otra", ...say("Corta y con `código`.")), { mouse: "press", at: [4, 8] }, { mouse: "drag", at: [30, 8] }, { mouse: "drag", at: [12, 14] }, { mouse: "release", at: [12, 14] },
      { mouse: "press", at: [4, 6] }, { mouse: "drag", at: [6, 0] }, { mouse: "drag", at: [6, 0] }, { mouse: "drag", at: [60, 40] }, { mouse: "release", at: [60, 40] }, ...keys("home"), ...Array.from({ length: 12 }, (_, row): Step[] => [{ mouse: "press", at: [6, 2 + row] }, { mouse: "release", at: [6, 2 + row] }]).flat(),
      { mouse: "press", at: [100, 14] }, { mouse: "release", at: [100, 14] }, ...keys("esc"), ...keys("ctrl+f"), { text: "línea" }, ...keys("enter", "down", "up", "backspace"), { text: "zzz" }, ...SIZES, ...keys("esc", "ctrl+f"), { paste: "aviso" }, ...keys("esc")],
  },
  {
    ...base, name: "encargo terminado", color: false,
    // Terminado, sigue ahí al preguntar; al editar tras otra petición cede el sitio, y el siguiente abierto manda.
    steps: [{ resize: [120, 34] }, ...turn("cierra el encargo"), { survey: FINISHED }, ...SIZES, { text: "¿qué cambió?" }, ...keys("enter"), { event: { type: "user", text: "¿qué cambió?" } },
      { event: { type: "toolStart", id: "l", name: "bash", args: { command: "git log" } } }, { event: { type: "toolEnd", id: "l", name: "bash", output: "ok", ran: true } },
      { event: { type: "toolStart", id: "d", name: "edit", args: { path: "docs/work/closed/aviso.md" } } }, { event: { type: "toolEnd", id: "d", name: "edit", output: "", ran: true } }, { event: { type: "settled", aborted: false } },
      { text: "/movimiento nada" }, ...keys("enter"), { text: `cambia el color del botón de guardar ${"y el de cancelar ".repeat(12)}` }, ...keys("enter"), { event: { type: "user", text: "" } },
      { event: { type: "toolStart", id: "e", name: "edit", args: { path: "Boton.vue" } } }, { event: { type: "toolEnd", id: "e", name: "edit", output: "", ran: true } }, { event: { type: "settled", aborted: false } }, ...SIZES, ...keys("alt+t"), { survey: SURVEY }, { survey: FINISHED }],
  },
  {
    ...base, name: "cambios",
    steps: [{ resize: [120, 34] }, ...keys("tab"), ...SIZES, ...keys("down", "down", "down", "down", "down", "pgdown", "pgdown", "pgdown", "up", "j", "j", "k", "c"), ...keys("tab", "down", "c"), ...keys("tab"), { survey: { ...SURVEY, changes: SURVEY.changes.slice(1) } }, { survey: { ...SURVEY, changes: [] } }],
  },
  {
    ...base, name: "cambios de la rama", survey: OWN,
    steps: [{ resize: [120, 34] }, ...keys("alt+c"), { resize: [80, 24] }, ...keys("alt+c"), { resize: [120, 34] }, { mouse: "press", at: [90, 13] }, { mouse: "release", at: [90, 13] }, ...keys("alt+c", "tab"), ...SIZES,
      ...keys("j", "alt+c", "alt+c", "j", "j", "j", "alt+c"), { survey: LANDED }, ...keys("tab", "alt+c", "tab", "alt+c", "tab"), { survey: { ...OWN, merged: "main" } }, { survey: SURVEY }, ...keys("tab", "alt+c")],
  },
  {
    ...base, name: "pasos uno a uno", survey: OWN, color: false, lang: "en",
    // Un clic abre un paso y otro lo pliega; el de su línea de pruebas y documentación enseña la primera.
    steps: [{ resize: [120, 50] }, { mouse: "press", at: [90, 20] }, { mouse: "release", at: [90, 20] }, { mouse: "press", at: [90, 25] }, { mouse: "release", at: [90, 25] }, ...keys("j", "j", "esc"), { mouse: "press", at: [90, 20] }, { mouse: "release", at: [90, 20] }, { survey: LANDED }, ...SIZES],
  },
  {
    ...base, name: "acciones y sesiones", sessions: [{ id: "s-1", path: "/s/1", last: "la abierta", when: 1_797_000_000_000 }, { id: "s-2", path: "/s/2", last: "corta el aviso\nen dos", when: 1_796_900_000_000 }],
    steps: [{ resize: [120, 34] }, ...keys("alt+k", "down", "down", "pgdown", "up"), ...SIZES, { text: "tare" }, ...keys("enter"), ...keys("alt+k"), { text: "revi" }, ...keys("enter", "ctrl+u"), ...keys("alt+k"), { text: "zzzz" }, ...keys("enter", "backspace", "esc"), { text: "/sesiones" }, ...keys("enter"), ...SIZES, ...keys("enter", "ctrl+u"),
      { text: "/sesiones" }, ...keys("enter", "down", "enter"), { text: "/nuevo" }, ...keys("enter"), { text: "/compactar" }, ...keys("enter"), { event: { type: "compacting" } }, { wait: 900 }, { event: { type: "compacted", aborted: false, error: "", before: 151_200, after: 900 } }, { event: { type: "compacted", aborted: true, error: "", before: 0, after: 0 } }],
  },
  {
    ...base, name: "fallos y caída", reopen: true,
    steps: [{ resize: [80, 24] }, { focus: false }, { text: "hola" }, ...keys("enter"), { event: { type: "message", stop: "error", error: "529 overloaded", blocks: [] } }, { event: { type: "retrying", attempt: 1, max: 3, delay: 1_500, error: "529 overloaded" } }, { event: { type: "retried", success: false, error: "529" } },
      { event: { type: "message", stop: "error", error: "No API key found", blocks: [] } }, { event: { type: "notice", level: "warning", text: "un aviso\ncon dos líneas y una de ellas bastante más larga que el ancho de la pantalla de ochenta" } }, { event: { type: "settled", aborted: false } }, SELECT, { wait: 700 }, ...keys("esc"),
      { event: { type: "exited", error: `exit status 1 · ${lines(14)}` } }, ...SIZES, ...keys("r"), { text: "x" }, { event: { type: "exited", error: "corta" } }, ...keys("q")],
  },
  {
    ...base, name: "rechazos", models: true, settings: "", reopen: true, sessions: [{ id: "s-1", path: "/s/1", last: "la abierta", when: 1_797_000_000_000 }, { id: "s-2", path: "/s/2", last: "otra", when: 1_796_900_000_000 }],
    steps: [{ resize: [104, 30] }, { reject: "No model selected" }, { text: "hola" }, ...keys("enter"), { text: "/sesiones" }, ...keys("enter", "down", "enter"), { text: "/modelos" }, ...keys("enter", "enter"), { text: "luna" }, ...keys("enter", "s", "esc"),
      { reject: "" }, { text: "sigue" }, ...keys("enter"), { event: { type: "user", text: "sigue" } }, { reject: "cola cerrada" }, { text: "y esto" }, ...keys("enter"), { reject: "" }, { text: "/sesiones" }, ...keys("enter"), { event: { type: "settled", aborted: false } },
      { keep: true }, { text: "/nuevo" }, ...keys("enter"), { text: "/sesiones" }, ...keys("enter", "down", "enter"), { keep: false },
      { text: "/modelos" }, ...keys("enter", "e", "down", "down", "down", "down", "e"), { stored: "{roto" }, ...keys("s", "esc", "esc"), { text: "/nein:models" }, ...keys("enter", "esc"),
      { event: { type: "exited", error: "se cayó" } }, { reject: "exec: n-ein-dev: no such file" }, ...keys("r", "x")],
  },
  {
    ...base, name: "reanudada", resumed: true, motion: "full",
    history: [{ type: "user", text: "antes" }, ...TOOLS.flatMap((step) => ("event" in step ? [step.event] : [])), { type: "message", stop: "stop", blocks: [{ index: 0, thinking: false, text: ANSWER }] }],
    steps: [{ resize: [120, 34] }, { wait: 80 }, ...keys("home", "tab", "g", "enter", "enter", "h", "ctrl+t", "end", "esc")],
  },
  ...(["", JSON.stringify({ schema: 1, agents: { ordinario: { model: "local/eco", thinking: "off" } }, claude: { effort: "high" }, profile: "eco", profiles: { eco: { ordinario: { model: "local/eco", thinking: "off" } }, "claude total": { principal: { model: "claude-bridge/claude-opus-5-5", thinking: "high" } } } }), "{roto", JSON.stringify({ schema: 1, agents: { riesgo: { model: "bad model", thinking: "high" } } })]).map((settings, index): Script => ({
    ...base, name: `modelos ${index}`, models: true, settings, survey: { ...SURVEY, stats: stats(-1) },
    steps: [{ resize: [120, 34] }, { event: { type: "route", model: "openai-codex/gpt-6-luna", thinking: "high", job: "mecanico" } }, { text: "/modelos" }, ...keys("enter"), ...SIZES, { resize: [64, 20] }, { resize: [52, 20] }, { resize: [120, 34] }, ...keys("e", "enter"), ...SIZES, { text: "opus" }, ...keys("enter", "e", "left"), ...keys("esc", "down", "e", "e", "down", "enter"),
      { text: "otro/modelo:x" }, ...SIZES, ...keys("enter", "down", "r", "p", "p", "p", "p", "g"), { text: "paquete" }, ...keys("enter", "ctrl+u"), { text: "día uno" }, ...SIZES, ...keys("enter", "down", "down", "down", "down", "e", "e"), ...keys("n"), { text: " bis" }, ...keys("enter", "p", "esc", "x", "s"), { text: "/modelos" }, ...keys("enter", "p", "s"), { text: "/modelos" }, ...keys("enter", "esc")],
  })),
];

// -----------------------------------------------------------------------------
// ALEATORIOS
// -----------------------------------------------------------------------------

// Sin ctrl+w: tras un espacio inicial, Go borra también el espacio.
const KEYS = ["enter", "enter", "esc", "tab", "tab", "up", "down", "left", "right", "pgup", "pgdown", "home", "end", "backspace", "j", "k", "c", "y", "g", "G", "h", "[", "]", "?", "ctrl+o", "ctrl+t", "ctrl+b", "ctrl+f", "alt+t", "alt+k", "ctrl+up", "ctrl+down", "ctrl+u", "ctrl+p", "ctrl+n", "shift+up", "alt+down", "shift+enter"];
const TEXTS = ["hola", "corta el aviso en dos", "/", "/mod", "@ui", " ", "línea ñ", "s", "n", "/movimiento", "/sesiones", "/nuevo"];
const FRAGMENTS = ["Un párrafo con **negrita** y `código`. ", "\n\n", "- elemento\n", "```ts\nconst a = 1; // x\n", "```\n", "| a | b |\n|---|---|\n| 1 | dos y más |\n", "// 003 Título\n", "> cita\n", "texto suelto que sigue y sigue hasta que no cabe ", "日本語 "];
const NAMES = ["read", "bash", "edit", "grep", "write", "nein_ask", "ls"];

export function randomScript(seed: number, count: number): Script {
  let state = seed * 2_654_435_761;
  // mulberry32: la misma semilla da siempre el mismo guion.
  const random = (): number => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296; };
  const motion = seed % 3 === 0 ? "full" : seed % 3 === 1 ? "calm" : "off";
  // Con todo el movimiento el texto se revela a ritmo, y Go cuenta bytes donde TS cuenta letras.
  const fragments = motion === "full" ? FRAGMENTS.map((text) => text.normalize("NFD").replace(/[^\x00-\x7f]/g, "")) : FRAGMENTS;
  const under = (limit: number): number => Math.floor(random() * limit);
  const pick = <T>(list: readonly T[]): T => list[under(list.length)]!;
  const steps: Step[] = [{ resize: [pick([60, 80, 112, 120, 170]), pick([14, 24, 34, 45])] }];
  const open: string[] = [];
  let id = 0, asked = 0, block = 0;
  const event = (value: EngineEvent): void => { steps.push({ event: value }); };
  while (steps.length < count) {
    const dice = random();
    if (dice < 0.34) steps.push({ key: pick(KEYS) });
    else if (dice < 0.44) steps.push({ text: pick(TEXTS) });
    else if (dice < 0.5) steps.push({ wait: pick([80, 160, 700, 2_500]) });
    else if (dice < 0.64) event({ type: random() < 0.8 ? "text" : "thinking", block, text: pick(fragments) });
    else if (dice < 0.72) { const next = `t${++id}`; open.push(next); event({ type: "toolStart", id: next, name: pick(NAMES), args: { path: pick(FILES), command: "bun test", pattern: "x" } }); }
    else if (dice < 0.81) { const done = open.shift(); if (done) event({ type: "toolEnd", id: done, name: "bash", output: pick(["", "una\ndos", lines(50)]), failed: random() < 0.15, ran: true }); }
    else if (dice < 0.86) { event({ type: "message", stop: pick(["stop", "toolUse", "error"]), error: "", blocks: [] }); block = under(3); }
    else if (dice < 0.89) event({ type: "settled", aborted: random() < 0.3 });
    else if (dice < 0.92) event({ type: "question", question: { id: `p${++asked}`, method: pick(["confirm", "select", "input"] as const), title: pick(["¿Sigo?", "Comando destructivo", "PERFIL"]), options: ["una — con nota", "dos"], message: "un mensaje" } });
    else if (dice < 0.94) steps.push({ resize: [pick([38, 60, 80, 112, 120, 170]), pick([9, 14, 24, 34, 45])] });
    else if (dice < 0.96) steps.push({ wheel: pick([-1, 1]), at: [pick([10, 100, 150]), 8] });
    else if (dice < 0.98) { const x = under(110), y = under(30); steps.push({ mouse: "press", at: [x, y] }); if (random() < 0.5) steps.push({ mouse: "drag", at: [under(110), under(34)] }); steps.push({ mouse: "release", at: [x, y] }); }
    else steps.push({ survey: pick([SURVEY, LONG, BARE]) });
  }
  return { ...base, name: `aleatorio ${seed}`, motion, color: random() < 0.7, lang: pick(["es", "en"] as const), survey: pick([SURVEY, LONG, BARE]), steps };
}

export const scripts = (random: number): Script[] => [...CURATED, ...Array.from({ length: random }, (_, seed) => randomScript(seed + 1, 90))];
