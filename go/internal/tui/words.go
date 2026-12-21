package tui

import (
	"fmt"
	"strings"
)

// =============================================================================
// [UI] PALABRAS DE LA SESIÓN
// Español e inglés según lang.json, como el revisor. Los verbos de los recibos
// son los de pi-package/extensions/receipts.ts.
// =============================================================================

type words struct {
	session                                                              string
	invite                                                               string
	keysIdle, keysWorking, keysGone, keysQuit                            string
	thinking, writing, stopping                                          string
	closing                                                              string
	interrupted                                                          string
	stops                                                                string
	rejected                                                             func(string) string
	gone                                                                 string
	decision, no, yes                                                    string
	dontRun, dontRunNote, run, runNote                                   string
	keysChoose, keysGuard, keysAnswer, keysConfirm, noMatches            string
	keysEditor, expired, foldQuestion, unfoldQuestion                    string
	position                                                             func(int, int) string
	keysFocus, tabHint                                                   string
	keysQueue, keysSlash, keysFile                                       string
	redirect, queued                                                     string
	cmdNew, cmdNewNote, cmdCompact, cmdCompactNote, cmdQuit, cmdQuitNote string
	newRefused, busyFirst                                                string
	railJob, railChanges, railSession                                    string
	railModel, railBranch, railContext                                   string
	railNoJob, railNoChanges                                             string
	others, railAbove, railBelow, tasksNeedRail                          func(int) string
	tasksKey, foldTasks, noTasks                                         string
	changesTitle, keysChanges, changesHint                               string
	changed                                                              func(int) string
	cmdModel, cmdModelNote, current                                      string
	modelsTitle, modelsHeading, pickHeading                              string
	colUse, colModel, colEffort, colOrigin                               string
	originNow, originPackage, originSaved, originClaude                  string
	claudeModel, effortDefault, effortShort                              string
	claudeDefault, packageValue                                          string
	keysModels, keysPick, filterHint, unsaved, sessionShort              string
	// modelRows y modelHints van por fila del panel; modelWhen, por cuándo vale lo guardado.
	modelRows, modelHints, modelWhen                             map[string]string
	pickFor, customModel, modelsBroken                           func(string) string
	modelSaved, answering                                        func(string, string, string) string
	modelSet                                                     func(string, string) string
	// Perfiles: juegos de modelos con nombre, en el título del panel.
	profileLabel, profilePackage, profileLoose, profileNameHint    string
	keysProfile, keysProfileNamed, keysProfileName, profileBadName string
	profileSaved, profileTaken                                     func(string) string
	logIn, keysReopen                                            string
	tooSmall                                                     string
	retrying, compacting                                         string
	retry                                                        func(int, int, string, string) string
	exhausted, compactFailed                                     func(string) string
	compacted                                                    func(string, string) string
	compactAborted                                               string
	more                                                         func(int) string
	below                                                        func(int) string
	above, aboveKeys, thinkingHidden                             string
	symbols, files, answers                                      func(int) string
	loaded, truncated, noIndex                                   string
	nextRequest, riskNext, manualKept, noChange                  string
	noAnswer, handoffWhen, notReady                              string
	verbs                                                        map[string]string
	lines, results                                               func(int) string
	noOutput, noResults, failed, done                            string
	edited, notRun                                               string
	exitCode                                                     func(string) string
	seconds, tools, tokens                                       func(int) string
	cmdMotion, cmdMotionNote, motionUnknown                      string
	motionSet                                                    func(string) string
	motionLevels                                                 map[Motion]string
	alertDone                                                    string
	searchHint, keysSearch                                       string
	cmdSessions, cmdSessionsNote, sessionsTitle, sessionsHeading string
	noSessions, sessionOpen, switchRefused                       string
	helpTitle, helpHeading, helpHint, helpKey, keysHelp          string
	help                                                         []helpGroup
	paletteTitle, paletteHeading                                 string
	paletteKeys                                                  [][2]string
	draftKept, leaveAgain                                        string
	nothingToCopy, noCode                                        string
	copied                                                       func(int) string
	copiedTo                                                     func(string, int) string
	alertAsks                                                    func(string) string
	demoNotified                                                 string
	demoProbe                                                    func(string) string
	// welcome son las teclas de la sesión vacía: cada una con lo que hace.
	welcome [][2]string
}

// shortCount abrevia una cuenta de tokens con una cifra decimal mientras ayuda: 850, 1.2k, 12k, 1.3M.
func shortCount(count int) string {
	switch {
	case count < 1000:
		return fmt.Sprint(count)
	case count < 9950:
		return fmt.Sprintf("%.1fk", float64(count)/1000)
	case count < 999500:
		return fmt.Sprintf("%.0fk", float64(count)/1000)
	}
	return fmt.Sprintf("%.1fM", float64(count)/1e6)
}

// helpGroup es un apartado de la ayuda: su título y sus teclas, cada una con lo que hace.
type helpGroup struct {
	title string
	rows  [][2]string
}

func plural(count int, one, many string) string {
	if count == 1 {
		return fmt.Sprintf("%d %s", count, one)
	}
	return fmt.Sprintf("%d %s", count, many)
}

var spanish = words{
	session:  "sesión",
	invite:   "cuéntame qué necesitas",
	keysIdle: "enter envía", keysQuit: "ctrl+c salir", keysWorking: "esc interrumpe", keysGone: "cualquier tecla sale",
	// Las fases del turno van en inglés en los dos idiomas, como en Pi y en Claude: son el modo de actividad.
	thinking: "thinking", writing: "writing", stopping: "interrumpiendo",
	closing:     "cerrando la sesión…",
	interrupted: "interrumpido",
	stops:       "esc interrumpe",
	rejected:    func(reason string) string { return "Pi no aceptó el encargo: " + reason },
	gone:        "Pi se cerró",
	decision:    "DECISIÓN", no: "no", yes: "sí",
	dontRun: "no ejecutar", dontRunNote: "ein busca otra forma", run: "ejecutar", runNote: "solo esta vez",
	keysChoose: "j/k mover · enter elegir · esc cancelar", keysGuard: "↑↓ mover · enter elegir · esc no ejecutar", keysConfirm: "↑↓ mover · enter elegir · esc cancelar",
	noMatches:    "sin coincidencias",
	foldQuestion: "tab plegar", unfoldQuestion: "tab abrir",
	keysAnswer: "enter responde · esc cancelar",
	keysEditor: "ctrl+s guarda · enter salto de línea · esc cancelar",
	expired:    "sin respuesta a tiempo",
	position:   func(index, total int) string { return fmt.Sprintf("%d de %d", index, total) },
	keysFocus:  "j/k mueve · y copia · c código · tab vuelve · enter despliega · ← pliega", tabHint: "tab bloques",
	keysQueue: "enter encola", keysSlash: "↑↓ elegir · tab completa · enter ejecuta · esc cierra",
	keysFile: "↑↓ elegir · tab o enter completa · esc cierra",
	redirect: "escribe para redirigir a ein · enter lo encola", queued: "en cola",
	cmdNew: "nuevo", cmdNewNote: "empieza una conversación nueva",
	cmdCompact: "compactar", cmdCompactNote: "resume la conversación para liberar contexto",
	cmdQuit: "salir", cmdQuitNote: "cierra la sesión",
	newRefused: "una extensión impidió empezar una sesión nueva", busyFirst: "ein está trabajando: interrumpe antes con esc",
	railJob: "ENCARGO", railChanges: "CAMBIOS", railSession: "SESIÓN",
	railModel: "modelo", railBranch: "rama", railContext: "contexto",
	railNoJob: "sin documento de trabajo", railNoChanges: "sin cambios",
	others:   func(n int) string { return fmt.Sprintf("… %d más", n) },
	tasksKey: "alt+t", foldTasks: "alt+t pliega", noTasks: "sin tareas que desplegar",
	tasksNeedRail: func(columns int) string {
		return fmt.Sprintf("las tareas se ven en el carril, desde %d columnas", columns)
	},
	railAbove:    func(n int) string { return fmt.Sprintf("↑ %d más", n) },
	railBelow:    func(n int) string { return fmt.Sprintf("↓ %d más", n) },
	changesTitle: "cambios", keysChanges: "j/k fichero · ↑↓ línea · enter abre en $EDITOR · c comenta la línea · esc conversación",
	changesHint: "la conversación sigue debajo · esc vuelve a ella",
	changed:     func(n int) string { return plural(n, "cambio", "cambios") },
	cmdModel:    "modelos", cmdModelNote: "modelos de la sesión y de cada clase", current: "actual",
	modelsTitle: "modelos", modelsHeading: "MODELOS", pickHeading: "MODELO",
	colUse: "uso", colModel: "modelo", colEffort: "esfuerzo", colOrigin: "origen",
	originNow: "ahora", originPackage: "paquete", originSaved: "ajuste", originClaude: "claude",
	claudeModel: "el de Claude Code", effortDefault: "por defecto", effortShort: "defecto",
	claudeDefault: "esfuerzo por defecto", packageValue: "valor del paquete",
	keysModels: "↑↓ mover · enter modelo · e esfuerzo · r restablece · s guarda · esc cierra",
	keysPick:   "↑↓ mover · enter elige · esc vuelve", filterHint: "escribe para filtrar",
	unsaved: "cambios sin guardar · s guarda · esc otra vez los descarta", sessionShort: "cambia al guardar, solo aquí",
	modelRows: map[string]string{
		rowSession: "sesión", "principal": "principal", "mecanico": "mecánico", "ordinario": "ordinario",
		"riesgo": "riesgo", "abierto": "abierto", rowClaude: "claude",
	},
	modelHints: map[string]string{
		rowSession:  "el modelo de esta conversación · cambia al guardar y no se guarda para otras",
		"principal": "el modelo con el que se abre una sesión · vale al abrir la siguiente",
		"mecanico":  "documentación, textos y estilos, sin lógica · vale desde el próximo encargo",
		"ordinario": "comportamiento acotado, el encargo normal · vale desde el próximo encargo",
		"riesgo":    "datos, permisos, contratos y despliegue · vale desde el próximo encargo",
		"abierto":   "diseño y decisiones sin cerrar · vale desde el próximo encargo",
		rowClaude:   "solo esfuerzo: el modelo es el de Claude Code · vale al abrir Claude",
	},
	modelWhen:    map[string]string{"principal": "al abrir la próxima sesión", "clase": "desde el próximo encargo", rowClaude: "al abrir Claude"},
	pickFor:      func(use string) string { return "para " + use },
	customModel:  func(id string) string { return "usar " + id + " tal cual" },
	modelsBroken: func(reason string) string { return "los ajustes guardados no se pueden editar aquí: " + reason },
	modelSaved:   func(use, value, when string) string { return use + ": " + value + " · " + when },
	profileLabel: "perfil", profilePackage: "paquete", profileLoose: "sin nombre", profileNameHint: "nombre del perfil",
	keysProfile: "p cambia · g guarda como", keysProfileNamed: "p cambia · g guarda como · n renombra · x borra",
	keysProfileName: "enter guarda · esc vuelve",
	profileBadName:  "nombre no válido: letras, cifras, espacios y _.-, hasta 24; «paquete» está reservado",
	profileSaved: func(name string) string {
		return "perfil: " + name + " · clases desde el próximo encargo, principal al abrir la próxima sesión"
	},
	profileTaken: func(name string) string { return "ya hay un perfil «" + name + "»" },
	answering: func(model, level, class string) string {
		text := "ahora responde " + model
		if level != "" {
			text += " · " + level
		}
		if class != "" {
			text += " (" + class + ")"
		}
		return text
	},
	modelSet: func(model, level string) string {
		if level == "" {
			return "modelo: " + model
		}
		return "modelo: " + model + " · " + level
	},
	logIn:      "sin credenciales: inicia sesión con nein-setup o desde la TUI de Pi",
	keysReopen: "r reabre la sesión · otra tecla sale",
	tooSmall:   "terminal demasiado pequeña",
	retrying:   "reintentando", compacting: "compactando el contexto",
	retry: func(attempt, limit int, wait, reason string) string {
		return fmt.Sprintf("reintento %d de %d en %s: %s", attempt, limit, wait, reason)
	},
	exhausted:     func(reason string) string { return "reintentos agotados: " + reason },
	compactFailed: func(reason string) string { return "no se pudo compactar: " + reason },
	compacted: func(before, after string) string {
		return "contexto compactado: " + before + " → " + after + " tokens"
	},
	compactAborted: "compactación cancelada",
	more:           func(n int) string { return "… " + plural(n, "línea más", "líneas más") },
	below:          func(n int) string { return fmt.Sprintf("↓ %d", n) },
	above:          "↑ rueda o re pág", aboveKeys: "↑ re pág", thinkingHidden: "razonamiento oculto · ctrl+t lo muestra",
	symbols: func(n int) string { return plural(n, "símbolo", "símbolos") },
	files:   func(n int) string { return plural(n, "archivo", "archivos") },
	answers: func(n int) string { return plural(n, "respuesta", "respuestas") },
	loaded:  "cargada", truncated: "recortado", noIndex: "índice no disponible",
	nextRequest: "desde la próxima petición", riskNext: "riesgo desde la próxima petición",
	manualKept: "modelo manual: se mantiene", noChange: "sin cambio",
	noAnswer: "sin respuesta", handoffWhen: "al terminar esta respuesta", notReady: "no preparado",
	verbs: map[string]string{
		"read": "lee", "bash": "ejecuta", "edit": "edita", "write": "escribe", "grep": "busca",
		"find": "localiza", "ls": "lista", "codegraph_explore": "explora",
		"nein_set_task": "encargo", "nein_escalate": "escala", "nein_ask": "pregunta", "nein_handoff": "relevo",
		"nein_job": "proceso", "nein_work": "trabajo", "nein_team": "equipo",
	},
	lines:    func(n int) string { return plural(n, "línea", "líneas") },
	results:  func(n int) string { return plural(n, "resultado", "resultados") },
	noOutput: "sin salida", noResults: "sin resultados", failed: "falló", done: "hecho",
	edited: "editado", notRun: "no ejecutado",
	exitCode: func(code string) string { return "salió con código " + code },
	seconds: func(total int) string {
		if total < 60 {
			return fmt.Sprintf("%d s", total)
		}
		return fmt.Sprintf("%d min %d s", total/60, total%60)
	},
	tools:         func(n int) string { return plural(n, "herramienta", "herramientas") },
	nothingToCopy: "nada que copiar", noCode: "sin código que copiar",
	copied: func(lines int) string { return "copiado · " + plural(lines, "línea", "líneas") },
	copiedTo: func(path string, lines int) string {
		return "copiado en " + path + " · " + plural(lines, "línea", "líneas")
	},
	draftKept: "borrador guardado · ctrl+p lo recupera", leaveAgain: "ctrl+c otra vez para salir",
	helpTitle: "teclas", helpHeading: "TECLAS", helpKey: "? ayuda", keysHelp: "↑↓ desplaza · esc cierra",
	helpHint: "alt+k abre la lista de acciones, que se filtra escribiendo",
	help: []helpGroup{
		{"entrada", [][2]string{
			{"enter", "envía; con ein trabajando, encola"},
			{"alt+enter · shift+enter · ctrl+j", "salto de línea"},
			{"ctrl+p · ctrl+n", "lo ya enviado"},
			{"↑ ↓", "mueven el cursor; en el borde, la conversación"},
			{"/ · @", "comandos, skills y plantillas · un fichero del proyecto"},
			{"esc", "interrumpe el turno"},
		}},
		{"conversación", [][2]string{
			{"rueda · mayús+↑ ↓", "desplaza tres líneas"},
			{"arrastrar con el ratón", "copia lo elegido al soltar"},
			{"re pág · av pág · inicio · fin", "media pantalla, principio y final"},
			{"ctrl+↑ · ctrl+↓", "encargo anterior y siguiente"},
			{"ctrl+f", "busca en la conversación"},
			{"ctrl+t · ctrl+o", "oculta el razonamiento · despliega la salida de las herramientas"},
		}},
		{"bloques", [][2]string{
			{"tab", "lleva el foco a los bloques, a los cambios y de vuelta"},
			{"j k · [ ]", "bloque siguiente y anterior · encargo anterior y siguiente"},
			{"y · c", "copia el bloque · solo su código"},
			{"enter · ←", "despliega un recibo o abre una racha · la pliega"},
		}},
		{"sesión", [][2]string{
			{"alt+k", "lista de acciones"},
			{"ctrl+b", "oculta o muestra el carril"},
			{"alt+p", "permisos de la sesión"},
			{"alt+t · clic en ellas", "despliega o pliega las tareas del carril"},
			{"/modelos · /movimiento", "modelos · cuánto se mueve la interfaz"},
			{"/nuevo · /compactar · /sesiones", "otra conversación · libera contexto · otra sesión guardada"},
			{"ctrl+c dos veces · /salir", "sale"},
		}},
	},
	paletteTitle: "acciones", paletteHeading: "ACCIONES",
	paletteKeys: [][2]string{
		{"alt+p", "permisos de la sesión"},
		{"ctrl+b", "ocultar o mostrar el carril"}, {"ctrl+t", "ocultar o mostrar el razonamiento"},
		{"ctrl+o", "desplegar o plegar la salida de las herramientas"},
		{"alt+t", "desplegar o plegar las tareas del carril"}, {"?", "todas las teclas"},
	},
	cmdSessions: "sesiones", cmdSessionsNote: "otra sesión guardada de este proyecto",
	sessionsTitle: "sesiones", sessionsHeading: "SESIONES", sessionOpen: "abierta",
	noSessions: "sin sesiones guardadas de este proyecto", switchRefused: "una extensión impidió cambiar de sesión",
	searchHint: "buscar en la conversación", keysSearch: "enter anterior · ↑↓ recorre · esc cierra",
	alertDone:    "ein ha terminado",
	alertAsks:    func(title string) string { return "ein pregunta · " + title },
	demoNotified: "n_ein · demo terminada",
	demoProbe: func(copied string) string {
		return "sonda de la terminal: he enviado «" + copied + "» al portapapeles (OSC 52) y una notificación (OSC 9).\n" +
			"pega en otra ventana: si sale ese texto, copiar funcionará aquí; si viste el aviso, también las notificaciones."
	},
	tokens:    func(count int) string { return strings.Replace(shortCount(count), ".", ",", 1) },
	cmdMotion: "movimiento", cmdMotionNote: "completo, calmado o apagado",
	motionUnknown: "niveles: completo, calmado o apagado",
	motionSet:     func(level string) string { return "movimiento " + level },
	motionLevels:  map[Motion]string{MotionFull: "completo", MotionCalm: "calmado", MotionOff: "apagado"},
	welcome: [][2]string{
		{"/", "comandos, skills y plantillas"}, {"@", "un fichero del proyecto"},
		{"ctrl+t", "ver u ocultar el razonamiento"}, {"ctrl+o", "desplegar la salida de las herramientas"},
	},
}

var english = words{
	session:  "session",
	invite:   "tell me what you need",
	keysIdle: "enter sends", keysQuit: "ctrl+c quit", keysWorking: "esc interrupts", keysGone: "any key quits",
	thinking: "thinking", writing: "writing", stopping: "interrupting",
	closing:     "closing the session…",
	interrupted: "interrupted",
	stops:       "esc interrupts",
	rejected:    func(reason string) string { return "Pi did not accept the request: " + reason },
	gone:        "Pi exited",
	decision:    "DECISION", no: "no", yes: "yes",
	dontRun: "do not run", dontRunNote: "ein finds another way", run: "run", runNote: "just this once",
	keysChoose: "j/k move · enter choose · esc cancel", keysGuard: "↑↓ move · enter choose · esc do not run", keysConfirm: "↑↓ move · enter choose · esc cancel",
	noMatches:    "no matches",
	foldQuestion: "tab fold", unfoldQuestion: "tab open",
	keysAnswer: "enter answers · esc cancel",
	keysEditor: "ctrl+s saves · enter new line · esc cancel",
	expired:    "no answer in time",
	position:   func(index, total int) string { return fmt.Sprintf("%d of %d", index, total) },
	keysFocus:  "j/k move · y copies · c code · tab back · enter unfolds · ← folds", tabHint: "tab blocks",
	keysQueue: "enter queues", keysSlash: "↑↓ choose · tab completes · enter runs · esc closes",
	keysFile: "↑↓ choose · tab or enter completes · esc closes",
	redirect: "type to redirect ein · enter queues it", queued: "queued",
	cmdNew: "new", cmdNewNote: "starts a new conversation",
	cmdCompact: "compact", cmdCompactNote: "summarises the conversation to free context",
	cmdQuit: "quit", cmdQuitNote: "closes the session",
	newRefused: "an extension refused to start a new session", busyFirst: "ein is working: interrupt first with esc",
	railJob: "JOB", railChanges: "CHANGES", railSession: "SESSION",
	railModel: "model", railBranch: "branch", railContext: "context",
	railNoJob: "no work document", railNoChanges: "no changes",
	others:   func(n int) string { return fmt.Sprintf("… %d more", n) },
	tasksKey: "alt+t", foldTasks: "alt+t folds", noTasks: "no tasks to unfold",
	tasksNeedRail: func(columns int) string {
		return fmt.Sprintf("tasks show in the rail, from %d columns", columns)
	},
	railAbove:    func(n int) string { return fmt.Sprintf("↑ %d more", n) },
	railBelow:    func(n int) string { return fmt.Sprintf("↓ %d more", n) },
	changesTitle: "changes", keysChanges: "j/k file · ↑↓ line · enter opens $EDITOR · c comments the line · esc conversation",
	changesHint: "the conversation continues below · esc returns to it",
	changed:     func(n int) string { return plural(n, "change", "changes") },
	cmdModel:    "models", cmdModelNote: "models for this session and each job class", current: "current",
	modelsTitle: "models", modelsHeading: "MODELS", pickHeading: "MODEL",
	colUse: "use", colModel: "model", colEffort: "effort", colOrigin: "source",
	originNow: "now", originPackage: "package", originSaved: "setting", originClaude: "claude",
	claudeModel: "Claude Code's own", effortDefault: "default", effortShort: "default",
	claudeDefault: "default effort", packageValue: "package value",
	keysModels: "↑↓ move · enter model · e effort · r reset · s save · esc close",
	keysPick:   "↑↓ move · enter choose · esc back", filterHint: "type to filter",
	unsaved: "unsaved changes · s saves · esc again discards them", sessionShort: "changes on save, here only",
	modelRows: map[string]string{
		rowSession: "session", "principal": "main", "mecanico": "mechanical", "ordinario": "ordinary",
		"riesgo": "risk", "abierto": "open", rowClaude: "claude",
	},
	modelHints: map[string]string{
		rowSession:  "the model for this conversation · changes on save, not kept for others",
		"principal": "the model a session opens with · applies when the next one opens",
		"mecanico":  "docs, copy and styles, no logic · applies from the next job",
		"ordinario": "bounded behaviour, the normal job · applies from the next job",
		"riesgo":    "data, permissions, contracts and deployment · applies from the next job",
		"abierto":   "design and open decisions · applies from the next job",
		rowClaude:   "effort only: the model is Claude Code's own · applies when Claude opens",
	},
	modelWhen:    map[string]string{"principal": "when the next session opens", "clase": "from the next job", rowClaude: "when Claude opens"},
	pickFor:      func(use string) string { return "for " + use },
	customModel:  func(id string) string { return "use " + id + " as typed" },
	modelsBroken: func(reason string) string { return "the saved settings cannot be edited here: " + reason },
	modelSaved:   func(use, value, when string) string { return use + ": " + value + " · " + when },
	profileLabel: "profile", profilePackage: "package", profileLoose: "unnamed", profileNameHint: "profile name",
	keysProfile: "p switch · g save as", keysProfileNamed: "p switch · g save as · n rename · x delete",
	keysProfileName: "enter saves · esc back",
	profileBadName:  "invalid name: letters, digits, spaces and _.-, up to 24; “paquete” is reserved",
	profileSaved: func(name string) string {
		return "profile: " + name + " · classes from the next job, main when the next session opens"
	},
	profileTaken: func(name string) string { return "there is already a profile “" + name + "”" },
	answering: func(model, level, class string) string {
		text := "now answering: " + model
		if level != "" {
			text += " · " + level
		}
		if class != "" {
			text += " (" + class + ")"
		}
		return text
	},
	modelSet: func(model, level string) string {
		if level == "" {
			return "model: " + model
		}
		return "model: " + model + " · " + level
	},
	logIn:      "no credentials: log in with nein-setup or from Pi's own TUI",
	keysReopen: "r reopens the session · any other key quits",
	tooSmall:   "terminal too small",
	retrying:   "retrying", compacting: "compacting the context",
	retry: func(attempt, limit int, wait, reason string) string {
		return fmt.Sprintf("retry %d of %d in %s: %s", attempt, limit, wait, reason)
	},
	exhausted:      func(reason string) string { return "retries exhausted: " + reason },
	compactFailed:  func(reason string) string { return "could not compact: " + reason },
	compacted:      func(before, after string) string { return "context compacted: " + before + " → " + after + " tokens" },
	compactAborted: "compaction cancelled",
	more:           func(n int) string { return "… " + plural(n, "more line", "more lines") },
	below:          func(n int) string { return fmt.Sprintf("↓ %d", n) },
	above:          "↑ wheel or pgup", aboveKeys: "↑ pgup", thinkingHidden: "thinking hidden · ctrl+t shows it",
	symbols: func(n int) string { return plural(n, "symbol", "symbols") },
	files:   func(n int) string { return plural(n, "file", "files") },
	answers: func(n int) string { return plural(n, "answer", "answers") },
	loaded:  "loaded", truncated: "truncated", noIndex: "index unavailable",
	nextRequest: "from the next request", riskNext: "risk from the next request",
	manualKept: "manual model: kept", noChange: "no change",
	noAnswer: "no answer", handoffWhen: "when this reply ends", notReady: "not prepared",
	verbs: map[string]string{
		"read": "reads", "bash": "runs", "edit": "edits", "write": "writes", "grep": "searches",
		"find": "finds", "ls": "lists", "codegraph_explore": "explores",
		"nein_set_task": "task", "nein_escalate": "escalates", "nein_ask": "asks", "nein_handoff": "handoff",
		"nein_job": "job", "nein_work": "work", "nein_team": "team",
	},
	lines:    func(n int) string { return plural(n, "line", "lines") },
	results:  func(n int) string { return plural(n, "result", "results") },
	noOutput: "no output", noResults: "no results", failed: "failed", done: "done",
	edited: "edited", notRun: "not run",
	exitCode: func(code string) string { return "exited with code " + code },
	seconds: func(total int) string {
		if total < 60 {
			return fmt.Sprintf("%d s", total)
		}
		return fmt.Sprintf("%d min %d s", total/60, total%60)
	},
	tools:         func(n int) string { return plural(n, "tool", "tools") },
	nothingToCopy: "nothing to copy", noCode: "no code to copy",
	copied: func(lines int) string { return "copied · " + plural(lines, "line", "lines") },
	copiedTo: func(path string, lines int) string {
		return "copied to " + path + " · " + plural(lines, "line", "lines")
	},
	draftKept: "draft kept · ctrl+p brings it back", leaveAgain: "ctrl+c again to quit",
	helpTitle: "keys", helpHeading: "KEYS", helpKey: "? help", keysHelp: "↑↓ scroll · esc close",
	helpHint: "alt+k opens the list of actions, filtered as you type",
	help: []helpGroup{
		{"input", [][2]string{
			{"enter", "sends; queues while ein works"},
			{"alt+enter · shift+enter · ctrl+j", "new line"},
			{"ctrl+p · ctrl+n", "what you already sent"},
			{"↑ ↓", "move the cursor; at the edge, the conversation"},
			{"/ · @", "commands, skills and templates · a file of the project"},
			{"esc", "interrupts the turn"},
		}},
		{"conversation", [][2]string{
			{"wheel · shift+↑ ↓", "scrolls three lines"},
			{"drag with the mouse", "copies the selection on release"},
			{"pgup · pgdn · home · end", "half a screen, start and end"},
			{"ctrl+↑ · ctrl+↓", "previous and next request"},
			{"ctrl+f", "searches the conversation"},
			{"ctrl+t · ctrl+o", "hides the thinking · unfolds the output of the tools"},
		}},
		{"blocks", [][2]string{
			{"tab", "moves the focus to the blocks, the changes and back"},
			{"j k · [ ]", "next and previous block · previous and next request"},
			{"y · c", "copies the block · only its code"},
			{"enter · ←", "unfolds a receipt or opens a run · folds it"},
		}},
		{"session", [][2]string{
			{"alt+k", "list of actions"},
			{"ctrl+b", "hides or shows the rail"},
			{"alt+p", "session permissions"},
			{"alt+t · click on them", "unfolds or folds the tasks in the rail"},
			{"/models · /motion", "models · how much the interface moves"},
			{"/new · /compact · /sessions", "another conversation · frees context · another saved session"},
			{"ctrl+c twice · /quit", "quits"},
		}},
	},
	paletteTitle: "actions", paletteHeading: "ACTIONS",
	paletteKeys: [][2]string{
		{"alt+p", "session permissions"},
		{"ctrl+b", "hide or show the rail"}, {"ctrl+t", "hide or show the thinking"},
		{"ctrl+o", "unfold or fold the output of the tools"},
		{"alt+t", "unfold or fold the tasks in the rail"}, {"?", "every key"},
	},
	cmdSessions: "sessions", cmdSessionsNote: "another saved session of this project",
	sessionsTitle: "sessions", sessionsHeading: "SESSIONS", sessionOpen: "open",
	noSessions: "no saved sessions for this project", switchRefused: "an extension refused to switch sessions",
	searchHint: "search the conversation", keysSearch: "enter older · ↑↓ move · esc close",
	alertDone:    "ein is done",
	alertAsks:    func(title string) string { return "ein asks · " + title },
	demoNotified: "n_ein · demo finished",
	demoProbe: func(copied string) string {
		return "terminal probe: I sent \"" + copied + "\" to the clipboard (OSC 52) and a notification (OSC 9).\n" +
			"paste in another window: if that text comes out, copying will work here; if you saw the notice, so will notifications."
	},
	tokens:    shortCount,
	cmdMotion: "motion", cmdMotionNote: "full, calm or off",
	motionUnknown: "levels: full, calm or off",
	motionSet:     func(level string) string { return "motion " + level },
	motionLevels:  map[Motion]string{MotionFull: "full", MotionCalm: "calm", MotionOff: "off"},
	welcome: [][2]string{
		{"/", "commands, skills and templates"}, {"@", "a file of the project"},
		{"ctrl+t", "show or hide the thinking"}, {"ctrl+o", "unfold the output of the tools"},
	},
}

func wordsFor(lang string) words {
	if lang == "en" {
		return english
	}
	return spanish
}
