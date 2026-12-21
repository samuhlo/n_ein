package reviewer

import (
	"fmt"
	"strings"
)

// =============================================================================
// [UI] PALABRAS DE LA TUI
// Las mismas que tenía la web, en español e inglés según lang.json. Las
// etiquetas de sonda y de consumo ya llegan traducidas desde TypeScript.
// =============================================================================

type words struct {
	lang                                                 string
	title, tour, findings, changes, chain                string
	tabs                                                 [4]string
	reviews                                              func(int) string
	running                                              string
	failed                                               func(string) string
	none, noSession                                      string
	current, unchecked, resolved, noFindings             string
	status, kind, severity, verdict, stageStatus, event  map[string]string
	security, preexisting                                string
	valid, reason, pick, noPick                          string
	detail, condition, consequence, cited, probe, output string
	check, unproven, seenAt, baseline                    string
	screenshots, shotMissing                             string
	gap, skipped                                         string
	rejected                                             func(int) string
	specHead, specNone                                   func(string) string
	specWorktree                                         func(string, string) string
	modelFallback                                        func(string, string, string) string
	noLines, truncated, folded                           string
	picked                                               func(int) string
	snapshot, integration, integrated, partial, drift    string
	history, detected, lastCheck                         string
	historical, readOnly                                 string
	keys                                                 [4]string
	keysInput, keysHelp                                  string
	help                                                 []string
	dismissedNoPick, resolvedNoPick, chooseVerdict       string
	reasonSaved, reasonDraft, noCitation, citationOut    string
	noMarks, stageNotDone, filter                        string
	noResults, loading, moreLines                        string
	phrase, nothingPicked, keysConfirm, cancelled        string
	noOrigin, noAgent, originDraft, originMoved          string
	phraseChain, copied, busy, elsewhere, gone           func(string) string
	confirm, sent                                        func(string, string) string
	reviewing                                            func(string, string) string
	confirmReview, reviewStarted, reviewDone, reviewBusy string
	chainReview, fileChanged, nothingToOpen              string
	reviewFailed, otherBranch, citedElsewhere            func(string) string
	editorFailed, copiedText, otherSession               func(string) string
}

var spanish = words{
	lang:  "es",
	title: "REVISIÓN", tour: "QUÉ CAMBIA", findings: "HALLAZGOS", changes: "CAMBIOS", chain: "CADENA",
	tabs:    [4]string{"qué cambia", "hallazgos", "cambios", "cadena"},
	reviews: func(n int) string { return plural(n, "revisión", "revisiones") },
	running: "hay una revisión en curso; la vista se actualiza sola al terminar",
	failed:  func(e string) string { return "la última revisión no terminó: " + e },
	none:    "esta rama todavía no tiene una revisión terminada", noSession: "no hay revisiones de %s: pide una con «review»",
	current: "vigentes", unchecked: "sin comprobar en la última revisión", resolved: "resueltos", noFindings: "esta revisión no encontró fallos.",
	status:   map[string]string{"new": "nuevo", "persists": "sigue", "resolved": "resuelto", "unchecked": "sin comprobar"},
	kind:     map[string]string{"bug": "fallo", "risk": "riesgo", "smell": "olor", "question": "pregunta"},
	severity: map[string]string{"high": "alto", "medium": "medio", "low": "bajo"},
	security: "seguridad", preexisting: "ya estaba antes de la rama",
	verdict:     map[string]string{"vale": "vale", "descartar": "descartar", "investigar": "investigar"},
	stageStatus: map[string]string{"pending": "pendiente", "running": "en curso", "done": "revisado", "failed": "falló", "cancelled": "cancelado"},
	event:       map[string]string{"detected": "detectado", "persists": "sigue", "resolved": "resuelto", "unchecked": "sin comprobar", "reopened": "reaparece"},
	valid:       "¿es válido?", reason: "motivo", pick: "enviar a n_ein", noPick: "no se envía",
	detail: "detalle técnico", condition: "condición", consequence: "consecuencia", cited: "citas", probe: "sonda", output: "salida",
	check: "última comprobación", unproven: "falta comprobar", seenAt: "visto en", baseline: "comprobación en la base",
	screenshots: "capturas", shotMissing: "la imagen ya no está en la carpeta de la revisión",
	gap: "pendiente", skipped: "omitido por la suite (esperado)",
	rejected: func(n int) string { return fmt.Sprintf("apartados: %d (sin citas válidas o mal formados)", n) },
	specHead: func(p string) string { return "especificación: " + p + " del head" },
	specNone: func(note string) string { return "sin especificación: " + note },
	specWorktree: func(p, m string) string {
		return "especificación: " + p + " del árbol de trabajo, fuera de git · modificado " + m
	},
	modelFallback: func(used, requested, reason string) string {
		return "revisó " + used + ", el modelo de respaldo: " + requested + " no estaba disponible (" + reason + ")"
	},
	noLines: "sin líneas de texto que mostrar", truncated: "el diff no cabía entero: se ve hasta el último archivo completo", folded: "plegado · enter abre",
	picked: func(n int) string {
		if n == 0 {
			return "espacio marca «enviar a n_ein» en lo que quieras corregir"
		}
		return fmt.Sprintf("%d para corregir · a se lo pasa a n_ein, o di «aplica la revisión»", n)
	},
	snapshot: "evaluación", integration: "Integración", integrated: "Integración revisada", partial: "Revisión parcial · integración pendiente",
	drift:   "Las referencias han cambiado. Estos resultados corresponden a los SHA guardados:",
	history: "historial del hallazgo", detected: "detectado en", lastCheck: "última comprobación",
	historical: "Evidencia histórica · valora y selecciona en el balance actual", readOnly: "evidencia histórica: esc vuelve al balance para decidir",
	keys: [4]string{
		"tab vistas · j/k mover · enter abrir · / filtrar · ? ayuda · q salir",
		"j/k mover · 1/2/3 valorar · espacio enviar · m motivo · c cita · a aplicar · ? ayuda",
		"enter abrir · n/N marcas · ]/[ archivos · ctrl+o volver · ? ayuda",
		"enter ver tramo · esc balance · ? ayuda · q salir",
	},
	keysInput: "enter guardar · esc cancelar", keysHelp: "esc cerrar",
	help: []string{
		"tab · shift+tab    cambiar de vista",
		"j/k · g/G          mover · ir a los extremos (j y k enseñan antes lo que queda de un elemento alto)",
		"ctrl+d · ctrl+u    media página",
		"rueda · mayús+↑/↓  desplazar la página; el cursor sigue a lo que se ve",
		"clic               enfocar un elemento o abrir una vista (seleccionar texto: mayús y arrastrar)",
		"/ · f              filtrar la vista (esc limpia)",
		"enter              abrir: detalle, archivo, tramo, el hallazgo de una marca",
		"1 · 2 · 3          vale · descartar · investigar",
		"espacio · x        enviar a n_ein o quitarlo",
		"m                  escribir el motivo",
		"a                  pasar lo marcado al agente que pidió la revisión (pregunta antes)",
		"c                  ir a la cita en el diff (repite para la siguiente)",
		"n · N              siguiente · anterior marca en el diff",
		"] · [              siguiente · anterior archivo",
		"ctrl+o             volver al sitio anterior",
		"o                  abrir en $EDITOR la línea citada o la del diff",
		"y                  copiar: la sonda, la cita, la ruta o la PR",
		"R                  volver a revisar la rama (pregunta antes: cuesta modelo)",
		"r                  releer la revisión",
		"q                  salir",
	},
	dismissedNoPick: "lo descartado no se envía a corregir", resolvedNoPick: "lo resuelto ya no se envía",
	chooseVerdict: "motivo guardado para cuando valores: 1 vale · 2 descartar · 3 investigar",
	reasonSaved:   "motivo guardado", reasonDraft: "motivo", noCitation: "este hallazgo no cita líneas",
	citationOut: "la cita cae fuera de este diff", noMarks: "no hay marcas en el diff", stageNotDone: "este tramo no tiene una revisión terminada",
	filter: "filtro", noResults: "sin resultados", loading: "cargando la revisión…", moreLines: "líneas más · rueda o ctrl+d/ctrl+u",
	phrase:        "aplica la revisión",
	phraseChain:   func(name string) string { return "aplica la revisión de la cadena " + name },
	nothingPicked: "no hay nada marcado: espacio marca lo que quieras corregir",
	copied:        func(p string) string { return "di «" + p + "» en n_ein; la he copiado si tu terminal lo permite" },
	confirm:       func(p, target string) string { return "¿envío «" + p + "» a " + target + "? s/n" },
	keysConfirm:   "s enviar · n cancelar", cancelled: "no se ha enviado nada",
	sent:     func(agent, p string) string { return "enviado a " + agent + ": «" + p + "»" },
	noOrigin: "no sé qué agente pidió esta revisión", noAgent: "en el panel de origen ya no hay un agente",
	originDraft: "n_ein tiene un mensaje a medio escribir: envíalo o bórralo antes",
	originMoved: "n_ein ya está en otra conversación, no en la que pidió esta revisión",
	busy:        func(status string) string { return "el agente está ocupado (" + status + "): espera a que termine" },
	elsewhere:   func(cwd string) string { return "ese agente trabaja en otra carpeta: " + cwd },
	gone:        func(detail string) string { return "el panel del agente no responde: " + detail },
	reviewing: func(elapsed, activity string) string {
		return strings.TrimSuffix("revisando · "+elapsed+" · "+activity, " · ")
	},
	confirmReview: "¿vuelvo a revisar la rama? cuesta una ejecución del modelo y unos minutos · s/n",
	reviewStarted: "revisando en segundo plano; si sales, la revisión se cancela",
	reviewDone:    "revisión terminada", reviewBusy: "ya hay una revisión en curso",
	reviewFailed:   func(detail string) string { return strings.TrimSuffix("la revisión no terminó: "+detail, ": ") },
	chainReview:    "una cadena se revisa desde n_ein con su manifiesto",
	otherBranch:    func(name string) string { return "la rama activa es " + name + ": revísala desde n_ein" },
	fileChanged:    "el archivo cambió desde la revisión: la línea puede no coincidir",
	citedElsewhere: func(sha string) string { return "la cita es de " + sha + ": la línea puede no coincidir" },
	nothingToOpen:  "aquí no hay un archivo que abrir",
	editorFailed:   func(err string) string { return "el editor no se abrió: " + err },
	copiedText:     func(text string) string { return "copiado si tu terminal lo permite: " + text },
	otherSession: func(branch string) string {
		return "la rama activa es " + branch + " y la revisión es de otra: vuelve a ella antes de aplicar"
	},
}

var english = words{
	lang:  "en",
	title: "REVIEW", tour: "WHAT CHANGES", findings: "FINDINGS", changes: "CHANGES", chain: "CHAIN",
	tabs:    [4]string{"what changes", "findings", "changes", "chain"},
	reviews: func(n int) string { return plural(n, "review", "reviews") },
	running: "a review is running; this view updates itself when it ends",
	failed:  func(e string) string { return "the latest review did not finish: " + e },
	none:    "this branch has no finished review yet", noSession: "no reviews for %s: ask for one with «review»",
	current: "current", unchecked: "not checked by the latest review", resolved: "resolved", noFindings: "this review found no defects.",
	status:   map[string]string{"new": "new", "persists": "still there", "resolved": "resolved", "unchecked": "not checked"},
	kind:     map[string]string{"bug": "bug", "risk": "risk", "smell": "smell", "question": "question"},
	severity: map[string]string{"high": "high", "medium": "medium", "low": "low"},
	security: "security", preexisting: "already there before the branch",
	verdict:     map[string]string{"vale": "valid", "descartar": "dismiss", "investigar": "investigate"},
	stageStatus: map[string]string{"pending": "pending", "running": "running", "done": "reviewed", "failed": "failed", "cancelled": "cancelled"},
	event:       map[string]string{"detected": "detected", "persists": "persists", "resolved": "resolved", "unchecked": "unchecked", "reopened": "reopened"},
	valid:       "is it valid?", reason: "reason", pick: "send to n_ein", noPick: "not sent",
	detail: "technical detail", condition: "condition", consequence: "consequence", cited: "citations", probe: "probe", output: "output",
	check: "latest check", unproven: "still unproven", seenAt: "seen at", baseline: "base check",
	screenshots: "screenshots", shotMissing: "the image is no longer in the review folder",
	gap: "pending", skipped: "skipped by the suite (expected)",
	rejected: func(n int) string { return fmt.Sprintf("set aside: %d (no valid citations or malformed)", n) },
	specHead: func(p string) string { return "specification: " + p + " at the head" },
	specNone: func(note string) string { return "no specification: " + note },
	specWorktree: func(p, m string) string {
		return "specification: " + p + " from the working tree, outside git · modified " + m
	},
	modelFallback: func(used, requested, reason string) string {
		return "reviewed by " + used + ", the fallback model: " + requested + " was not available (" + reason + ")"
	},
	noLines: "no text lines to show", truncated: "the diff did not fit: it shows up to the last whole file", folded: "folded · enter opens",
	picked: func(n int) string {
		if n == 0 {
			return "space marks «send to n_ein» on what you want fixed"
		}
		return fmt.Sprintf("%d to fix · a hands it to n_ein, or say «apply the review»", n)
	},
	snapshot: "evaluation", integration: "Integration", integrated: "Integration reviewed", partial: "Partial review · integration pending",
	drift:   "Refs have changed. These results belong to the saved SHAs:",
	history: "finding history", detected: "first detected in", lastCheck: "last checked",
	historical: "Historical evidence · rate and select in the current balance", readOnly: "historical evidence: esc returns to the balance to decide",
	keys: [4]string{
		"tab views · j/k move · enter open · / filter · ? help · q quit",
		"j/k move · 1/2/3 rate · space send · m reason · c citation · a apply · ? help",
		"enter open · n/N marks · ]/[ files · ctrl+o back · ? help",
		"enter view stage · esc balance · ? help · q quit",
	},
	keysInput: "enter save · esc cancel", keysHelp: "esc close",
	help: []string{
		"tab · shift+tab    switch view",
		"j/k · g/G          move · jump to the ends (j and k first show the rest of a tall item)",
		"ctrl+d · ctrl+u    half page",
		"wheel · shift+↑/↓  scroll the page; the cursor follows what is in sight",
		"click              focus an item or open a view (to select text: shift and drag)",
		"/ · f              filter the view (esc clears)",
		"enter              open: detail, file, stage, the finding behind a mark",
		"1 · 2 · 3          valid · dismiss · investigate",
		"space · x          send to n_ein or take it back",
		"m                  write the reason",
		"a                  hand what is marked to the agent that asked for the review (asks first)",
		"c                  go to the citation in the diff (repeat for the next)",
		"n · N              next · previous mark in the diff",
		"] · [              next · previous file",
		"ctrl+o             back to the previous place",
		"o                  open the cited or diff line in $EDITOR",
		"y                  copy: the probe, citation, path or PR",
		"R                  review the branch again (asks first: it costs a model run)",
		"r                  reload the review",
		"q                  quit",
	},
	dismissedNoPick: "a dismissed finding is not sent to be fixed", resolvedNoPick: "a resolved finding is no longer sent",
	chooseVerdict: "reason kept until you rate: 1 valid · 2 dismiss · 3 investigate",
	reasonSaved:   "reason saved", reasonDraft: "reason", noCitation: "this finding cites no lines",
	citationOut: "the citation falls outside this diff", noMarks: "no marks in the diff", stageNotDone: "this stage has no finished review",
	filter: "filter", noResults: "no results", loading: "loading the review…", moreLines: "more lines · wheel or ctrl+d/ctrl+u",
	phrase:        "apply the review",
	phraseChain:   func(name string) string { return "apply the review of chain " + name },
	nothingPicked: "nothing is marked: space marks what you want fixed",
	copied:        func(p string) string { return "say «" + p + "» in n_ein; copied if your terminal allows it" },
	confirm:       func(p, target string) string { return "send «" + p + "» to " + target + "? y/n" },
	keysConfirm:   "y send · n cancel", cancelled: "nothing was sent",
	sent:     func(agent, p string) string { return "sent to " + agent + ": «" + p + "»" },
	noOrigin: "I do not know which agent asked for this review", noAgent: "the original pane no longer has an agent",
	originDraft: "n_ein has a half-written message: send or clear it first",
	originMoved: "n_ein is in another conversation now, not the one that asked for this review",
	busy:        func(status string) string { return "the agent is busy (" + status + "): wait until it finishes" },
	elsewhere:   func(cwd string) string { return "that agent works in another folder: " + cwd },
	gone:        func(detail string) string { return "the agent's pane does not answer: " + detail },
	reviewing: func(elapsed, activity string) string {
		return strings.TrimSuffix("reviewing · "+elapsed+" · "+activity, " · ")
	},
	confirmReview: "review the branch again? it costs a model run and a few minutes · y/n",
	reviewStarted: "reviewing in the background; quitting cancels the review",
	reviewDone:    "review finished", reviewBusy: "a review is already running",
	reviewFailed:   func(detail string) string { return strings.TrimSuffix("the review did not finish: "+detail, ": ") },
	chainReview:    "a chain is reviewed from n_ein with its manifest",
	otherBranch:    func(name string) string { return "the active branch is " + name + ": review it from n_ein" },
	fileChanged:    "the file changed since the review: the line may not match",
	citedElsewhere: func(sha string) string { return "the citation is from " + sha + ": the line may not match" },
	nothingToOpen:  "there is no file to open here",
	editorFailed:   func(err string) string { return "the editor did not open: " + err },
	copiedText:     func(text string) string { return "copied if your terminal allows it: " + text },
	otherSession: func(branch string) string {
		return "the active branch is " + branch + " and the review belongs to another: switch back before applying"
	},
}

func wordsFor(lang string) words {
	if lang == "en" {
		return english
	}
	return spanish
}

func plural(n int, one, many string) string {
	if n == 1 {
		return fmt.Sprintf("1 %s", one)
	}
	return fmt.Sprintf("%d %s", n, many)
}
