// [UI] LO QUE LA GUARDA DICE AL USUARIO
// `nein tui` reconoce sus preguntas por el título: por eso los títulos se exportan.
import type { Mode } from "./permission-core.ts";

type Words = {
  destructive: string; remote: string; run: string; edit: string; tool: string; plan: string;
  modes: Record<Mode, { name: string; note: string }>;
  choose: string; unknown: string; bypassClosed: string; unsafeFlag: string;
  no: string; dontRun: string; yes: string; once: string; remember: string; toAuto: string; toEdits: string;
  blocked: string; blockedOften: string; noReviewer: string;
  planAuto: string; planManual: string; planMore: string; planChange: string;
};

const es: Words = {
  destructive: "Comando destructivo", remote: "Acción fuera de esta máquina", run: "Permiso para ejecutar", edit: "Permiso para editar", tool: "Permiso para usar", plan: "Plan listo",
  modes: {
    auto: { name: "automático", note: "trabaja sin preguntar; un modelo revisa lo arriesgado" },
    manual: { name: "manual", note: "pregunta antes de editar y de ejecutar" },
    edits: { name: "aceptar ediciones", note: "edita dentro del proyecto; pregunta por los comandos" },
    plan: { name: "plan", note: "investiga y propone; no cambia nada hasta que apruebas" },
    bypass: { name: "sin permisos", note: "no pregunta ni revisa" },
    dontAsk: { name: "sin preguntas", note: "deniega lo que habría que aprobar" },
  },
  choose: "Modo de permisos", unknown: "No existe ese modo", bypassClosed: "Saltarse los permisos solo se puede si abres la sesión con --dangerously-skip-permissions.",
  unsafeFlag: "--permission-mode no conoce ese modo: la sesión sigue en manual.",
  no: "No", dontRun: "No ejecutar", yes: "Sí", once: "Ejecutar una vez", remember: "Sí, siempre — este comando exacto, durante la sesión",
  toAuto: "Sí, y automático — en adelante un modelo revisa lo arriesgado", toEdits: "Sí, y aceptar ediciones — las del proyecto, sin preguntar más",
  blocked: "Bloqueado en automático", blockedOften: "El modo automático ha bloqueado varias acciones seguidas.", noReviewer: "Nadie ha podido revisarlo.",
  planAuto: "Sí, en automático — construye sin parar; un modelo revisa lo arriesgado", planManual: "Sí, en manual — apruebas cada edición y cada comando", planMore: "No, seguir planificando", planChange: "¿Qué cambiarías del plan?",
};
const en: Words = {
  destructive: "Destructive command", remote: "Action outside this machine", run: "Permission to run", edit: "Permission to edit", tool: "Permission to use", plan: "Plan ready",
  modes: {
    auto: { name: "auto", note: "works without asking; a model reviews risky actions" },
    manual: { name: "manual", note: "asks before editing and running" },
    edits: { name: "accept edits", note: "edits inside the project; asks for commands" },
    plan: { name: "plan", note: "investigates and proposes; changes nothing until you approve" },
    bypass: { name: "bypass permissions", note: "neither asks nor reviews" },
    dontAsk: { name: "don't ask", note: "denies whatever would need approval" },
  },
  choose: "Permission mode", unknown: "There is no such mode", bypassClosed: "Permissions can only be bypassed if you open the session with --dangerously-skip-permissions.",
  unsafeFlag: "--permission-mode does not know that mode: the session stays in manual.",
  no: "No", dontRun: "Do not run", yes: "Yes", once: "Run once", remember: "Yes, always — this exact command, for this session",
  toAuto: "Yes, and auto — from now on a model reviews risky actions", toEdits: "Yes, and accept edits — the ones in the project, without asking",
  blocked: "Blocked in auto mode", blockedOften: "Auto mode has blocked several actions in a row.", noReviewer: "Nobody could review it.",
  planAuto: "Yes, in auto — builds without stopping; a model reviews risky actions", planManual: "Yes, in manual — you approve every edit and command", planMore: "No, keep planning", planChange: "What would you change in the plan?",
};

export const permissionWords = (lang: string): Words => (lang === "en" ? en : es);

/** Los títulos con los que se pide permiso, en los dos idiomas. */
export const PERMISSION_TITLES: ReadonlySet<string> = new Set([es, en].flatMap(({ destructive, remote, run, edit, tool, plan }) => [destructive, remote, run, edit, tool, plan]));

/** Con qué clave llega el modo a la línea de estado de Pi y a `nein tui`. */
export const MODE_STATUS = "nein-permissions";

/** El modo a la vista, con la gramática de los títulos de n_ein. */
export const modeLabel = (mode: Mode, words: Words): string => `// ${words.modes[mode].name.toUpperCase()}`;

/** Cómo se pinta un modo: `works` avanza solo en lo que cubre, `waits` se detiene y `open` lo permite todo. */
export type ModeTone = "works" | "waits" | "open";
export const modeTone = (mode: Mode): ModeTone => (mode === "bypass" ? "open" : mode === "manual" || mode === "plan" ? "waits" : "works");

/** El tono de un modo del que solo llega su texto, en cualquiera de los dos idiomas. */
export function labelTone(label: string): ModeTone {
  const mode = (Object.keys(es.modes) as Mode[]).find((one) => [es, en].some((words) => modeLabel(one, words) === label));
  return mode ? modeTone(mode) : "works";
}
