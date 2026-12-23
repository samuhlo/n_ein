// [DATA] Guiones del launcher: con qué se abre, lo que se teclea y lo que se sabe de versiones nuevas.
import type { AppState, Row } from "../../launcher/src/state.ts";
import type { Found } from "../../launcher/src/update.ts";

/** `found` llega solo; `checked` contesta a «comprobar ahora», y «nada» es que GitHub no respondió. */
export type Step = { resize: [number, number] } | { key: string } | { text: string } | { wait: number } | { found: Found } | { checked: Found | "nada" };
export type Script = { name: string; color: boolean; intro: boolean; view: number; state: AppState; steps: Step[] };

const row = (label: string, value: string, source: string, action = ""): Row => ({ label, value, source, action });
const STATE: AppState = {
  menu: [
    { label: "Pi", note: "", key: "p", action: "pi" }, { label: "Claude Code", note: "no disponible", key: "c", action: "" }, { label: "n_ein-tui", note: "sobre Pi", key: "t", action: "tui" },
    { label: "Revisor", note: "volver a revisar esta rama", key: "r", action: "previewer:review" }, { label: "Elegir una sesión", note: "3 recientes", key: "s", action: "view:3" },
    { label: "Estado del proyecto y de su encargo", note: "1/3 hechas", key: "e", action: "view:1" }, { label: "Encargo y evidencia", note: "vista local", key: "w", action: "work:open" },
  ],
  home: { name: "proyecto-de-nombre-largo", branch: "feat/una-rama-que-no-cabe-en-pantallas-estrechas", changes: "12 sin confirmar", channel: "preview", version: "0.13.0-alpha.5", runtimes: { pi: "1.10.0", claude: "2.1.356", claudeBridge: "0.13.4" } },
  views: [
    { title: "INICIO", rows: [] },
    { title: "ESTADO", rows: [row("proyecto", "/Users/samu/Documents/01_Proyectos/uno/con/una/ruta/que/no/cabe/en/ochenta/columnas", "cwd"), row("rama", "main", "Git"), row("comprobación", "sin comprobaciones", "docs/work/2026-12-23-un-encargo-de-nombre-largo.md")] },
    { title: "CONFIGURACIÓN", rows: [row("principal", "nein/auto · medium", "runtime.json"), row("editar", "abrir Pi y usar /nein:models", "Pi", "pi"), row("canal", "preview", ".n-ein-channel")] },
    { title: "SESIONES", rows: [row("Pi 14/12 12:30", "corta el aviso en dos líneas", "sesión", "resume-pi:uno"), row("tui 14/12 12:29", "mira esto", "nein tui", "resume-tui:dos"), row("Claude 14/12 12:26", "/handoff-pi Vuelve a Pi", "sesión", "resume-claude:tres"), row("Pi 14/12 12:20", "sin id", "sesión")] },
    { title: "SISTEMA", rows: [row("paquete", "0.13.0-alpha.5", "install.json"), row("Pi", "1.10.0", "runtime Pi de n_ein"), row("Claude", "2.1.356", "claude del sistema"), row("CodeGraph", "desconocido", "runtime CodeGraph de n_ein"), row("puente", "0.13.4", "runtime.json"), row("doctor", "integridad y runtimes", "n-ein-install", "doctor"), row("actualizaciones", "enter comprueba ahora", "releases preview", "check-update"), row("versión anterior", "0.12.0 · enter para volver", "backup", "restore")] },
  ],
};
const NONE: Found = { version: "", runtimes: {}, pending: {}, maintenance: false, versions: [] };
const NEW: Found = { version: "0.14.0-alpha.1", runtimes: { pi: "1.11.0", claude: "2.1.356", codegraph: "1.7.0", claudeBridge: "0.14.0" }, pending: { pi: { version: "1.12.0", kind: "blocked" }, claude: { version: "2.1.300", kind: "review" }, claudeBridge: { version: "0.15.0", kind: "review" } }, maintenance: false, versions: ["0.14.0-alpha.1", "0.13.0"] };
const BASE_ONLY: Found = { ...NEW, version: "0.13.0-alpha.6", runtimes: { pi: "1.11.0" }, pending: {}, maintenance: true, versions: ["0.13.0-alpha.6"] };

const base: Omit<Script, "name" | "steps"> = { color: true, intro: false, view: 0, state: STATE };
const keys = (...names: string[]): Step[] => names.map((key) => ({ key }));
const SIZES: Step[] = ([[200, 50], [120, 34], [80, 24], [60, 21], [36, 30], [100, 30]] as const).map(([w, h]) => ({ resize: [w, h] }));
const beats = (count: number, wait = 80): Step[] => Array.from({ length: count }, () => ({ wait }));
const open = (action: string): Script => ({ ...base, name: `abre ${action.replace(/\W/g, " ")}`, steps: [{ resize: [100, 30] }, ...keys(action)] });

const CURATED: Script[] = [
  { ...base, name: "portada", steps: [...SIZES, ...keys("j", "j", "k", "G", "j", "g", "k", "f", "c", "x"), ...SIZES, ...keys("s", "tab", "tab", "tab", "shift+tab", "shift+tab", "shift+tab", "e", "q")] },
  { ...base, name: "sin color", color: false, steps: [...SIZES, ...keys("tab"), ...SIZES, ...keys("tab", "tab"), ...SIZES, ...keys("tab"), ...SIZES] },
  { ...base, name: "apertura", intro: true, steps: [{ resize: [100, 30] }, ...beats(30)] },
  { ...base, name: "apertura baja con aviso", intro: true, steps: [{ resize: [100, 18] }, ...beats(4), { found: NEW }, ...beats(40)] },
  { ...base, name: "una tecla asienta", intro: true, steps: [{ resize: [100, 30] }, ...beats(3), ...keys("j"), ...beats(3)] },
  { ...base, name: "versión nueva", steps: [{ resize: [100, 34] }, ...keys("j"), { found: NEW }, ...beats(18), ...SIZES, ...keys("tab"), ...SIZES, ...keys("shift+tab", "shift+tab"), ...SIZES, ...keys("G", "tab", "enter")] },
  { ...base, name: "solo programas base", steps: [{ resize: [100, 34] }, { found: BASE_ONLY }, ...beats(4), ...SIZES, ...keys("n")] },
  { ...base, name: "versión sin runtimes", color: false, view: 4, steps: [{ resize: [100, 34] }, { found: { ...NEW, runtimes: {}, pending: {} } }, ...keys("tab"), ...SIZES, ...keys("u")] },
  { ...base, name: "pendientes", view: 4, steps: [{ resize: [100, 34] }, { found: { ...NONE, pending: NEW.pending } }] },
  { ...base, name: "comprobar ahora", view: 4, steps: [{ resize: [100, 34] }, ...keys("G", "k", "enter"), { checked: "nada" }, ...keys("enter"), { checked: { ...NONE, pending: NEW.pending } }, ...keys("k", "j", "enter"), { checked: NEW }, ...beats(3), ...keys("enter")] },
  { ...base, name: "buscar", view: 3, steps: [{ resize: [100, 30] }, ...keys("f"), { text: "CLA" }, ...keys("backspace", "enter", "j", "/"), { text: "zzz" }, ...SIZES, ...keys("esc", "f"), { text: "pi" }, ...keys("enter", "j", "enter")] },
  ...["t", "p", "enter"].map((name): Script => ({ ...base, name: `seguir con ${name}`, view: 3, steps: [{ resize: [100, 30] }, ...keys("G", name, "k", ...(name === "enter" ? [] : [name]), "k", name)] })),
  ...["p", "t", "r", "w", "esc", "ctrl+c"].map(open),
];

const KEYS = ["j", "j", "k", "g", "G", "tab", "shift+tab", "f", "/", "enter", "esc", "s", "e", "backspace", "t", "down", "up", "1"];
export function randomScript(seed: number, count: number): Script {
  let state = seed * 2_654_435_761;
  // mulberry32: la misma semilla da siempre el mismo guion.
  const random = (): number => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296; };
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const steps: Step[] = [{ resize: [pick([38, 60, 80, 120]), pick([18, 24, 40])] }];
  let told = false;
  while (steps.length < count) {
    const dice = random();
    // Con teclas que casi nunca salen: lo que abre algo termina el guion.
    if (dice < 0.8) steps.push({ key: random() < 0.97 ? pick(KEYS.filter((key) => key !== "enter" && key !== "esc" && key !== "t")) : pick(KEYS) });
    else if (dice < 0.86) steps.push({ text: pick(["pi", "Cla", "z", "ma"]) });
    else if (dice < 0.92) steps.push({ wait: pick([80, 300, 2_500]) });
    else if (dice < 0.96) steps.push({ resize: [pick([38, 60, 80, 100, 160]), pick([12, 22, 34])] });
    else if (!told) { told = true; steps.push({ found: pick([NEW, BASE_ONLY]) }); }
  }
  return { ...base, name: `aleatorio ${seed}`, color: random() < 0.7, intro: random() < 0.4, view: pick([0, 0, 1, 3, 4]), steps };
}
export const scripts = (random: number): Script[] => [...CURATED, ...Array.from({ length: random }, (_, seed) => randomScript(seed + 1, 60))];

export const NOTES = [
  { version: "0.14.0-alpha.1", text: "# n_ein 0.14.0-alpha.1\n\n<!-- n_ein-release {\"code\":\"0.13.0\"} -->\n## Qué trae\n\nUn párrafo.   \n\n### Detalle\n- uno\n\n\n" },
  { version: "0.13.0", text: "" }, { version: "0.12.0", text: "sin título" },
];
