// =============================================================================
// [UI] PALABRAS DE LA SESIÓN
// Español e inglés según lang.json, como en la interfaz en Go. Las fases del
// turno (thinking, testing…) van en inglés en los dos: son el modo de actividad.
// =============================================================================
export type Words = {
  keysIdle: string;
  interrupts: string;
  interrupting: string;
  interrupted: string;
  dontRun: string;
  accept: string;
  quitAgain: string;
  queued: (count: number) => string;
  unknownCommand: (name: string) => string;
  busy: string;
  compacting: string;
  compacted: string;
  notCompacted: (reason: string) => string;
  retrying: (attempt: number, max: number) => string;
  exhausted: (reason: string) => string;
  failed: (reason: string) => string;
  extensionFailed: (path: string, reason: string) => string;
};

export const WORDS: Record<"es" | "en", Words> = {
  es: {
    keysIdle: "enter envía · ctrl+o salida · ctrl+t razonamiento · ctrl+c dos veces, salir",
    interrupts: "esc interrumpe",
    interrupting: "interrumpiendo",
    interrupted: "interrumpido",
    dontRun: "No",
    accept: "Sí",
    quitAgain: "ctrl+c otra vez para salir",
    queued: (count) => `${count} en cola · esc los devuelve`,
    unknownCommand: (name) => `${name} no existe. Si es parte del encargo, escribe algo delante.`,
    busy: "Espera a que termine el turno, o interrúmpelo con esc.",
    compacting: "compactando",
    compacted: "Conversación compactada.",
    notCompacted: (reason) => `No se compactó: ${reason}`,
    retrying: (attempt, max) => `reintento ${attempt} de ${max}`,
    exhausted: (reason) => `Se agotaron los reintentos: ${reason}`,
    failed: (reason) => `Pi no aceptó el encargo: ${reason}`,
    extensionFailed: (path, reason) => `Falló la extensión ${path}: ${reason}`,
  },
  en: {
    keysIdle: "enter sends · ctrl+o output · ctrl+t thinking · ctrl+c twice, quit",
    interrupts: "esc interrupts",
    interrupting: "interrupting",
    interrupted: "interrupted",
    dontRun: "No",
    accept: "Yes",
    quitAgain: "ctrl+c again to quit",
    queued: (count) => `${count} queued · esc brings them back`,
    unknownCommand: (name) => `${name} does not exist. If it is part of the request, write something before it.`,
    busy: "Wait for the turn to finish, or interrupt it with esc.",
    compacting: "compacting",
    compacted: "Conversation compacted.",
    notCompacted: (reason) => `Not compacted: ${reason}`,
    retrying: (attempt, max) => `retry ${attempt} of ${max}`,
    exhausted: (reason) => `Retries exhausted: ${reason}`,
    failed: (reason) => `Pi did not accept the request: ${reason}`,
    extensionFailed: (path, reason) => `Extension ${path} failed: ${reason}`,
  },
};
