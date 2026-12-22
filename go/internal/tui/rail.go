package tui

// =============================================================================
// [UI] CARRIL
// A la derecha de la conversación, siempre a la vista en una terminal ancha:
// el encargo y por dónde van sus tareas, lo que ha cambiado en el árbol y la
// sesión (modelo, rama, contexto y cuotas). Sale del disco, de Git y del RPC
// estándar de Pi, y se vuelve a medir tras cada herramienta y cada turno.
// =============================================================================

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
	"n_ein/internal/termtext"
	"n_ein/internal/workdoc"
)

const (
	// El carril ocupa un cuarto de la pantalla entre estos dos anchos; lo demás es conversación.
	railNarrowest, railWidest = 32, 56
	// railGap separa la conversación del carril: aire, la línea vertical y más aire.
	railGap = 6
	// railFrom es el ancho de terminal desde el que cabe sin ahogar la conversación.
	railFrom    = 110
	meterCells  = 10
	changeLimit = 8
	// untrackedLimit acota lo que se lee de un fichero nuevo para contar sus líneas.
	untrackedLimit = 1 << 20
)

type change struct {
	path           string
	added, removed int
}

// survey es lo que el carril enseña y no llega por eventos.
type survey struct {
	doc       bool
	objective string
	tasks     []workdoc.Task
	changes   []change
	branch    string
	stats     engine.Stats
}

type surveyMsg struct{ survey }

type quota struct {
	label   string
	percent int
	note    string
}

var quotaWindow = regexp.MustCompile(`^(\S+) (\d+)%(?: \((.+)\))?$`)

// quotas lee el estado de la extensión de cuotas: «Codex 5h 23% · sem 40% │ Claude 5h 82% (2h 0m)».
// Es el formato de statusText en pi-package/extensions/usage-core.ts.
func quotas(status string) []quota {
	var list []quota
	for _, reading := range strings.Split(status, "│") {
		provider, windows, found := strings.Cut(strings.TrimSpace(reading), " ")
		if !found {
			continue
		}
		for _, window := range strings.Split(windows, " · ") {
			match := quotaWindow.FindStringSubmatch(strings.TrimSpace(window))
			if match == nil {
				continue
			}
			percent, _ := strconv.Atoi(match[2])
			list = append(list, quota{label: strings.ToLower(provider) + " " + match[1], percent: percent, note: match[3]})
		}
	}
	return list
}

// gitChanges cuenta lo que el árbol lleva sin confirmar: lo modificado frente a HEAD y lo nuevo.
func gitChanges(project string) []change {
	var list []change
	run := func(args ...string) string {
		out, _ := exec.Command("git", append([]string{"-C", project}, args...)...).Output()
		return strings.TrimRight(string(out), "\n")
	}
	for _, line := range strings.Split(run("diff", "--numstat", "HEAD"), "\n") {
		fields := strings.SplitN(line, "\t", 3)
		if len(fields) != 3 {
			continue
		}
		// Un binario cuenta como cambiado, sin líneas.
		added, _ := strconv.Atoi(fields[0])
		removed, _ := strconv.Atoi(fields[1])
		list = append(list, change{path: fields[2], added: added, removed: removed})
	}
	for _, path := range strings.Split(run("ls-files", "-o", "--exclude-standard"), "\n") {
		if path == "" {
			continue
		}
		lines := 0
		if info, err := os.Stat(filepath.Join(project, path)); err == nil && info.Size() <= untrackedLimit {
			if data, err := os.ReadFile(filepath.Join(project, path)); err == nil {
				lines = lineCount(string(data))
			}
		}
		list = append(list, change{path: path, added: lines})
	}
	return list
}

// look mide el carril de verdad: documento de trabajo, Git y la sesión de Pi. Lo que sale del
// disco es texto ajeno, como la salida de una herramienta: se limpia antes de pintarse.
func (m Model) look() survey {
	project := m.options.Project
	found := survey{branch: termtext.Clean(workdoc.Branch(project)), changes: gitChanges(project)}
	for index := range found.changes {
		found.changes[index].path = termtext.Clean(found.changes[index].path)
	}
	if path := workdoc.Active(project); path != "" {
		if data, err := os.ReadFile(path); err == nil {
			content := termtext.Clean(string(data))
			found.doc, found.objective, found.tasks = true, workdoc.Objective(content), workdoc.Tasks(content)
		}
	}
	if stats, err := m.engine.Stats(); err == nil {
		found.stats = stats
		if stats.Session != "" && m.options.Remember != nil {
			m.options.Remember(stats.Session)
		}
	} else {
		found.stats.ContextPercent = -1
	}
	return found
}

// measure vuelve a medir el carril fuera del bucle que pinta; si ya hay una medida en
// marcha, se repite al terminar para no perder lo último.
func (m *Model) measure() tea.Cmd {
	if m.surveying {
		m.stale = true
		return nil
	}
	m.surveying = true
	return m.survey()
}

// survey toma la medida con el motor que haya ahora: tras reabrir la sesión es otro.
func (m Model) survey() tea.Cmd {
	inspect := m.inspect
	if inspect == nil {
		inspect = m.look
	}
	return func() tea.Msg { return surveyMsg{inspect()} }
}

// railShown dice si el carril se pinta: cabe y no se ha ocultado.
// railWidth es el ancho del carril para esta pantalla: crece con ella, sin pasar de lo que su
// contenido aprovecha.
func (m Model) railWidth() int {
	return max(railNarrowest, min(m.width/4, railWidest))
}

func (m Model) railShown() bool {
	return !m.railHidden && m.width >= railFrom
}

// modelLabel es el modelo que responde, sin su proveedor, y su esfuerzo: el que eligió el
// enrutador o, si el usuario fijó uno, el de la sesión.
func (m Model) modelLabel() (string, string) {
	model, thinking := m.rail.stats.Model, m.rail.stats.Thinking
	if m.route.Model != "" {
		model, thinking = m.route.Model, m.route.Thinking
	}
	if at := strings.LastIndex(model, "/"); at >= 0 {
		model = model[at+1:]
	}
	return model, thinking
}

// statusLine pliega el carril en una línea cuando no se ve: tareas, cambios, modelo y
// contexto. Lo que no cabe se deja fuera por el final; sin nada que contar, no hay línea.
func (m Model) statusLine(width int) string {
	if m.railShown() {
		return ""
	}
	p, w, data := m.p, m.w, m.rail
	var segments []segment
	if mode := m.status["nein-permissions"]; mode != "" {
		mode = ansi.Truncate(mode, width, "…")
		segments = append(segments, segment{mode, p.Fg(brand.Yellow, mode)})
	}
	// La continuación programada tras el límite de uso: «continúa a las 14:36 (en 2h 11m)».
	if resume := m.status["nein-resume"]; resume != "" {
		resume = ansi.Truncate(resume, width, "…")
		segments = append(segments, segment{resume, p.Fg(brand.Yellow, resume)})
	}
	// El perfil de modelos elegido solo para esta sesión tras un corte por cuota.
	if profile := m.status["nein-profile"]; profile != "" {
		profile = ansi.Truncate(profile, width, "…")
		segments = append(segments, segment{profile, p.Fg(brand.Muted, profile)})
	}
	if data.doc {
		total, done := 0, 0
		for _, task := range data.tasks {
			if task.State != workdoc.Dropped {
				total++
			}
			if task.State == workdoc.Done {
				done++
			}
		}
		if total > 0 {
			count := fmt.Sprintf("%d/%d", done, total)
			plain, painted := count, p.Fg(brand.Muted, count)
			if current, ok := workdoc.Current(data.tasks); ok {
				key, title := workdoc.Parts(current.Text)
				label := ansi.Truncate(strings.TrimSpace(key+" "+title), max(8, width-len(count)-3), "…")
				plain += " ▸ " + label
				painted += " " + p.Fg(brand.Yellow, "▸") + " " + p.Fg(brand.Muted, label)
			}
			segments = append(segments, segment{plain, painted})
		}
	}
	faint := func(text string) { segments = append(segments, segment{text, p.Fg(brand.Faint, text)}) }
	if count := len(data.changes); count > 0 {
		faint(w.changed(count))
	}
	if model, thinking := m.modelLabel(); model != "" {
		faint(strings.TrimSpace(model + " " + thinking))
	}
	if data.stats.ContextPercent >= 0 {
		faint(fmt.Sprintf("ctx %d%%", int(data.stats.ContextPercent+0.5)))
	}
	return m.fitSegments(segments, width)
}

// segment es un tramo de una línea de estado: lo que mide y cómo se pinta.
type segment struct{ plain, painted string }

// fitSegments une los tramos que caben en width; lo que no cabe se deja fuera por el final.
func (m Model) fitSegments(segments []segment, width int) string {
	p := m.p
	line, used := "", 0
	for index, s := range segments {
		size := ansi.StringWidth(s.plain)
		if index > 0 {
			size += 5
		}
		if used+size > width {
			break
		}
		if index > 0 {
			line += p.Fg(brand.Faint, "  ·  ")
		}
		line += s.painted
		used += size
	}
	return line
}

// quotaLine es la cuota de las suscripciones cuando el carril no se ve: cada ventana con su
// porcentaje y lo que falta para su reinicio. El proveedor se nombra en su primera ventana.
func (m Model) quotaLine(width int) string {
	if m.railShown() {
		return ""
	}
	p := m.p
	var segments []segment
	provider := ""
	for _, q := range quotas(m.status["nein-usage"]) {
		name, window, _ := strings.Cut(q.label, " ")
		label := window
		if name != provider {
			provider, label = name, q.label
		}
		percent := fmt.Sprintf("%d%%", q.percent)
		plain, painted := label+" "+percent, p.Fg(brand.Faint, label)+" "+p.Fg(quotaTone(q.percent), percent)
		if q.note != "" {
			plain, painted = plain+" "+q.note, painted+" "+p.Fg(brand.Faint, q.note)
		}
		segments = append(segments, segment{plain, painted})
	}
	return m.fitSegments(segments, width)
}

// statusLines es lo que cierra la pantalla con el carril plegado: su resumen y, si hay
// lecturas, la cuota.
func (m Model) statusLines(width int) []string {
	var lines []string
	for _, line := range []string{m.statusLine(width), m.quotaLine(width)} {
		if line != "" {
			lines = append(lines, line)
		}
	}
	return lines
}

// quotaTone sigue los umbrales de la barra de estado de Claude: aviso desde el 75 % y error
// desde el 90 %.
func quotaTone(percent int) string {
	switch {
	case percent >= 90:
		return brand.Removed
	case percent >= 75:
		return brand.Yellow
	}
	return brand.Muted
}

func (m Model) meter(label string, percent int, note string) string {
	p := m.p
	name := label + strings.Repeat(" ", max(0, 10-ansi.StringWidth(label)))
	if percent < 0 {
		return p.Fg(brand.Faint, name) + p.Fg(brand.Muted, "   –")
	}
	color := quotaTone(percent)
	filled := min(meterCells, (percent*meterCells+50)/100)
	// Con color, la barra es continua y lo vacío se apaga; sin él, lo vacío es más fino.
	empty := "━"
	if !p.Color {
		empty = "─"
	}
	line := p.Fg(brand.Faint, name) + p.Fg(color, fmt.Sprintf("%3d%% ", percent)) +
		p.Fg(color, strings.Repeat("━", filled)) + p.Fg(brand.Structure, strings.Repeat(empty, meterCells-filled))
	if note != "" {
		// «23h 59m» no cabe en el carril más estrecho: antes de desbordarlo pierde el espacio.
		if ansi.StringWidth(line)+1+ansi.StringWidth(note) > m.railWidth() {
			note = strings.ReplaceAll(note, " ", "")
		}
		line += " " + p.Fg(brand.Faint, note)
	}
	return line
}

// railLines pinta el carril en rows líneas como mucho. Si no cabe, ceden primero los
// cambios y después las tareas lejanas a la que está en curso. Devuelve también la línea del
// fichero elegido en la vista de cambios, o -1.
func (m Model) railLines(rows int) ([]string, int) {
	shown := m.railRows(rows)
	return shown.lines, shown.marked
}

// railShot es el carril tal como cabe en pantalla: sus líneas, cuál lleva el fichero elegido
// (o -1) y qué fichero hay en cada una (el índice del cambio, o -1), que es lo que deja abrir
// uno con un clic. over dice cuántas líneas no caben: si son más de cero, el carril se desplaza.
type railShot struct {
	lines  []string
	marked int
	files  []int
	// tasks dice qué líneas son del bloque de tareas: un clic en ellas lo despliega o lo pliega.
	tasks []bool
	over  int
	// current es la línea de la tarea en curso contando desde la primera del carril, o -1.
	current int
}

// railRoom es el alto del carril: de la primera línea de la conversación a la última con
// contenido, con las teclas libres debajo.
func (m Model) railRoom() int {
	height := m.height
	if height <= 0 {
		height = 24
	}
	return max(0, height-4)
}

// overRail dice si la columna x de la pantalla cae sobre el carril.
func (m Model) overRail(x int) bool {
	return m.railShown() && x > 2+m.total()+railGap/2
}

// railWheel desplaza el carril un paso de rueda si el puntero está sobre él y no cabe entero.
// Dice si la rueda era suya: sobre un carril que cabe, sigue siendo de la conversación.
func (m *Model) railWheel(x, step int) bool {
	if !m.overRail(x) || m.tooSmall() {
		return false
	}
	over := m.railRows(m.railRoom()).over
	if over == 0 {
		return false
	}
	m.railTop = max(0, min(min(m.railTop, over)+step*wheelLines, over))
	return true
}

func (m Model) railRows(rows int) railShot {
	p, w, data, width := m.p, m.w, m.rail, m.railWidth()

	session := []string{p.Heading(3, w.railSession), ""}
	model, thinking := m.modelLabel()
	if model != "" && thinking != "" {
		model += " · " + thinking
	}
	branch := strings.TrimSpace(strings.TrimPrefix(m.status["nein-branch"], "rama "))
	if branch == "" {
		branch = data.branch
	}
	row := func(key, value string) string {
		return p.Fg(brand.Faint, key+strings.Repeat(" ", max(1, 10-ansi.StringWidth(key)))) + p.Fg(brand.Muted, ansi.Truncate(value, width-10, "…"))
	}
	session = append(session, row(w.railModel, model), row(w.railBranch, branch))
	if mode := m.status["nein-permissions"]; mode != "" {
		session = append(session, row("alt+p", mode))
	}
	session = append(session, "")
	context := -1
	if shown := m.contextShown(); shown >= 0 {
		context = int(shown + 0.5)
	}
	session = append(session, m.meter(w.railContext, context, ""))
	for _, q := range quotas(m.status["nein-usage"]) {
		session = append(session, m.meter(q.label, q.percent, q.note))
	}
	if resume := m.status["nein-resume"]; resume != "" {
		session = append(session, p.Fg(brand.Yellow, ansi.Truncate(resume, width, "…")))
	}
	if profile := m.status["nein-profile"]; profile != "" {
		session = append(session, p.Fg(brand.Muted, ansi.Truncate(profile, width, "…")))
	}

	job := []string{p.Heading(1, w.railJob), ""}
	var tasks []string
	current := -1
	if !data.doc {
		job = append(job, p.Fg(brand.Faint, ansi.Truncate(w.railNoJob, width, "…")))
	} else {
		for _, line := range m.wrapped(data.objective, width) {
			job = append(job, p.Fg(brand.Muted, line))
		}
		focus, has := workdoc.Current(data.tasks)
		for _, task := range data.tasks {
			if task.State == workdoc.Dropped {
				continue
			}
			key, title := workdoc.Parts(task.Text)
			// Plegada, una tarea es una fila con el título cortado; desplegada, el título entero.
			text := strings.TrimSpace(key + " " + title)
			label, more := ansi.Truncate(text, width-2, "…"), []string(nil)
			if m.tasksOpen {
				wrapped := m.wrapped(text, width-2)
				label, more = wrapped[0], wrapped[1:]
			}
			tone := brand.Muted
			switch {
			case task.State == workdoc.Done && taskKey(task) == m.flipped && m.settleStep(m.flippedAt) >= 0:
				// Recién cerrada, su marca gira al visto como la de un recibo.
				tone = brand.Concrete
				tasks = append(tasks, m.settling(m.flippedAt, "✓", "")+" "+p.Fg(brand.Concrete, label))
			case task.State == workdoc.Done:
				tone = brand.Structure
				tasks = append(tasks, p.Fg(brand.Structure, "✓ "+label))
			case has && task == focus && current < 0:
				tone, current = brand.Concrete, len(tasks)
				tasks = append(tasks, p.Fg(brand.Yellow, "▸")+" "+p.Fg(brand.Concrete, label))
			case task.State == workdoc.Waiting:
				tone = brand.Faint
				tasks = append(tasks, p.Fg(brand.Faint, "  "+label))
			default:
				tasks = append(tasks, p.Fg(brand.Muted, "  "+label))
			}
			for _, line := range more {
				tasks = append(tasks, p.Fg(tone, "  "+line))
			}
		}
		if m.tasksOpen && len(tasks) > 0 {
			tasks = append(tasks, p.Fg(brand.Faint, w.foldTasks))
		}
	}

	changes := []string{p.Heading(2, w.railChanges), ""}
	var files []string
	for _, c := range data.changes {
		path := c.path
		// Columnas: la ruta, cuatro celdas para lo añadido y cinco para lo quitado.
		if room := width - 9; ansi.StringWidth(path) > room {
			// De una ruta larga importa el final.
			path = "…" + ansi.TruncateLeft(path, ansi.StringWidth(path)-room+1, "")
		}
		added, removed := "", ""
		if c.added > 0 {
			added = fmt.Sprintf("+%d", c.added)
		}
		if c.removed > 0 {
			removed = fmt.Sprintf("−%d", c.removed)
		}
		files = append(files, strings.TrimRight(p.Fg(brand.Muted, path+strings.Repeat(" ", width-9-ansi.StringWidth(path)))+
			p.Fg(brand.Added, fmt.Sprintf("%4s", added))+p.Fg(brand.Removed, strings.Repeat(" ", max(0, 5-ansi.StringWidth(removed)))+removed), " "))
	}
	if len(files) == 0 {
		files = []string{p.Fg(brand.Faint, w.railNoChanges)}
	}

	// Reparto del alto: la sesión entera, las cabeceras, y lo que quede entre tareas y cambios.
	fixed := len(job) + len(changes) + len(session) + 2
	if len(tasks) > 0 {
		fixed++
	}
	spare := max(2, rows-fixed)
	// Si todo cabe, se ve todo. Si no, los cambios ceden hasta tres filas y las tareas se quedan
	// con el resto, alrededor de la que está en curso.
	fileRoom := min(len(files), changeLimit)
	if fileRoom+len(tasks) > spare {
		fileRoom = min(fileRoom, max(min(fileRoom, 3), spare-len(tasks)), max(1, spare-1))
	}
	// Plegadas quedan al menos la tarea en curso y cuántas faltan: si no caben, el carril se
	// desplaza. Desplegadas se ven todas.
	if taskRoom := max(2, spare-fileRoom); len(tasks) > taskRoom && !m.tasksOpen {
		size := taskRoom - 1
		start := min(max(0, current-size/2), len(tasks)-size)
		hidden := len(tasks) - size
		tasks = append(append([]string{}, tasks[start:start+size]...), p.Fg(brand.Faint, w.others(hidden)+" · "+w.tasksKey))
		current = -1
	}
	chosen := -1
	if m.changes && m.picked < len(data.changes) {
		chosen = m.picked
	}
	// first es el cambio de la primera fila de ficheros, y shown, cuántas filas son ficheros.
	first, shown := 0, len(data.changes)
	if len(files) > fileRoom {
		// La ventana de ficheros sigue al elegido.
		size := fileRoom - 1
		start := min(max(0, chosen-size/2), len(files)-size)
		first, shown = start, size
		hidden := len(files) - size
		files = append(append([]string{}, files[start:start+size]...), p.Fg(brand.Faint, w.others(hidden)))
		chosen -= start
		if chosen < 0 || chosen >= size {
			chosen = -1
		}
	}

	lines := job
	tasksAt := len(lines) + 1
	if len(tasks) > 0 {
		lines = append(append(lines, ""), tasks...)
	}
	if current >= 0 {
		current += tasksAt
	}
	lines = append(append(lines, ""), changes...)
	marked := -1
	if chosen >= 0 {
		marked = len(lines) + chosen
	}
	filesAt := len(lines)
	lines = append(lines, files...)
	lines = append(append(lines, ""), session...)
	which, inTasks := make([]int, len(lines)), make([]bool, len(lines))
	for index := range which {
		which[index] = -1
		if at := index - filesAt; at >= 0 && at < shown {
			which[index] = first + at
		}
		inTasks[index] = index >= tasksAt && index < tasksAt+len(tasks)
	}
	rows = max(0, rows)
	over := max(0, len(lines)-rows)
	if over == 0 {
		return railShot{lines: lines, marked: marked, files: which, tasks: inTasks, current: current}
	}
	// Lo que no cabe se desplaza. La primera y la última fila dicen cuánto queda fuera, y la
	// ventana sigue al fichero elegido en la vista de cambios.
	top := min(m.railTop, over)
	if marked >= 0 {
		top = max(0, min(min(max(top, marked-rows+2), max(0, marked-1)), over))
	}
	lines = append([]string{}, lines[top:top+rows]...)
	which = append([]int{}, which[top:top+rows]...)
	inTasks = append([]bool{}, inTasks[top:top+rows]...)
	if marked -= top; marked < 0 || marked >= rows {
		marked = -1
	}
	if rows >= 3 {
		if top > 0 {
			lines[0], which[0], inTasks[0] = p.Fg(brand.Faint, w.railAbove(top+1)), -1, false
		}
		if top < over {
			lines[rows-1], which[rows-1], inTasks[rows-1] = p.Fg(brand.Faint, w.railBelow(over-top+1)), -1, false
		}
	}
	return railShot{lines: lines, marked: marked, files: which, tasks: inTasks, over: over, current: current}
}

// toggleTasks despliega o pliega las tareas del carril. Al desplegar con la tecla, follow deja
// a la vista la tarea en curso; con un clic el carril se queda donde estaba.
func (m Model) toggleTasks(follow bool) (Model, tea.Cmd) {
	if !m.rail.doc || len(m.rail.tasks) == 0 {
		m.say("warning", m.w.noTasks)
		return m, nil
	}
	if m.width < railFrom {
		m.say("warning", m.w.tasksNeedRail(railFrom))
		return m, nil
	}
	var measured tea.Cmd
	if m.railHidden {
		// Con el carril oculto, la tecla lo trae con las tareas ya desplegadas.
		m.railHidden, m.tasksOpen, measured = false, false, m.measure()
	}
	m.tasksOpen, m.railTop = !m.tasksOpen, 0
	if shot := m.railRows(m.railRoom()); follow && m.tasksOpen && shot.current >= 0 {
		m.railTop = max(0, min(shot.current-m.railRoom()/2, shot.over))
	}
	return m, measured
}
