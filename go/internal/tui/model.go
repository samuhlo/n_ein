// Package tui es la interfaz de sesión de n_ein: pinta una conversación con Pi como motor.
package tui

// =============================================================================
// [UI] MODELO DE LA SESIÓN
// La conversación es una lista de entradas (lo que escribe el usuario, texto y
// razonamiento del modelo, recibos de herramientas y avisos) que crece con los
// eventos del motor. El modelo no habla con Pi: da órdenes al motor fuera del
// bucle que pinta y recibe sus eventos de uno en uno.
// =============================================================================

import (
	"fmt"
	"image/color"
	"path/filepath"
	"strings"
	"time"

	"charm.land/bubbles/v2/textarea"
	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
	"n_ein/internal/difftext"
	"n_ein/internal/engine"
	"n_ein/internal/termtext"
)

const (
	inputLimit = 8000
	// leaveWithin es lo que vale el aviso de ctrl+c: pasado ese tiempo hay que volver a empezar.
	leaveWithin = 2 * time.Second
)

type Options struct {
	Project string
	// Package es la raíz del paquete de n_ein: de su runtime.json salen los modelos de partida.
	// Vacío, el panel de modelos solo ofrece el de la sesión.
	Package string
	Channel string
	Lang    string
	// Reopen arranca otro motor sobre la sesión guardada, para cuando Pi se cae; nil si no se puede.
	Reopen func() (engine.Engine, error)
	// Remember recibe el id de la sesión abierta cada vez que se mide el carril, para que quien
	// abre la interfaz sepa después qué sesiones se usaron en ella; nil si nadie lo apunta.
	Remember func(session string)
	// HideThinking abre la sesión con el razonamiento oculto, y SaveHideThinking recibe la
	// preferencia cada vez que ctrl+t la cambia; nil si nadie la guarda.
	HideThinking     bool
	SaveHideThinking func(hide bool)
	// Motion es el nivel de movimiento con el que se abre, y SaveMotion recibe el que se elija
	// con /movimiento; nil si nadie lo guarda.
	Motion     Motion
	SaveMotion func(level Motion)
	// Resumed dice que la sesión se abrió sobre una ya guardada: su historia llega enseguida.
	Resumed bool
	// Sessions lista las sesiones guardadas del proyecto, la más reciente primero; nil si nadie
	// las conoce. Se llama fuera del bucle que pinta.
	Sessions func() []SessionInfo
	// CopyTo es el fichero al que va lo copiado cuando la terminal no deja pasar su portapapeles;
	// vacío, se copia por la terminal.
	CopyTo string
	// NoNotify calla los avisos de la terminal cuando la interfaz no tiene el foco.
	NoNotify bool
	// NoMouse deja el ratón a la terminal: la rueda no desplaza, pero se selecciona texto sin más.
	NoMouse bool
	// Handoff dice si Pi se cerró para relevar a Claude y con qué resumen; nil si no hay relevo.
	Handoff func() (string, bool)
}

// SessionInfo es una sesión guardada: su fichero, cuándo se usó por última vez y lo último que
// se pidió en ella.
type SessionInfo struct {
	ID, Path, Last string
	When           time.Time
}

type entryKind int

const (
	userEntry entryKind = iota
	textEntry
	thinkingEntry
	toolEntry
	noteEntry
	// closeEntry cierra un turno que terminó bien: cuánto tardó y qué usó.
	closeEntry
)

// entry es una pieza de la conversación.
type entry struct {
	kind entryKind
	text string
	// Texto y razonamiento: a qué mensaje y bloque pertenecen, para completarlos por trozos.
	message, block int
	// Recibo. open lo enseña desplegado, con su salida debajo.
	id, tool          string
	args, details     map[string]any
	done, failed, ran bool
	output            string
	open              bool
	// began es cuándo arrancó la herramienta y lasted, lo que tardó; spread abre la racha de
	// recibos que este encabeza.
	began  time.Time
	lasted time.Duration
	spread bool
	// ended es cuándo terminó la herramienta en esta sesión: desde ahí se asienta su marca. Un
	// recibo reanudado no lo lleva.
	ended time.Time
	// seen es cuánto texto del mensaje que llega se ha enseñado ya, en bytes.
	seen int
	// rev cambia con cada modificación: es lo que invalida las líneas ya pintadas.
	rev int
	// Aviso: «info», «warning» o «error».
	level string
	// Cierre de turno: los segundos que duró, las herramientas que usó y el contexto de la sesión
	// en tanto por ciento, que llega con la medida siguiente (pending) y es negativo si no se sabe.
	took, used, context int
	pending             bool
}

type phase int

const (
	idle phase = iota
	thinking
	writing
	running
	retrying
)

// painted guarda las líneas ya compuestas de cada entrada, para no recomponer toda la
// conversación en cada fotograma.
type painted struct {
	entries map[int]paintedEntry
	// streams guarda el principio ya compuesto de las respuestas que siguen llegando.
	streams map[int]*stream
}

func (p *painted) clear() {
	p.entries, p.streams = map[int]paintedEntry{}, map[int]*stream{}
}

type paintedEntry struct {
	// style es la forma de ver vigente cuando se pintó: cambia al ocultar el razonamiento o al
	// desplegar todos los recibos.
	rev, width, style int
	// fold es cuántos recibos resumía la entrada cuando se pintó como racha plegada.
	fold  int
	lines []string
}

type Model struct {
	engine  engine.Engine
	options Options
	w       words
	p       brand.Painter
	now     func() time.Time
	tick    time.Duration
	width   int
	height  int

	entries []entry
	message int
	tools   map[string]int
	status  map[string]string
	editor  textarea.Model
	// history es lo ya enviado; recall, por dónde va quien lo recorre, y draft, lo que escribía.
	history []string
	recall  int
	draft   string
	// queue es lo que espera en Pi a entrar en el turno; sent, lo encolado desde aquí, tal
	// como se escribió, y echo, cuántos encargos propios faltan por volver de Pi.
	queue []string
	sent  []string
	echo  int
	// menu es la lista que completa lo que se escribe; dismissed, el texto con el que se cerró.
	commands  []engine.Command
	menu      *menu
	dismissed string
	files     func() []string
	fileList  []string
	filesAt   time.Time
	// rail es la última medida del carril; inspect la toma en los tests (nil mide de verdad), y
	// route es lo que eligió el enrutador.
	rail       survey
	inspect    func() survey
	route      engine.Route
	railHidden bool
	surveying  bool
	stale      bool
	// hideThinking deja cada bloque de razonamiento en una línea; unfolded despliega la salida de
	// todos los recibos. style cuenta los cambios de una y otra, para repintar lo ya pintado.
	hideThinking bool
	unfolded     bool
	style        int
	// models es el panel de modelos mientras está abierto.
	models *modelsView
	// changes abre la vista de cambios sobre el fichero picked; line es la fila del cursor.
	changes  bool
	picked   int
	diffPath string
	diffRows []difftext.Row
	diffTop  int
	line     int
	diff     func(path string) []difftext.Row
	// asks son las preguntas abiertas; la primera es la que se ve.
	asks []ask
	// scroll son las líneas que quedan por debajo de lo que se ve: cero sigue el final.
	scroll int
	// focus lleva las teclas a los recibos; selected es la entrada del elegido.
	focus    bool
	selected int
	painted  *painted

	phase phase
	since time.Time
	// turnAt es la entrada que abrió el turno en marcha; turnFailed, si su último mensaje fue un error.
	turnAt     int
	turnFailed bool
	// turnOutput son los tokens que el modelo llevaba escritos al empezar el turno, y activity,
	// el modo de actividad de la herramienta en marcha.
	turnOutput int
	activity   string
	// opened es cuándo se abrió la interfaz: desde ahí se asienta la marca.
	opened time.Time
	// unfocused dice que la terminal avisó de que perdió el foco; attention, que algo terminó
	// mientras tanto y aún no se ha mirado. notify envía un aviso a la terminal.
	unfocused bool
	attention bool
	notify    func(text string) tea.Cmd
	// copy lleva un texto al portapapeles de quien mira.
	copy func(text string) tea.Cmd
	// marking es lo que se está eligiendo con el ratón mientras dura el arrastre.
	marking *marking
	// railTop es cuántas líneas se ha desplazado el carril cuando no cabe entero, y tasksOpen
	// dice que sus tareas están desplegadas: todas, con el título entero.
	railTop   int
	tasksOpen bool
	// help abre la vista de teclas, desplazada helpTop líneas, y picker es la lista filtrable
	// abierta: la paleta de acciones o las sesiones.
	help    bool
	helpTop int
	picker  *picker
	// search es la búsqueda abierta sobre la conversación.
	search *search
	// armed es cuándo se pulsó el ctrl+c que avisa: otro antes de que caduque sale.
	armed time.Time
	// until es hasta cuándo hay alguna transición en marcha: mientras, late el reloj.
	until time.Time
	// meterFrom y meterAt son de dónde y desde cuándo avanza el medidor de contexto; flipped y
	// flippedAt, la tarea del carril que se acaba de cerrar. replaying apaga las transiciones
	// mientras se pinta la historia de una sesión reanudada.
	meterFrom  float64
	meterAt    time.Time
	flipped    string
	flippedAt  time.Time
	replaying  bool
	stopping   bool
	compacting bool
	ticking    bool
	closing    bool
	// gone guarda la causa cuando Pi termina sin que se le pida.
	gone      error
	exited    bool
	reopening bool
	// motion es cuánto se mueve la interfaz y toast, el aviso pasajero que haya a la vista.
	motion Motion
	toast  toast
	// loaded dice que ya llegó la historia de la sesión, la tuviera o no.
	loaded bool
	// handoff es el resumen con el que Pi pidió el relevo a Claude al cerrarse.
	handoff string
}

func New(session engine.Engine, options Options, painter brand.Painter) Model {
	m := Model{
		engine: session, options: options, w: wordsFor(options.Lang), p: painter,
		now: time.Now, tick: 80 * time.Millisecond, tools: map[string]int{}, status: map[string]string{},
		painted: &painted{},
		editor:  newEditor(painter), dismissed: "\x00",
		files: func() []string { return gitFiles(options.Project) },
	}
	m.painted.clear()
	m.notify = func(text string) tea.Cmd { return tea.Raw(ansi.Notify(text)) }
	m.copy = clipboard(options)
	m.rail.stats.ContextPercent = -1
	m.hideThinking, m.motion = options.HideThinking, options.Motion
	m.diff = func(path string) []difftext.Row { return gitDiff(options.Project, path) }
	return m
}

// ----------------------------------------------------------------------------
// MENSAJES Y ÓRDENES
// ----------------------------------------------------------------------------

type eventMsg struct{ event engine.Event }

// closedMsg llega cuando el motor ya no contará nada más.
type closedMsg struct{}

type tickMsg time.Time

type promptedMsg struct {
	disposition engine.Disposition
	err         error
}

// orderMsg es el resultado de una orden que no devuelve más que su error.
type orderMsg struct{ err error }

func (m Model) wait() tea.Cmd {
	events := m.engine.Events()
	return func() tea.Msg {
		event, open := <-events
		if !open {
			return closedMsg{}
		}
		return eventMsg{event}
	}
}

func (m Model) beat() tea.Cmd {
	return tea.Tick(m.pace(), func(at time.Time) tea.Msg { return tickMsg(at) })
}

func (m Model) Init() tea.Cmd {
	// Init no puede marcar la medida como en marcha: la primera se lanza tal cual.
	return tea.Batch(m.wait(), m.loadCommands(), m.loadHistory(), m.survey())
}

func (m Model) working() bool { return m.phase != idle }

// ----------------------------------------------------------------------------
// ACTUALIZACIÓN
// ----------------------------------------------------------------------------

// animated dice si hay algo en pantalla que cambia solo: la pala, el cierre o una cuenta atrás.
func (m Model) animated() bool {
	if m.working() || m.compacting || (m.closing && !m.exited) {
		return true
	}
	if m.opening() || (m.motion == MotionFull && m.now().Before(m.until)) {
		return true
	}
	// Un aviso pasajero necesita el reloj para irse.
	if m.toasting() {
		return true
	}
	for _, a := range m.asks {
		if !a.deadline.IsZero() {
			return true
		}
	}
	return false
}

// Update aplica el mensaje y mantiene un único reloj mientras haga falta.
func (m Model) Update(message tea.Msg) (tea.Model, tea.Cmd) {
	next, cmd := m.update(message)
	if _, beat := message.(tickMsg); beat {
		next.ticking = false
	}
	if !next.ticking && next.animated() {
		next.ticking = true
		cmd = tea.Batch(cmd, next.beat())
	}
	return next, cmd
}

func (m Model) update(message tea.Msg) (Model, tea.Cmd) {
	switch msg := message.(type) {
	case tea.WindowSizeMsg:
		m.width, m.height = msg.Width, msg.Height
		if m.opened.IsZero() {
			m.opened = m.now()
		}
		return m, nil
	case eventMsg:
		// Quien lee más arriba no se mueve cuando llega algo nuevo.
		before := 0
		if m.scroll > 0 {
			before = len(m.body(m.total()).lines)
		}
		next, cmd := m.apply(msg.event)
		if next.scroll > 0 {
			next.scroll = max(0, next.scroll+len(next.body(next.total()).lines)-before)
		}
		return next, tea.Batch(cmd, next.wait())
	case closedMsg:
		m.exited = true
		if m.closing {
			return m, tea.Quit
		}
		return m, nil
	case tickMsg:
		// Quien lee más arriba tampoco se mueve cuando el texto que llega ocupa otra línea.
		before := 0
		if m.scroll > 0 {
			before = len(m.body(m.total()).lines)
		}
		m.advance()
		if m.scroll > 0 {
			m.scroll = max(0, m.scroll+len(m.body(m.total()).lines)-before)
		}
		return m.expire()
	case promptedMsg:
		// Un encargo rechazado o atendido por una extensión no abre turno ni vuelve como eco.
		switch {
		case msg.err != nil:
			m.note("error", m.w.rejected(msg.err.Error()))
			m.rest()
			m.echo = max(0, m.echo-1)
		case msg.disposition == engine.Handled:
			m.rest()
			m.echo = max(0, m.echo-1)
		}
		return m, nil
	case surveyMsg:
		old := m.rail
		m.rail, m.surveying = msg.survey, false
		m.easeRail(old)
		var cmds []tea.Cmd
		if m.stale {
			m.stale = false
			cmds = append(cmds, m.measure())
		} else {
			m.closeWith(msg.survey.stats.ContextPercent)
		}
		if m.changes {
			// La lista pudo cambiar: se sigue en el mismo fichero si sigue ahí, y su diff se recarga.
			m.picked = min(m.picked, max(0, len(m.rail.changes)-1))
			for index, c := range m.rail.changes {
				if c.path == m.diffPath {
					m.picked = index
				}
			}
			if len(m.rail.changes) == 0 {
				m.changes = false
			} else {
				cmds = append(cmds, m.loadDiff())
			}
		}
		return m, tea.Batch(cmds...)
	case diffMsg:
		if m.changes && m.picked < len(m.rail.changes) && m.rail.changes[m.picked].path == msg.path {
			fresh := m.diffPath != msg.path
			m.diffPath, m.diffRows = msg.path, msg.rows
			if fresh || m.line >= len(m.diffRows) {
				m.line, m.diffTop = 0, 0
				if first, ok := firstLine(m.diffRows, 0, 1); ok {
					m.line = first
				}
			}
		}
		return m, nil
	case editedMsg:
		if msg.err != nil {
			m.note("error", msg.err.Error())
		}
		return m, m.measure()
	case historyMsg:
		m.loaded = true
		if msg.err != nil || len(msg.events) == 0 {
			return m, nil
		}
		return m.replay(msg.events)
	case modelsMsg:
		if msg.err != nil {
			m.note("error", msg.err.Error())
			return m, nil
		}
		return m.openModels(msg), nil
	case modelSetMsg:
		if msg.err != nil {
			m.note("error", msg.err.Error())
		} else {
			// Un modelo puesto a mano sustituye al enrutador: su última elección ya no es la que responde.
			m.route = engine.Route{}
			m.say("info", m.w.modelSet(msg.model, msg.level))
		}
		return m, m.measure()
	case sessionsMsg:
		return m.openSessions(msg.list), nil
	case reviewMsg:
		return m.receiveReview(msg.Delivery)
	case reviewVerifiedMsg:
		return m.deliverReview(msg)
	case switchedMsg:
		switch {
		case msg.err != nil:
			m.note("error", msg.err.Error())
		case !msg.switched:
			m.say("warning", m.w.switchRefused)
		default:
			// La conversación pasa a ser la de la otra sesión: se pinta desde su historia.
			m.reset()
			m.loaded, m.options.Resumed = false, true
			return m, tea.Batch(m.loadCommands(), m.loadHistory(), m.measure())
		}
		return m, nil
	case reopenedMsg:
		if msg.err != nil {
			m.gone = msg.err
			return m, nil
		}
		// La sesión vuelve tal como la guarda Pi: se pinta de nuevo desde su historia.
		m.engine, m.gone, m.exited, m.reopening = msg.engine, nil, false, false
		m.reset()
		return m, tea.Batch(m.wait(), m.loadCommands(), m.loadHistory(), m.measure())
	case commandsMsg:
		if msg.err == nil {
			m.commands = msg.list
			m.refreshMenu()
		}
		return m, nil
	case freshMsg:
		switch {
		case msg.err != nil:
			m.note("error", msg.err.Error())
		case !msg.fresh:
			m.say("warning", m.w.newRefused)
		default:
			m.reset()
			return m, m.measure()
		}
		return m, nil
	case unqueuedMsg:
		if len(msg.texts) > 0 {
			restored := strings.Join(msg.texts, "\n")
			if rest := m.editor.Value(); rest != "" {
				restored += "\n" + rest
			}
			m.editor.SetValue(restored)
			m.sent = nil
		}
		if msg.err != nil && !m.closing && m.gone == nil {
			m.note("error", msg.err.Error())
		}
		return m, nil
	case orderMsg:
		if msg.err != nil && !m.closing && m.gone == nil {
			m.note("error", msg.err.Error())
		}
		return m, nil
	case tea.BlurMsg:
		m.unfocused = true
		return m, nil
	case tea.FocusMsg:
		m.unfocused, m.attention = false, false
		return m, nil
	case tea.MouseClickMsg:
		if msg.Button != tea.MouseLeft {
			return m, nil
		}
		return m.press(msg.X, msg.Y)
	case tea.MouseMotionMsg:
		return m.dragTo(msg.X, msg.Y)
	case tea.MouseReleaseMsg:
		return m.release(msg.X, msg.Y)
	case tea.MouseWheelMsg:
		step := map[tea.MouseButton]int{tea.MouseWheelUp: -1, tea.MouseWheelDown: 1}[msg.Button]
		// Sobre el carril la rueda es suya si tiene algo que desplazar.
		if step == 0 || m.railWheel(msg.X, step) {
			return m, nil
		}
		return m.wheel(step)
	case tea.PasteMsg:
		if over := m.top(); over != nil {
			over.paste(&m, msg.Content)
		} else if m.editing() {
			m.paste(msg.Content)
		}
		return m, nil
	case tea.KeyPressMsg:
		// Una tecla a medio arrastre abandona la selección.
		m.marking = nil
		next, cmd := m.key(msg)
		return next.(Model), cmd
	}
	return m, nil
}

func (m Model) key(key tea.KeyPressMsg) (tea.Model, tea.Cmd) {
	value := key.String()
	if m.gone != nil {
		if value == "r" && m.options.Reopen != nil && !m.reopening {
			m.reopening = true
			return m, m.reopen()
		}
		return m, tea.Quit
	}
	if value == "ctrl+c" {
		return m.leave()
	}
	if value == "ctrl+d" && m.editor.Value() == "" {
		return m.quit()
	}
	if m.closing {
		return m, nil
	}
	// La capa de arriba se queda con las teclas; sin capas son de la sesión.
	if over := m.top(); over != nil {
		return over.key(m, key)
	}
	if m.scrollKey(value) {
		return m, nil
	}
	if next, cmd, handled := m.sessionKey(value); handled {
		return next, cmd
	}
	if m.focus {
		return m.focusKey(value)
	}
	return m.editorKey(key)
}

// sessionKey atiende las teclas que valen en toda la sesión: el carril, el razonamiento, la
// salida de las herramientas y la vuelta del foco. Dice si la tecla era una de ellas.
func (m Model) sessionKey(value string) (Model, tea.Cmd, bool) {
	switch value {
	case "alt+k":
		return m.openPalette(), nil, true
	case "alt+t":
		next, cmd := m.toggleTasks(true)
		return next, cmd, true
	case "ctrl+f":
		// Se busca en la conversación: con una vista delante no hay conversación que marcar.
		if m.view() == nil {
			m.search, m.focus = &search{}, false
		}
		return m, nil, true
	case "f1":
		m.help, m.helpTop = true, 0
		return m, nil, true
	case "alt+p":
		if m.working() {
			m.note("warning", m.w.busyFirst)
			return m, nil, true
		}
		return m, func() tea.Msg {
			_, err := m.engine.Prompt("/permisos")
			return orderMsg{err}
		}, true
	case "ctrl+b":
		if m.width >= railFrom {
			m.railHidden = !m.railHidden
			if !m.railHidden {
				return m, m.measure(), true
			}
		}
		return m, nil, true
	// Las dos teclas de Pi para lo mismo: ver u ocultar el razonamiento y la salida de las herramientas.
	case "ctrl+t":
		m.hideThinking, m.style = !m.hideThinking, m.style+1
		m.scroll = min(m.scroll, m.maxScroll())
		if save, hide := m.options.SaveHideThinking, m.hideThinking; save != nil {
			return m, func() tea.Msg { save(hide); return nil }, true
		}
		return m, nil, true
	case "ctrl+o":
		m.unfolded, m.style = !m.unfolded, m.style+1
		m.scroll = min(m.scroll, m.maxScroll())
		return m, nil, true
	case "tab":
		// Con una lista abierta bajo el editor, tab es suyo: completa lo elegido.
		if m.menu != nil && !m.focus && !m.changes {
			return m, nil, false
		}
		// El foco da la vuelta: editor, recibos, cambios y otra vez el editor.
		switch last := m.stops(); {
		case m.changes:
			m.changes = false
		case m.focus && len(m.rail.changes) > 0:
			next, cmd := m.openChanges()
			return next, cmd, true
		case m.focus:
			m.focus = false
		case len(last) > 0:
			m.focus, m.selected = true, last[len(last)-1]
			m.reveal()
		case len(m.rail.changes) > 0:
			next, cmd := m.openChanges()
			return next, cmd, true
		}
		return m, nil, true
	}
	return m, nil, false
}

// stops son los bloques por los que pasa el foco, en orden: las respuestas y los recibos que se
// ven (de una racha plegada, solo el primero).
func (m Model) stops() []int {
	var list []int
	m.walk(func(index, _, _ int) {
		switch e := &m.entries[index]; {
		case e.kind == toolEntry, e.kind == textEntry && strings.TrimSpace(e.text) != "":
			list = append(list, index)
		}
	})
	return list
}

// anchored es el bloque que lleva el foco de verdad: el elegido o, si quedó dentro de una racha
// que se plegó, el primer recibo de esa racha, que es lo que se ve de ella.
func (m Model) anchored() int {
	chosen := m.selected
	for position, index := range m.stops() {
		if index > m.selected && position > 0 {
			break
		}
		chosen = index
	}
	return chosen
}

// focusKey mueve el foco entre bloques, copia el elegido y despliega un recibo.
func (m Model) focusKey(value string) (tea.Model, tea.Cmd) {
	list := m.stops()
	if len(list) == 0 {
		m.focus = false
		return m, nil
	}
	m.selected = m.anchored()
	at := 0
	for position, index := range list {
		if index == m.selected {
			at = position
		}
	}
	switch value {
	case "esc":
		m.focus = false
		return m, nil
	case "j", "down":
		at = min(at+1, len(list)-1)
	case "k", "up":
		at = max(at-1, 0)
	case "g":
		at = 0
	case "G":
		at = len(list) - 1
	case "?":
		m.help, m.helpTop = true, 0
		return m, nil
	case "[":
		m.jumpTurn(-1)
		return m, nil
	case "]":
		m.jumpTurn(1)
		return m, nil
	case "y":
		return m.yank(m.copyable(m.selected), m.w.nothingToCopy)
	case "c":
		return m.yank(strings.Join(codeBlocks(m.entries[m.selected].text), "\n\n"), m.w.noCode)
	case "enter":
		if m.entries[m.selected].kind != toolEntry {
			return m, nil
		}
		// Una racha plegada se abre; un recibo suelto enseña o guarda su salida.
		if !m.spreadRun(m.selected) {
			chosen := &m.entries[m.selected]
			chosen.open = !chosen.open
			chosen.rev++
		}
		m.reveal()
		return m, nil
	case "left", "h":
		head, folded := m.foldRun(m.selected)
		if !folded {
			return m, nil
		}
		m.selected = head
		m.reveal()
		return m, nil
	default:
		return m, nil
	}
	m.selected = list[at]
	m.reveal()
	return m, nil
}

// room es el alto que le queda a la conversación con la entrada debajo.
func (m Model) room() int {
	height := m.height
	if height <= 0 {
		height = 24
	}
	foot, _ := m.foot(m.total(), height)
	return max(0, height-2-len(foot))
}

// scrollKey atiende las teclas que desplazan la conversación y dice si la tecla era una de ellas.
func (m *Model) scrollKey(value string) bool {
	switch value {
	case "pgup":
		m.scrollBy(max(1, m.room()/2))
	case "pgdown":
		m.scrollBy(-max(1, m.room()/2))
	// Para teclados sin re pág: las flechas solas son del editor.
	case "shift+up", "alt+up":
		m.scrollBy(wheelLines)
	case "shift+down", "alt+down":
		m.scrollBy(-wheelLines)
	case "end":
		m.scroll = 0
	case "home":
		m.scroll = m.maxScroll()
	case "ctrl+up":
		m.jumpTurn(-1)
	case "ctrl+down":
		m.jumpTurn(1)
	default:
		return false
	}
	return true
}

// scrollBy sube (o baja, en negativo) la conversación esas líneas, sin pasar de sus extremos.
func (m *Model) scrollBy(lines int) {
	m.scroll = max(0, min(m.scroll+lines, m.maxScroll()))
}

// wheel atiende un paso de rueda, hacia arriba (-1) o hacia abajo (1), en lo que haya a la vista:
// la capa de arriba o, sin capas, la conversación.
func (m Model) wheel(step int) (Model, tea.Cmd) {
	if m.gone != nil || m.closing {
		return m, nil
	}
	if over := m.top(); over != nil {
		return over.wheel(m, step)
	}
	m.scrollBy(-step * wheelLines)
	return m, nil
}

func (m Model) maxScroll() int {
	lines := len(m.body(m.total()).lines)
	// Una pregunta cede sitio a quien sube a leer: el tope se mide con ese sitio.
	m.scroll = 1
	most := max(0, lines-m.room())
	// Si con eso ya cabe todo, un paso basta para enseñar lo que la pregunta tapaba.
	if m.scroll = 0; most == 0 && lines > m.room() {
		return 1
	}
	return most
}

// reveal mueve la vista lo justo para que el recibo elegido se vea entero, si cabe.
func (m *Model) reveal() {
	body := m.body(m.total())
	start, size := body.starts[m.selected], body.sizes[m.selected]
	room := m.room()
	top := len(body.lines) - room - m.scroll
	switch {
	case start < top:
		top = start
	case start+size > top+room:
		top = min(start, start+size-room)
	default:
		return
	}
	m.scroll = min(max(0, len(body.lines)-room-top), m.maxScroll())
}

// leave atiende ctrl+c, que no sale a la primera: con algo escrito lo guarda en el historial y
// vacía la entrada; sin nada, avisa, y solo otro ctrl+c antes de que caduque el aviso sale.
func (m Model) leave() (tea.Model, tea.Cmd) {
	if m.closing || m.exited {
		return m.quit()
	}
	if draft := strings.TrimSpace(m.editor.Value()); draft != "" {
		if last := len(m.history) - 1; last < 0 || m.history[last] != draft {
			m.history = append(m.history, draft)
		}
		m.recall, m.draft = len(m.history), ""
		m.editor.Reset()
		m.menu, m.dismissed = nil, "\x00"
		m.say("info", m.w.draftKept)
		return m, nil
	}
	if !m.armed.IsZero() && m.now().Sub(m.armed) < leaveWithin {
		return m.quit()
	}
	m.armed = m.now()
	m.sayFor("warning", m.w.leaveAgain, leaveWithin)
	return m, nil
}

// quit cierra el motor y espera su salida: la interfaz no se va dejando a Pi detrás.
func (m Model) quit() (tea.Model, tea.Cmd) {
	if m.exited {
		return m, tea.Quit
	}
	if m.closing {
		return m, nil
	}
	m.closing = true
	session := m.engine
	return m, func() tea.Msg { return orderMsg{session.Close()} }
}

func (m *Model) rest() {
	m.phase, m.stopping = idle, false
}

func (m *Model) note(level, text string) {
	m.entries = append(m.entries, entry{kind: noteEntry, level: level, text: text})
}

// closeTurn deja la línea que cierra el turno en marcha. El contexto llega con la medida que
// se pide al asentarse.
func (m *Model) closeTurn() {
	used := 0
	for _, e := range m.entries[min(m.turnAt, len(m.entries)):] {
		if e.kind == toolEntry {
			used++
		}
	}
	m.entries = append(m.entries, entry{kind: closeEntry, took: int(m.now().Sub(m.since).Seconds()), used: used, context: -1, pending: true})
}

// closeWith anota en el cierre del último turno el contexto recién medido.
func (m *Model) closeWith(percent float64) {
	last := len(m.entries) - 1
	if last < 0 || m.entries[last].kind != closeEntry || !m.entries[last].pending {
		return
	}
	closed := &m.entries[last]
	closed.pending = false
	if percent >= 0 {
		closed.context = int(percent + 0.5)
	}
	closed.rev++
}

// piece devuelve la entrada del bloque en curso, creándola si es el primer trozo.
func (m *Model) piece(kind entryKind, block int) *entry {
	for i := len(m.entries) - 1; i >= 0; i-- {
		e := &m.entries[i]
		if e.kind == userEntry {
			break
		}
		if (e.kind == textEntry || e.kind == thinkingEntry) && e.message == m.message && e.block == block {
			e.kind = kind
			e.rev++
			return e
		}
	}
	m.entries = append(m.entries, entry{kind: kind, message: m.message, block: block})
	return &m.entries[len(m.entries)-1]
}

func (m Model) apply(event engine.Event) (Model, tea.Cmd) {
	switch e := event.(type) {
	case engine.UserMessage:
		// El encargo propio ya está en pantalla; lo que llega de la cola entra ahora, tal como se escribió.
		if m.echo > 0 {
			m.echo--
			break
		}
		text := e.Text
		if len(m.sent) > 0 {
			text, m.sent = m.sent[0], m.sent[1:]
		}
		m.entries = append(m.entries, entry{kind: userEntry, text: text})
	case engine.Route:
		m.route = e
	case engine.Queue:
		m.queue = append(append([]string{}, e.Steering...), e.FollowUp...)
	case engine.TextDelta:
		m.piece(textEntry, e.Block).text += e.Text
		if m.working() {
			m.phase = writing
		}
	case engine.ThinkingDelta:
		m.piece(thinkingEntry, e.Block).text += e.Text
	case engine.MessageDone:
		// El contenido definitivo manda sobre lo acumulado; un bloque vacío no deja hueco.
		for _, block := range e.Blocks {
			kind := textEntry
			if block.Thinking {
				kind = thinkingEntry
			}
			if strings.TrimSpace(block.Text) != "" {
				m.piece(kind, block.Index).text = block.Text
			}
		}
		m.message++
		m.turnFailed = e.Stop == "error"
		if e.Stop == "error" {
			reason := e.Error
			if reason == "" {
				reason = m.w.failed
			}
			m.note("error", reason)
			if noCredentials.MatchString(reason) {
				m.note("warning", m.w.logIn)
			}
		}
		if m.working() {
			m.phase = thinking
		}
	case engine.Retrying:
		// El fallo que se reintenta ya está dicho: su aviso de error cede el sitio.
		said := m.w.retry(e.Attempt, e.Max, m.w.seconds(int(e.Delay.Seconds()+0.5)), e.Error)
		if last := len(m.entries) - 1; last >= 0 && m.entries[last].kind == noteEntry && m.entries[last].level == "error" && m.entries[last].text == e.Error {
			m.entries[last].level, m.entries[last].text = "info", said
			m.entries[last].rev++
		} else {
			m.note("info", said)
		}
		if m.working() {
			m.phase = retrying
		}
	case engine.Retried:
		if !e.Success {
			m.note("error", m.w.exhausted(e.Error))
		}
	case engine.Compacting:
		m.compacting = true
	case engine.Compacted:
		m.compacting = false
		switch {
		case e.Error != "":
			m.note("error", m.w.compactFailed(e.Error))
		case e.Aborted:
			m.note("info", m.w.compactAborted)
		default:
			m.note("info", m.w.compacted(thousands(e.Before), thousands(e.After)))
		}
		return m, m.measure()
	case engine.ToolStarted:
		m.tools[e.ID] = len(m.entries)
		m.entries = append(m.entries, entry{kind: toolEntry, id: e.ID, tool: e.Name, args: e.Args, began: m.now()})
		if m.working() {
			m.phase, m.activity = running, activityOf(e.Name, e.Args)
		}
	case engine.ToolFinished:
		index, known := m.tools[e.ID]
		if !known {
			index = len(m.entries)
			m.entries = append(m.entries, entry{kind: toolEntry, id: e.ID, tool: e.Name})
		}
		delete(m.tools, e.ID)
		receipt := &m.entries[index]
		receipt.done, receipt.failed, receipt.ran, receipt.output, receipt.details = true, e.Failed, e.Ran, e.Output, e.Details
		if !receipt.began.IsZero() {
			receipt.lasted = m.now().Sub(receipt.began)
		}
		if !m.replaying {
			receipt.ended = m.now()
			m.animate(settleFor)
		}
		receipt.rev++
		if m.working() {
			m.phase = thinking
		}
		// Una pregunta que era de esta herramienta ya no espera respuesta, y la herramienta puede
		// haber tocado el árbol o el documento de trabajo.
		next, closed := m.dismiss(e.ID)
		return next, tea.Batch(closed, next.measure())
	case engine.Question:
		m.open(e)
		return m, m.alert(m.w.alertAsks(oneLine(e.Title)))
	case engine.Notice:
		m.note(e.Level, e.Text)
	case engine.Status:
		if e.Text == "" {
			delete(m.status, e.Key)
		} else {
			m.status[e.Key] = e.Text
		}
	case engine.Settled:
		switch {
		case e.Aborted:
			m.note("info", m.w.interrupted)
		case m.working() && !m.turnFailed:
			m.closeTurn()
		}
		m.rest()
		m.echo = 0
		// Quien interrumpe está mirando: no hay de qué avisarle.
		var told tea.Cmd
		if !e.Aborted && m.unfocused {
			m.attention = true
			told = m.alert(m.w.alertDone)
		}
		return m, tea.Batch(told, m.measure())
	case engine.Exited:
		m.rest()
		m.asks, m.compacting, m.queue = nil, false, nil
		// Pi se cierra solo para relevar a Claude: no es una caída, la interfaz cede la terminal.
		if m.options.Handoff != nil && !m.closing {
			if summary, ok := m.options.Handoff(); ok {
				m.handoff, m.closing = summary, true
				break
			}
		}
		if e.Err != nil && !m.closing {
			m.gone = e.Err
		}
	}
	return m, nil
}

// thousands abrevia una cuenta de tokens: 150000 es «150k».
func thousands(count int) string {
	if count < 1000 {
		return fmt.Sprint(count)
	}
	return fmt.Sprintf("%dk", count/1000)
}

// Handoff devuelve el resumen del relevo a Claude con el que terminó la sesión, o nada.
func (m Model) Handoff() string { return m.handoff }

// tooSmall dice si la terminal no da para pintar la sesión.
func (m Model) tooSmall() bool {
	return m.width > 0 && (m.width < smallestWidth || (m.height > 0 && m.height < smallestHeight))
}

// place es lo que la cabecera dice del sitio: el proyecto y, si la extensión la cuenta, la rama.
func (m Model) place() string {
	place := termtext.Clean(filepath.Base(m.options.Project))
	if branch := strings.TrimSpace(strings.TrimPrefix(m.status["nein-branch"], "rama ")); branch != "" {
		place += " · " + branch
	} else if m.options.Channel != "" {
		place += " · " + m.options.Channel
	}
	return place
}

func (m Model) View() tea.View {
	view := tea.NewView(m.screen())
	view.AltScreen = true
	// La pestaña dice el estado, y la terminal avisa de si la interfaz tiene el foco.
	view.WindowTitle, view.ReportFocus = m.title(), true
	// En pantalla alterna la terminal no desplaza nada por sí misma: la rueda llega como evento.
	if !m.options.NoMouse {
		view.MouseMode = tea.MouseModeCellMotion
	}
	// El cursor de la terminal se coloca donde lo deja el editor, dentro de la pantalla.
	if cursor := m.editor.Cursor(); cursor != nil && m.editing() && !m.tooSmall() {
		height := m.height
		if height <= 0 {
			height = 24
		}
		foot, offset := m.foot(m.total(), height)
		editor := m.editor
		editor.SetWidth(m.total())
		cursor = editor.Cursor()
		cursor.X += 2
		cursor.Y += max(0, height-len(foot)) + offset
		view.Cursor = cursor
	}
	if m.p.Color {
		view.BackgroundColor = color.RGBA{R: 0x0B, G: 0x0B, B: 0x0B, A: 0xFF}
	}
	return view
}
