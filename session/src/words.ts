// =============================================================================
// [UI] PALABRAS DE LA SESIÓN
// Español e inglés según lang.json, como el revisor. Las fases del turno van en
// inglés en los dos idiomas: son el modo de actividad, el mismo de Pi y Claude.
// =============================================================================
import { stepText } from "../../pi-package/extensions/ask-core.ts";

/** Abrevia una cuenta de tokens con una cifra decimal mientras ayuda: 850, 1.2k, 12k, 1.3M. */
export function shortCount(count: number): string {
  if (count < 1_000) return String(count);
  if (count < 9_950) return `${(count / 1_000).toFixed(1)}k`;
  if (count < 999_500) return `${(count / 1_000).toFixed(0)}k`;
  return `${(count / 1e6).toFixed(1)}M`;
}

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

export type Row = readonly [string, string];
export type HelpGroup = { title: string; rows: Row[] };

const spanish = {
  session: "sesión",
  invite: "cuéntame qué necesitas",
  modeKey: "(mayús+tab)", keysIdle: "enter envía", keysQuit: "ctrl+c salir", keysWorking: "esc interrumpe", keysGone: "cualquier tecla sale",
  // Las fases del turno van en inglés en los dos idiomas, como en Pi y en Claude: son el modo de actividad.
  thinking: "thinking", writing: "writing", stopping: "interrumpiendo",
  closing: "cerrando la sesión…",
  interrupted: "interrumpido",
  stops: "esc interrumpe",
  rejected: (reason: string) => "Pi no aceptó el encargo: " + reason,
  gone: "Pi se cerró",
  decision: "DECISIÓN", no: "no", yes: "sí",
  dontRun: "no ejecutar", dontRunNote: "ein busca otra forma", run: "ejecutar", runNote: "solo esta vez",
  keysChoose: "j/k mover · enter elegir · esc cancelar", keysGuard: "↑↓ mover · enter elegir · esc rechazar", keysConfirm: "↑↓ mover · enter elegir · esc cancelar",
  noMatches: "sin coincidencias",
  foldQuestion: "tab plegar", unfoldQuestion: "tab abrir",
  keysAnswer: "enter responde · esc cancelar",
  keysEditor: "ctrl+s guarda · enter salto de línea · esc cancelar",
  expired: "sin respuesta a tiempo",
  position: (index: number, total: number) => `${index} de ${total}`,
  step: stepText,
  keysFocus: "j/k mueve · y copia · c código · tab vuelve · enter despliega · ← pliega", tabHint: "tab bloques",
  keysQueue: "enter encola", keysSlash: "↑↓ elegir · tab completa · enter ejecuta · esc cierra",
  keysFile: "↑↓ elegir · tab o enter completa · esc cierra",
  redirect: "escribe para redirigir a ein · enter lo encola", queued: "en cola",
  cmdNew: "nuevo", cmdNewNote: "empieza una conversación nueva",
  cmdCompact: "compactar", cmdCompactNote: "resume la conversación para liberar contexto",
  cmdQuit: "salir", cmdQuitNote: "cierra la sesión",
  newRefused: "una extensión impidió empezar una sesión nueva", busyFirst: "ein está trabajando: interrumpe antes con esc",
  railJob: "ENCARGO", railChanges: "CAMBIOS", railSession: "SESIÓN",
  railModel: "modelo", railBranch: "rama", railContext: "contexto",
  railNoJob: "sin documento de trabajo", railAsked: "sin documento: es lo último que pediste",
  railFinished: "✓ terminado", railTally: (done: number, total: number) => `${done} de ${total}`, railNoChanges: "sin cambios",
  others: (n: number) => `… ${n} más`,
  tasksKey: "alt+t", foldTasks: "alt+t pliega", noTasks: "sin tareas que desplegar",
  tasksNeedRail: (columns: number) => `las tareas se ven en el carril, desde ${columns} columnas`,
  railAbove: (n: number) => `↑ ${n} más`,
  railBelow: (n: number) => `↓ ${n} más`,
  changesTitle: "cambios", keysChanges: "j/k fichero · ↑↓ línea · enter abre en $EDITOR · c comenta la línea · esc conversación",
  changesHint: "la conversación sigue debajo · esc vuelve a ella",
  loose: (n: number) => `${n} sin guardar`, steps: (n: number) => plural(n, "paso", "pasos"),
  scopeBranch: "rama", landed: (main: string) => `ya en ${main}`, unsavedYet: "sin guardar todavía",
  aside: (tests: number, docs: number) => `+ ${[tests > 0 && `${tests} de pruebas`, docs > 0 && `${docs} de documentación`].filter(Boolean).join(" · ")}`,
  ago: (ms: number) => { const m = Math.floor(ms / 60_000); return m < 1 ? "ahora" : `hace ${m < 60 ? `${m} min` : m < 1_440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1_440)} d`}`; },
  moreSteps: (n: number) => plural(n, "paso más", "pasos más"), stepsKey: "alt+c", foldSteps: "alt+c pliega", noSteps: "no hay pasos que abrir",
  stepsNeedRail: (columns: number) => `los pasos se ven en el carril, desde ${columns} columnas`,
  cmdModel: "modelos", cmdModelNote: "modelos de la sesión y de cada clase", current: "actual",
  modelsTitle: "modelos", modelsHeading: "MODELOS", pickHeading: "MODELO",
  colUse: "uso", colModel: "modelo", colEffort: "esfuerzo", colOrigin: "origen",
  originNow: "ahora", originPackage: "paquete", originSaved: "ajuste", originClaude: "claude",
  claudeModel: "el de Claude Code", effortDefault: "por defecto", effortShort: "defecto",
  claudeDefault: "esfuerzo por defecto", packageValue: "valor del paquete",
  keysModels: "↑↓ mover · enter modelo · e esfuerzo · r restablece · s guarda · esc cierra",
  keysPick: "↑↓ mover · enter elige · esc vuelve", filterHint: "escribe para filtrar",
  unsaved: "cambios sin guardar · s guarda · esc otra vez los descarta", sessionShort: "cambia al guardar, solo aquí",
  modelRows: {
    sesion: "sesión", "principal": "principal", "mecanico": "mecánico", "ordinario": "ordinario",
    "riesgo": "riesgo", "abierto": "abierto", claude: "claude",
  },
  modelHints: {
    sesion: "el modelo de esta conversación · cambia al guardar y no se guarda para otras",
    "principal": "el modelo con el que se abre una sesión · vale al abrir la siguiente",
    "mecanico": "documentación, textos y estilos, sin lógica · vale desde el próximo encargo",
    "ordinario": "comportamiento acotado, el encargo normal · vale desde el próximo encargo",
    "riesgo": "datos, permisos, contratos y despliegue · vale desde el próximo encargo",
    "abierto": "diseño y decisiones sin cerrar · vale desde el próximo encargo",
    claude: "solo esfuerzo: el modelo es el de Claude Code · vale al abrir Claude",
  },
  modelWhen: {"principal": "al abrir la próxima sesión", "clase": "desde el próximo encargo", claude: "al abrir Claude"},
  pickFor: (use: string) => "para " + use,
  customModel: (id: string) => "usar " + id + " tal cual",
  modelsBroken: (reason: string) => "los ajustes guardados no se pueden editar aquí: " + reason,
  modelSaved: (use: string, value: string, when: string) => use + ": " + value + " · " + when,
  profileLabel: "perfil", profilePackage: "paquete", profileLoose: "sin nombre", profileNameHint: "nombre del perfil",
  keysProfile: "p cambia · g guarda como", keysProfileNamed: "p cambia · g guarda como · n renombra · x borra",
  keysProfileName: "enter guarda · esc vuelve",
  profileBadName: "nombre no válido: letras, cifras, espacios y _.-, hasta 24; «paquete» está reservado",
  profileSaved: (name: string) => "perfil: " + name + " · clases desde el próximo encargo, principal al abrir la próxima sesión",
  profileTaken: (name: string) => "ya hay un perfil «" + name + "»",
  answering: (model: string, level: string, kind: string) => {
    let text = "ahora responde " + model;
    if (level !== "") {
      text += " · " + level;
    }
    if (kind !== "") {
      text += " (" + kind + ")";
    }
    return text;
  },
  modelSet: (model: string, level: string) => {
    if (level === "") {
      return "modelo: " + model;
    }
    return "modelo: " + model + " · " + level;
  },
  logIn: "sin credenciales: inicia sesión con nein-setup o desde la TUI de Pi",
  claudeLogIn: (command: string) => `inicia sesión en el Claude de n_ein: abre ${command} en otra terminal, escribe /login y reenvía aquí tu mensaje`,
  keysReopen: "r reabre la sesión · otra tecla sale",
  tooSmall: "terminal demasiado pequeña",
  retrying: "reintentando", compacting: "compactando el contexto", recovering: "recuperando la sesión",
  retry: (attempt: number, limit: number, wait: string, reason: string) => `reintento ${attempt} de ${limit} en ${wait}: ${reason}`,
  exhausted: (reason: string) => "reintentos agotados: " + reason,
  compactFailed: (reason: string) => "no se pudo compactar: " + reason,
  compacted: (before: string, after: string) => "contexto compactado: " + before + " → " + after + " tokens",
  compactAborted: "compactación cancelada",
  more: (n: number) => "… " + plural(n, "línea más", "líneas más"),
  below: (n: number) => `↓ ${n}`,
  above: "↑ rueda o re pág", aboveKeys: "↑ re pág", thinkingHidden: "razonamiento oculto · ctrl+t lo muestra",
  symbols: (n: number) => plural(n, "símbolo", "símbolos"),
  files: (n: number) => plural(n, "archivo", "archivos"),
  answers: (n: number) => plural(n, "respuesta", "respuestas"),
  loaded: "cargada", truncated: "recortado", noIndex: "índice no disponible",
  nextRequest: "desde la próxima petición", riskNext: "riesgo desde la próxima petición",
  manualKept: "modelo manual: se mantiene", noChange: "sin cambio",
  noAnswer: "sin respuesta", handoffWhen: "al terminar esta respuesta", notReady: "no preparado",
  verbs: {
    "read": "lee", "bash": "ejecuta", "edit": "edita", "write": "escribe", "grep": "busca",
    "find": "localiza", "ls": "lista", "codegraph_explore": "explora",
    "nein_set_task": "encargo", "nein_escalate": "escala", "nein_ask": "pregunta", "nein_plan": "plan", "nein_handoff": "relevo",
    "nein_job": "proceso", "nein_work": "trabajo",
  },
  lines: (n: number) => plural(n, "línea", "líneas"),
  results: (n: number) => plural(n, "resultado", "resultados"),
  noOutput: "sin salida", noResults: "sin resultados", failed: "falló", done: "hecho",
  edited: "editado", notRun: "no ejecutado",
  exitCode: (code: string) => "salió con código " + code,
  seconds: (total: number) => {
    if (total < 60) {
      return `${total} s`;
    }
    return `${Math.floor(total / 60)} min ${total % 60} s`;
  },
  tools: (n: number) => plural(n, "herramienta", "herramientas"),
  nothingToCopy: "nada que copiar", noCode: "sin código que copiar",
  copied: (lines: number) => "copiado · " + plural(lines, "línea", "líneas"),
  copiedTo: (path: string, lines: number) => "copiado en " + path + " · " + plural(lines, "línea", "líneas"),
  draftKept: "borrador guardado · ctrl+p lo recupera", leaveAgain: "ctrl+c otra vez para salir",
  helpTitle: "teclas", helpHeading: "TECLAS", helpKey: "? ayuda", keysHelp: "↑↓ desplaza · esc cierra",
  helpHint: "alt+k abre la lista de acciones, que se filtra escribiendo",
  help: [
    { title: "entrada", rows: [
      ["enter", "envía; con ein trabajando, encola"],
      ["alt+enter · shift+enter · ctrl+j", "salto de línea"],
      ["ctrl+p · ctrl+n", "lo ya enviado"],
      ["↑ ↓", "mueven el cursor; en el borde, la conversación"],
      ["/ · @", "comandos, skills y plantillas · un fichero del proyecto"],
      ["esc", "interrumpe el turno"],
    ] },
    { title: "conversación", rows: [
      ["rueda · mayús+↑ ↓", "desplaza tres líneas"],
      ["arrastrar con el ratón", "copia lo elegido al soltar"],
      ["re pág · av pág · inicio · fin", "media pantalla, principio y final"],
      ["ctrl+↑ · ctrl+↓", "encargo anterior y siguiente"],
      ["ctrl+f", "busca en la conversación"],
      ["ctrl+t · ctrl+o", "oculta el razonamiento · despliega la salida de las herramientas"],
    ] },
    { title: "bloques", rows: [
      ["tab", "lleva el foco a los bloques, a los cambios y de vuelta"],
      ["j k · [ ]", "bloque siguiente y anterior · encargo anterior y siguiente"],
      ["y · c", "copia el bloque · solo su código"],
      ["enter · ←", "despliega un recibo o abre una racha · la pliega"],
    ] },
    { title: "sesión", rows: [
      ["alt+k", "lista de acciones"],
      ["ctrl+b", "oculta o muestra el carril"],
      ["mayús+tab · alt+p", "siguiente modo de permisos · elegirlo en una lista"],
      ["alt+t · clic en ellas", "despliega o pliega las tareas del carril"],
      ["alt+c · clic en CAMBIOS", "abre o pliega los pasos; un clic en uno, solo ese"],
      ["/modelos · /movimiento", "modelos · cuánto se mueve la interfaz"],
      ["/nuevo · /compactar · /sesiones", "otra conversación · libera contexto · otra sesión guardada"],
      ["ctrl+c dos veces · /salir", "sale"],
    ] },
  ] satisfies HelpGroup[],
  paletteTitle: "acciones", paletteHeading: "ACCIONES",
  paletteKeys: [
    ["alt+p", "elegir el modo de permisos"],
    ["ctrl+b", "ocultar o mostrar el carril"], ["ctrl+t", "ocultar o mostrar el razonamiento"],
    ["ctrl+o", "desplegar o plegar la salida de las herramientas"],
    ["alt+t", "desplegar o plegar las tareas del carril"], ["alt+c", "abrir o plegar los pasos de CAMBIOS"], ["?", "todas las teclas"],
  ] satisfies Row[],
  cmdSessions: "sesiones", cmdSessionsNote: "otra sesión guardada de este proyecto",
  sessionsTitle: "sesiones", sessionsHeading: "SESIONES", sessionOpen: "abierta",
  noSessions: "sin sesiones guardadas de este proyecto", switchRefused: "una extensión impidió cambiar de sesión",
  searchHint: "buscar en la conversación", keysSearch: "enter anterior · ↑↓ recorre · esc cierra",
  alertDone: "ein ha terminado",
  alertAsks: (title: string) => "ein pregunta · " + title,
  demoNotified: "n_ein · demo terminada",
  demoProbe: (copied: string) => {
    return "sonda de la terminal: he enviado «" + copied + "» al portapapeles (OSC 52) y una notificación (OSC 9).\n" +
      "pega en otra ventana: si sale ese texto, copiar funcionará aquí; si viste el aviso, también las notificaciones."
  },
  tokens: (count: number) => shortCount(count).replace(".", ","),
  cmdMotion: "movimiento", cmdMotionNote: "completo, calmado o apagado",
  motionUnknown: "niveles: completo, calmado o apagado",
  motionSet: (level: string) => "movimiento " + level,
  motionLevels: {full: "completo", calm: "calmado", off: "apagado"},
  welcome: [
    ["/", "comandos, skills y plantillas"], ["@", "un fichero del proyecto"],
    ["ctrl+t", "ver u ocultar el razonamiento"], ["ctrl+o", "desplegar la salida de las herramientas"],
  ] satisfies Row[],
};

export type Words = Omit<typeof spanish, Table | "help" | "welcome" | "paletteKeys"> & Record<Table, Record<string, string>> & {
  help: HelpGroup[];
  welcome: Row[];
  paletteKeys: Row[];
};
// Tablas que se consultan con una clave que llega de fuera: puede no estar.
type Table = "verbs" | "modelRows" | "modelHints" | "modelWhen" | "motionLevels";

const english: Words = {
  session: "session",
  invite: "tell me what you need",
  modeKey: "(shift+tab)", keysIdle: "enter sends", keysQuit: "ctrl+c quit", keysWorking: "esc interrupts", keysGone: "any key quits",
  thinking: "thinking", writing: "writing", stopping: "interrupting",
  closing: "closing the session…",
  interrupted: "interrupted",
  stops: "esc interrupts",
  rejected: (reason: string) => "Pi did not accept the request: " + reason,
  gone: "Pi exited",
  decision: "DECISION", no: "no", yes: "yes",
  dontRun: "do not run", dontRunNote: "ein finds another way", run: "run", runNote: "just this once",
  keysChoose: "j/k move · enter choose · esc cancel", keysGuard: "↑↓ move · enter choose · esc decline", keysConfirm: "↑↓ move · enter choose · esc cancel",
  noMatches: "no matches",
  foldQuestion: "tab fold", unfoldQuestion: "tab open",
  keysAnswer: "enter answers · esc cancel",
  keysEditor: "ctrl+s saves · enter new line · esc cancel",
  expired: "no answer in time",
  position: (index: number, total: number) => `${index} of ${total}`,
  step: (number, total) => (total === 1 ? "only one" : `${number} of ${total} · ${number === total ? "last" : `${total - number} left`}`),
  keysFocus: "j/k move · y copies · c code · tab back · enter unfolds · ← folds", tabHint: "tab blocks",
  keysQueue: "enter queues", keysSlash: "↑↓ choose · tab completes · enter runs · esc closes",
  keysFile: "↑↓ choose · tab or enter completes · esc closes",
  redirect: "type to redirect ein · enter queues it", queued: "queued",
  cmdNew: "new", cmdNewNote: "starts a new conversation",
  cmdCompact: "compact", cmdCompactNote: "summarises the conversation to free context",
  cmdQuit: "quit", cmdQuitNote: "closes the session",
  newRefused: "an extension refused to start a new session", busyFirst: "ein is working: interrupt first with esc",
  railJob: "JOB", railChanges: "CHANGES", railSession: "SESSION",
  railModel: "model", railBranch: "branch", railContext: "context",
  railNoJob: "no work document", railAsked: "no document: your latest request",
  railFinished: "✓ finished", railTally: (done: number, total: number) => `${done} of ${total}`, railNoChanges: "no changes",
  others: (n: number) => `… ${n} more`,
  tasksKey: "alt+t", foldTasks: "alt+t folds", noTasks: "no tasks to unfold",
  tasksNeedRail: (columns: number) => `tasks show in the rail, from ${columns} columns`,
  railAbove: (n: number) => `↑ ${n} more`,
  railBelow: (n: number) => `↓ ${n} more`,
  changesTitle: "changes", keysChanges: "j/k file · ↑↓ line · enter opens $EDITOR · c comments the line · esc conversation",
  changesHint: "the conversation continues below · esc returns to it",
  loose: (n: number) => `${n} unsaved`, steps: (n: number) => plural(n, "step", "steps"),
  scopeBranch: "branch", landed: (main: string) => `already in ${main}`, unsavedYet: "not committed yet",
  aside: (tests: number, docs: number) => `+ ${[tests > 0 && `${tests} for tests`, docs > 0 && `${docs} for docs`].filter(Boolean).join(" · ")}`,
  ago: (ms: number) => { const m = Math.floor(ms / 60_000); return m < 1 ? "now" : `${m < 60 ? `${m} min` : m < 1_440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1_440)} d`} ago`; },
  moreSteps: (n: number) => plural(n, "more step", "more steps"), stepsKey: "alt+c", foldSteps: "alt+c folds", noSteps: "no steps to open",
  stepsNeedRail: (columns: number) => `steps show in the rail, from ${columns} columns`,
  cmdModel: "models", cmdModelNote: "models for this session and each job class", current: "current",
  modelsTitle: "models", modelsHeading: "MODELS", pickHeading: "MODEL",
  colUse: "use", colModel: "model", colEffort: "effort", colOrigin: "source",
  originNow: "now", originPackage: "package", originSaved: "setting", originClaude: "claude",
  claudeModel: "Claude Code's own", effortDefault: "default", effortShort: "default",
  claudeDefault: "default effort", packageValue: "package value",
  keysModels: "↑↓ move · enter model · e effort · r reset · s save · esc close",
  keysPick: "↑↓ move · enter choose · esc back", filterHint: "type to filter",
  unsaved: "unsaved changes · s saves · esc again discards them", sessionShort: "changes on save, here only",
  modelRows: {
    sesion: "session", "principal": "main", "mecanico": "mechanical", "ordinario": "ordinary",
    "riesgo": "risk", "abierto": "open", claude: "claude",
  },
  modelHints: {
    sesion: "the model for this conversation · changes on save, not kept for others",
    "principal": "the model a session opens with · applies when the next one opens",
    "mecanico": "docs, copy and styles, no logic · applies from the next job",
    "ordinario": "bounded behaviour, the normal job · applies from the next job",
    "riesgo": "data, permissions, contracts and deployment · applies from the next job",
    "abierto": "design and open decisions · applies from the next job",
    claude: "effort only: the model is Claude Code's own · applies when Claude opens",
  },
  modelWhen: {"principal": "when the next session opens", "clase": "from the next job", claude: "when Claude opens"},
  pickFor: (use: string) => "for " + use,
  customModel: (id: string) => "use " + id + " as typed",
  modelsBroken: (reason: string) => "the saved settings cannot be edited here: " + reason,
  modelSaved: (use: string, value: string, when: string) => use + ": " + value + " · " + when,
  profileLabel: "profile", profilePackage: "package", profileLoose: "unnamed", profileNameHint: "profile name",
  keysProfile: "p switch · g save as", keysProfileNamed: "p switch · g save as · n rename · x delete",
  keysProfileName: "enter saves · esc back",
  profileBadName: "invalid name: letters, digits, spaces and _.-, up to 24; “paquete” is reserved",
  profileSaved: (name: string) => "profile: " + name + " · classes from the next job, main when the next session opens",
  profileTaken: (name: string) => "there is already a profile “" + name + "”",
  answering: (model: string, level: string, kind: string) => {
    let text = "now answering: " + model;
    if (level !== "") {
      text += " · " + level;
    }
    if (kind !== "") {
      text += " (" + kind + ")";
    }
    return text;
  },
  modelSet: (model: string, level: string) => {
    if (level === "") {
      return "model: " + model;
    }
    return "model: " + model + " · " + level;
  },
  logIn: "no credentials: log in with nein-setup or from Pi's own TUI",
  claudeLogIn: (command: string) => `log in to n_ein's Claude: open ${command} in another terminal, type /login and resend your message here`,
  keysReopen: "r reopens the session · any other key quits",
  tooSmall: "terminal too small",
  retrying: "retrying", compacting: "compacting the context", recovering: "recovering the session",
  retry: (attempt: number, limit: number, wait: string, reason: string) => `retry ${attempt} of ${limit} in ${wait}: ${reason}`,
  exhausted: (reason: string) => "retries exhausted: " + reason,
  compactFailed: (reason: string) => "could not compact: " + reason,
  compacted: (before: string, after: string) => "context compacted: " + before + " → " + after + " tokens",
  compactAborted: "compaction cancelled",
  more: (n: number) => "… " + plural(n, "more line", "more lines"),
  below: (n: number) => `↓ ${n}`,
  above: "↑ wheel or pgup", aboveKeys: "↑ pgup", thinkingHidden: "thinking hidden · ctrl+t shows it",
  symbols: (n: number) => plural(n, "symbol", "symbols"),
  files: (n: number) => plural(n, "file", "files"),
  answers: (n: number) => plural(n, "answer", "answers"),
  loaded: "loaded", truncated: "truncated", noIndex: "index unavailable",
  nextRequest: "from the next request", riskNext: "risk from the next request",
  manualKept: "manual model: kept", noChange: "no change",
  noAnswer: "no answer", handoffWhen: "when this reply ends", notReady: "not prepared",
  verbs: {
    "read": "reads", "bash": "runs", "edit": "edits", "write": "writes", "grep": "searches",
    "find": "finds", "ls": "lists", "codegraph_explore": "explores",
    "nein_set_task": "task", "nein_escalate": "escalates", "nein_ask": "asks", "nein_plan": "plan", "nein_handoff": "handoff",
    "nein_job": "job", "nein_work": "work",
  },
  lines: (n: number) => plural(n, "line", "lines"),
  results: (n: number) => plural(n, "result", "results"),
  noOutput: "no output", noResults: "no results", failed: "failed", done: "done",
  edited: "edited", notRun: "not run",
  exitCode: (code: string) => "exited with code " + code,
  seconds: (total: number) => {
    if (total < 60) {
      return `${total} s`;
    }
    return `${Math.floor(total / 60)} min ${total % 60} s`;
  },
  tools: (n: number) => plural(n, "tool", "tools"),
  nothingToCopy: "nothing to copy", noCode: "no code to copy",
  copied: (lines: number) => "copied · " + plural(lines, "line", "lines"),
  copiedTo: (path: string, lines: number) => "copied to " + path + " · " + plural(lines, "line", "lines"),
  draftKept: "draft kept · ctrl+p brings it back", leaveAgain: "ctrl+c again to quit",
  helpTitle: "keys", helpHeading: "KEYS", helpKey: "? help", keysHelp: "↑↓ scroll · esc close",
  helpHint: "alt+k opens the list of actions, filtered as you type",
  help: [
    { title: "input", rows: [
      ["enter", "sends; queues while ein works"],
      ["alt+enter · shift+enter · ctrl+j", "new line"],
      ["ctrl+p · ctrl+n", "what you already sent"],
      ["↑ ↓", "move the cursor; at the edge, the conversation"],
      ["/ · @", "commands, skills and templates · a file of the project"],
      ["esc", "interrupts the turn"],
    ] },
    { title: "conversation", rows: [
      ["wheel · shift+↑ ↓", "scrolls three lines"],
      ["drag with the mouse", "copies the selection on release"],
      ["pgup · pgdn · home · end", "half a screen, start and end"],
      ["ctrl+↑ · ctrl+↓", "previous and next request"],
      ["ctrl+f", "searches the conversation"],
      ["ctrl+t · ctrl+o", "hides the thinking · unfolds the output of the tools"],
    ] },
    { title: "blocks", rows: [
      ["tab", "moves the focus to the blocks, the changes and back"],
      ["j k · [ ]", "next and previous block · previous and next request"],
      ["y · c", "copies the block · only its code"],
      ["enter · ←", "unfolds a receipt or opens a run · folds it"],
    ] },
    { title: "session", rows: [
      ["alt+k", "list of actions"],
      ["ctrl+b", "hides or shows the rail"],
      ["shift+tab · alt+p", "next permission mode · choose it from a list"],
      ["alt+t · click on them", "unfolds or folds the tasks in the rail"],
      ["alt+c · click on CHANGES", "unfolds or folds the steps; a click on one, only it"],
      ["/models · /motion", "models · how much the interface moves"],
      ["/new · /compact · /sessions", "another conversation · frees context · another saved session"],
      ["ctrl+c twice · /quit", "quits"],
    ] },
  ],
  paletteTitle: "actions", paletteHeading: "ACTIONS",
  paletteKeys: [
    ["alt+p", "choose the permission mode"],
    ["ctrl+b", "hide or show the rail"], ["ctrl+t", "hide or show the thinking"],
    ["ctrl+o", "unfold or fold the output of the tools"],
    ["alt+t", "unfold or fold the tasks in the rail"], ["alt+c", "unfold or fold the steps in CHANGES"], ["?", "every key"],
  ],
  cmdSessions: "sessions", cmdSessionsNote: "another saved session of this project",
  sessionsTitle: "sessions", sessionsHeading: "SESSIONS", sessionOpen: "open",
  noSessions: "no saved sessions for this project", switchRefused: "an extension refused to switch sessions",
  searchHint: "search the conversation", keysSearch: "enter older · ↑↓ move · esc close",
  alertDone: "ein is done",
  alertAsks: (title: string) => "ein asks · " + title,
  demoNotified: "n_ein · demo finished",
  demoProbe: (copied: string) => {
    return "terminal probe: I sent \"" + copied + "\" to the clipboard (OSC 52) and a notification (OSC 9).\n" +
      "paste in another window: if that text comes out, copying will work here; if you saw the notice, so will notifications."
  },
  tokens: (count: number) => shortCount(count),
  cmdMotion: "motion", cmdMotionNote: "full, calm or off",
  motionUnknown: "levels: full, calm or off",
  motionSet: (level: string) => "motion " + level,
  motionLevels: {full: "full", calm: "calm", off: "off"},
  welcome: [
    ["/", "commands, skills and templates"], ["@", "a file of the project"],
    ["ctrl+t", "show or hide the thinking"], ["ctrl+o", "unfold the output of the tools"],
  ],
};

export function wordsFor(lang: string): Words {
  return lang === "en" ? english : spanish;
}
