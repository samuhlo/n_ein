package reviewer

// =============================================================================
// [UI] MODELO DE LA TUI
// Estado de la navegación (vista, cursor, plegados, saltos) y las decisiones
// del usuario. Lo que se guarda pasa por el cliente; cada respuesta trae la
// vista entera, así marcas y contadores no se recalculan aquí.
// =============================================================================

import (
	"errors"
	"fmt"
	"image/color"
	"strings"
	"time"
	"unicode/utf8"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
	"n_ein/internal/termtext"
)

const (
	pollEvery   = 3 * time.Second
	reasonLimit = 500
	maxWidth    = 160
	textWidth   = 100
	// Lo que desplaza un paso de rueda, como en `nein tui`.
	wheelLines = 3
)

type input struct {
	finding string
	thread  string
	text    string
}

// position es un sitio al que `ctrl+o` vuelve: la vista, el elemento y la revisión que se veía.
type position struct {
	tab int
	key string
	run string
}

type pageCache struct {
	entries map[int]cachedPage
}

type cachedPage struct {
	gen   int
	width int
	page  page
}

type Model struct {
	client       Client
	session      string
	run          string
	view         View
	loaded       bool
	loadError    string
	busy         bool
	w            words
	p            brand.Painter
	tab          int
	cursor       [4]int
	scroll       [4]int
	expanded     map[string]bool
	openResolved bool
	folds        map[int]bool
	citeNext     map[string]int
	drafts       map[string]string
	input        *input
	searching    bool
	filter       string
	help         bool
	message      string
	messageError bool
	stack        []position
	restore      *position
	width        int
	height       int
	gen          int
	cache        *pageCache
	apply        Applier
	confirm      string
	reviewAsk    bool
	notify       Notifier
	packageRoot  string
	job          *reviewJob
	progress     *Progress
	now          func() time.Time
	// noMouse deja el ratón a la terminal: la rueda no desplaza, pero se selecciona texto sin más.
	noMouse bool
}

// Applier entrega la selección al agente que pidió la revisión; nil fuera de Herdr.
type Applier interface {
	Check() (string, error)
	Send(phrase string) (string, error)
}

func New(client Client, session string, painter brand.Painter) Model {
	return Model{
		client: client, session: session, p: painter, w: spanish, tab: tabFindings,
		expanded: map[string]bool{}, folds: map[int]bool{}, citeNext: map[string]int{}, drafts: map[string]string{},
		cache: &pageCache{entries: map[int]cachedPage{}}, now: time.Now,
	}
}

// ----------------------------------------------------------------------------
// MENSAJES Y ÓRDENES
// ----------------------------------------------------------------------------

type loadedMsg struct {
	view       View
	err        error
	keep       bool
	note       string
	clearDraft string
}

type versionMsg struct {
	version string
	err     error
}

type tickMsg time.Time

type checkedMsg struct {
	target string
	err    error
}

type appliedMsg struct {
	agent string
	err   error
}

type progressMsg struct {
	progress Progress
	err      error
}

type foundMsg struct {
	found Found
	err   error
}

type reviewDoneMsg struct {
	err error
}

type editorMsg struct {
	err  error
	warn string
}

func poll() tea.Cmd {
	return tea.Tick(pollEvery, func(at time.Time) tea.Msg { return tickMsg(at) })
}

func (m Model) load(run string, keep bool) tea.Cmd {
	client, session := m.client, m.session
	return func() tea.Msg {
		view, err := client.View(session, run)
		return loadedMsg{view: view, err: err, keep: keep}
	}
}

func (m Model) rate(f Finding, verdict, reason, note string) tea.Cmd {
	client := m.client
	return func() tea.Msg {
		view, err := client.Rate(f.ID, verdict, reason)
		return loadedMsg{view: view, err: err, keep: true, note: note, clearDraft: f.Thread}
	}
}

func (m Model) pick(f Finding, selected bool) tea.Cmd {
	client := m.client
	return func() tea.Msg {
		view, err := client.Select(f.ID, selected)
		return loadedMsg{view: view, err: err, keep: true}
	}
}

func (m Model) Init() tea.Cmd {
	return tea.Batch(m.load(m.run, false), poll())
}

// ----------------------------------------------------------------------------
// PÁGINAS, CURSOR Y DESPLAZAMIENTO
// ----------------------------------------------------------------------------

func (m Model) total() int {
	if m.width <= 0 {
		return 96
	}
	return max(40, min(m.width-1, maxWidth))
}

func (m Model) pageWidth(tab int) int {
	if tab == tabChanges {
		return m.total() - 2
	}
	return min(m.total(), textWidth) - 2
}

func (m Model) page(tab int) page {
	width := m.pageWidth(tab)
	if cached, ok := m.cache.entries[tab]; ok && cached.gen == m.gen && cached.width == width {
		return cached.page
	}
	var built page
	switch tab {
	case tabTour:
		built = m.tourPage(width)
	case tabFindings:
		built = m.findingsPage(width)
	case tabChanges:
		built = m.changesPage(width)
	case tabChain:
		built = m.chainPage(width)
	}
	// Las líneas en blanco del final no son texto por leer: sin ellas el desplazamiento acaba en la última línea.
	for len(built.lines) > 0 && built.lines[len(built.lines)-1] == "" {
		built.lines = built.lines[:len(built.lines)-1]
	}
	m.cache.entries[tab] = cachedPage{gen: m.gen, width: width, page: built}
	return built
}

func (m Model) contentHeight(header, footer int) int {
	if m.height <= 0 {
		return 30
	}
	return max(3, m.height-header-footer)
}

func (m Model) room() int {
	return m.contentHeight(len(m.headerLines(m.total())), 3)
}

func (m Model) current() (item, bool) {
	pg := m.page(m.tab)
	index := m.cursor[m.tab]
	if index < 0 || index >= len(pg.items) {
		return item{}, false
	}
	return pg.items[index], true
}

func (m Model) currentFinding() (Finding, bool) {
	it, ok := m.current()
	if !ok || it.finding < 0 {
		return Finding{}, false
	}
	return m.view.Findings[it.finding], true
}

func (m Model) maxScroll() int {
	return max(0, len(m.page(m.tab).lines)-m.room())
}

// ensureVisible trae a la ventana el elemento enfocado. Uno que cabe se enseña entero; uno más
// alto que la ventana solo se trae si no se ve nada de él, para poder leerlo por dentro.
func (m *Model) ensureVisible() {
	pg := m.page(m.tab)
	room, top := m.room(), m.scroll[m.tab]
	if len(pg.items) == 0 {
		m.cursor[m.tab] = 0
	} else {
		m.cursor[m.tab] = max(0, min(m.cursor[m.tab], len(pg.items)-1))
		it := pg.items[m.cursor[m.tab]]
		bottom := min(it.line+max(1, it.height), len(pg.lines))
		switch {
		case bottom-it.line > room:
			if it.line >= top+room || bottom <= top {
				top = it.line
			}
		case it.line < top:
			top = it.line
		case bottom > top+room:
			top = bottom - room
		}
	}
	m.scroll[m.tab] = max(0, min(top, m.maxScroll()))
}

// scrollBy desplaza la página sin pasar de sus extremos. Si el elemento enfocado sale de la
// ventana, el cursor pasa al primero que se ve en el sentido del desplazamiento.
func (m *Model) scrollBy(lines int) {
	pg := m.page(m.tab)
	room := m.room()
	top := max(0, min(m.scroll[m.tab]+lines, m.maxScroll()))
	m.scroll[m.tab] = top
	seen := func(it item) bool { return it.line < top+room && it.line+max(1, it.height) > top }
	// BLINDAJE -> Las teclas valoran y marcan el elemento enfocado: no puede quedar fuera de lo que se ve.
	if it, ok := m.current(); !ok || seen(it) {
		return
	}
	first, last := -1, -1
	for index, it := range pg.items {
		if seen(it) {
			if first < 0 {
				first = index
			}
			last = index
		}
	}
	switch {
	case first < 0:
	case lines > 0:
		// Bajando se prefiere el primero que empieza dentro de la ventana al que asoma cortado por arriba.
		if pg.items[first].line < top && first < last {
			first++
		}
		m.cursor[m.tab] = first
	default:
		if it := pg.items[last]; it.line+max(1, it.height) > top+room && first < last {
			last--
		}
		m.cursor[m.tab] = last
	}
}

// inside desplaza media ventana lo que el cursor no alcanza y dice si lo hizo: el resto de un
// elemento que no se ve entero, y lo que la página tiene antes del primero y tras el último.
func (m *Model) inside(down bool) bool {
	pg := m.page(m.tab)
	room, top := m.room(), m.scroll[m.tab]
	half := max(1, room/2)
	it, ok := m.current()
	if !ok {
		if down {
			m.scrollBy(half)
		} else {
			m.scrollBy(-half)
		}
		return true
	}
	// Un elemento no llega más allá del final de la página, aunque contase líneas en blanco ya recortadas.
	bottom := min(it.line+max(1, it.height), len(pg.lines))
	last := m.cursor[m.tab] == len(pg.items)-1
	switch {
	case down && bottom > top+room:
		m.scroll[m.tab] = min(top+half, bottom-room)
	case down && last && top < m.maxScroll():
		m.scroll[m.tab] = min(top+half, m.maxScroll())
	case !down && it.line < top:
		m.scroll[m.tab] = max(it.line, top-half)
	case !down && m.cursor[m.tab] == 0 && top > 0:
		m.scroll[m.tab] = max(0, top-half)
	default:
		return false
	}
	return true
}

func (m *Model) focus(key string) bool {
	for index, it := range m.page(m.tab).items {
		if it.key == key {
			m.cursor[m.tab] = index
			m.ensureVisible()
			return true
		}
	}
	return false
}

func (m *Model) invalidate() {
	m.gen++
}

func (m *Model) say(message string, isError bool) {
	m.message, m.messageError = message, isError
}

// applyView pone una vista nueva conservando, si se pide, dónde estaba el cursor en cada pestaña.
func (m *Model) applyView(view View, keep bool) {
	keys := map[int]string{}
	if keep && m.loaded {
		for _, tab := range m.tabs() {
			pg := m.page(tab)
			if index := m.cursor[tab]; index >= 0 && index < len(pg.items) {
				keys[tab] = pg.items[index].key
			}
		}
	}
	first := !m.loaded
	m.view, m.loaded, m.loadError = view, true, ""
	m.w = wordsFor(view.Lang)
	m.invalidate()
	if !keep {
		m.folds = map[int]bool{}
		m.cursor, m.scroll = [4]int{}, [4]int{}
	}
	if first && len(view.Findings) == 0 {
		m.tab = tabTour
	}
	if m.tab == tabChain && view.Chain == nil {
		m.tab = tabFindings
	}
	saved := m.tab
	for tab, key := range keys {
		m.tab = tab
		if !m.focus(key) {
			m.ensureVisible()
		}
	}
	m.tab = saved
	if m.restore != nil {
		m.tab = m.restore.tab
		m.focus(m.restore.key)
		m.restore = nil
	}
	m.ensureVisible()
}

// move pasa al elemento siguiente o anterior, después de enseñar lo que quedaba por ver en ese
// sentido: con j y k solos se recorre la página entera.
func (m *Model) move(delta int) {
	if m.inside(delta > 0) {
		return
	}
	before := m.cursor[m.tab]
	next := max(0, min(before+delta, len(m.page(m.tab).items)-1))
	// En un extremo no hay adónde ir: la página se queda donde la dejó el desplazamiento.
	if next == before {
		return
	}
	m.cursor[m.tab] = next
	m.ensureVisible()
	// Al llegar a un elemento más alto que la ventana se empieza por su primera línea.
	if it, ok := m.current(); ok && it.height > m.room() {
		m.scroll[m.tab] = min(it.line, m.maxScroll())
	}
}

// halfPage baja (o sube) media pantalla: dentro de un elemento alto desplaza, si no salta de elemento.
func (m *Model) halfPage(down bool) {
	if m.inside(down) {
		return
	}
	pg := m.page(m.tab)
	it, _ := m.current()
	half := max(1, m.room()/2)
	index := m.cursor[m.tab]
	for {
		next := index + 1
		if !down {
			next = index - 1
		}
		if next < 0 || next >= len(pg.items) {
			break
		}
		index = next
		if (down && pg.items[index].line >= it.line+half) || (!down && pg.items[index].line <= it.line-half) {
			break
		}
	}
	m.cursor[m.tab] = index
	m.ensureVisible()
}

// modal dice si hay una pregunta, un texto a medias o la ayuda delante: el ratón no los contesta.
func (m Model) modal() bool {
	return !m.loaded || m.input != nil || m.reviewAsk || m.confirm != "" || m.searching || m.help
}

// click enfoca el elemento de la línea pulsada, o abre la vista pulsada en la tira de vistas.
func (m *Model) click(x, y int) {
	header := len(m.headerLines(m.total()))
	if y == header-tabStripFromEnd {
		at := 2
		for _, tab := range m.tabs() {
			width := ansi.StringWidth(m.tabLabel(tab))
			if x >= at && x < at+width {
				if tab != m.tab {
					m.tab = tab
					m.filter, m.searching = "", false
					m.invalidate()
					m.ensureVisible()
				}
				return
			}
			at += width + len(tabGap)
		}
		return
	}
	line := y - header + m.scroll[m.tab]
	if y < header || y >= header+m.room() {
		return
	}
	for index, it := range m.page(m.tab).items {
		if line >= it.line && line < it.line+max(1, it.height) {
			m.cursor[m.tab] = index
			return
		}
	}
}

func (m *Model) switchTab(delta int) {
	tabs := m.tabs()
	at := 0
	for i, tab := range tabs {
		if tab == m.tab {
			at = i
		}
	}
	m.tab = tabs[(at+delta+len(tabs))%len(tabs)]
	m.filter, m.searching = "", false
	m.invalidate()
	m.ensureVisible()
}

func (m *Model) push() {
	if it, ok := m.current(); ok {
		m.stack = append(m.stack, position{tab: m.tab, key: it.key, run: m.run})
	}
}

// jumpRow lleva el cursor a una fila del diff, abriendo su archivo.
func (m *Model) jumpRow(file, row int) {
	m.push()
	m.tab, m.filter = tabChanges, ""
	m.folds[file] = true
	m.invalidate()
	m.focus(fmt.Sprintf("row:%d:%d", file, row))
}

func (m *Model) jumpFinding(number int) {
	for _, f := range m.view.Findings {
		if f.Number == number {
			m.push()
			m.tab, m.filter = tabFindings, ""
			if f.Group == "resolved" {
				m.openResolved = true
			}
			m.invalidate()
			m.focus("f:" + f.Thread)
			return
		}
	}
}

// ----------------------------------------------------------------------------
// ACTUALIZACIÓN
// ----------------------------------------------------------------------------

func (m Model) Update(message tea.Msg) (tea.Model, tea.Cmd) {
	switch msg := message.(type) {
	case tea.WindowSizeMsg:
		m.width, m.height = msg.Width, msg.Height
		m.invalidate()
		if m.loaded {
			m.ensureVisible()
		}
		return m, nil
	case loadedMsg:
		m.busy = false
		if msg.err != nil {
			if !m.loaded {
				m.loadError = msg.err.Error()
			} else {
				m.say(msg.err.Error(), true)
			}
			return m, nil
		}
		if msg.clearDraft != "" {
			delete(m.drafts, msg.clearDraft)
		}
		m.applyView(msg.view, msg.keep)
		if msg.note != "" {
			m.say(msg.note, false)
		}
		return m, nil
	case tickMsg:
		if m.busy || !m.loaded {
			return m, poll()
		}
		client, session := m.client, m.session
		cmds := []tea.Cmd{poll(), func() tea.Msg {
			version, err := client.Version(session)
			return versionMsg{version: version, err: err}
		}}
		if latest := m.view.Latest; latest != nil && latest.Status == "running" {
			cmds = append(cmds, func() tea.Msg {
				progress, err := client.Progress(latest.ID)
				return progressMsg{progress: progress, err: err}
			})
		}
		return m, tea.Batch(cmds...)
	case progressMsg:
		if msg.err == nil {
			m.progress = &msg.progress
		}
		return m, nil
	case foundMsg:
		switch {
		case msg.err != nil:
			m.say(msg.err.Error(), true)
		case msg.found.Session == nil || *msg.found.Session != m.session:
			m.say(m.w.otherBranch(msg.found.Name), false)
		default:
			m.reviewAsk = true
		}
		return m, nil
	case reviewDoneMsg:
		branch := m.view.Session.Branch
		m.job = nil
		if msg.err != nil {
			m.say(m.w.reviewFailed(msg.err.Error()), true)
		} else {
			m.say(m.w.reviewDone, false)
		}
		m.busy = true
		cmds := []tea.Cmd{m.load(m.run, true)}
		if notify := m.notify; notify != nil {
			title := m.w.reviewDone
			if msg.err != nil {
				title = m.w.reviewFailed("")
			}
			// El aviso llama a herdr: fuera de Update, para no congelar la pantalla.
			cmds = append(cmds, func() tea.Msg {
				_ = notify.Notify(title, branch)
				return nil
			})
		}
		return m, tea.Batch(cmds...)
	case editorMsg:
		switch {
		case msg.err != nil:
			m.say(m.w.editorFailed(msg.err.Error()), true)
		case msg.warn != "":
			m.say(msg.warn, false)
		}
		return m, nil
	case versionMsg:
		// La versión cuenta revisiones y decisiones; una vista histórica también la sigue.
		if msg.err == nil && msg.version != m.view.Version && !m.busy {
			m.busy = true
			return m, m.load(m.run, true)
		}
		return m, nil
	case checkedMsg:
		if msg.err != nil {
			m.say(m.applyFailure(msg.err)+" · "+m.w.copied(m.phrase()), true)
			return m, tea.SetClipboard(m.phrase())
		}
		m.confirm = msg.target
		return m, nil
	case appliedMsg:
		if msg.err != nil {
			m.say(m.applyFailure(msg.err)+" · "+m.w.copied(m.phrase()), true)
			return m, tea.SetClipboard(m.phrase())
		}
		m.say(m.w.sent(msg.agent, m.phrase()), false)
		return m, nil
	case tea.PasteMsg:
		if m.input != nil {
			m.input.text = limitRunes(m.input.text+strings.ReplaceAll(termtext.Clean(msg.Content), "\n", " "), reasonLimit)
		}
		return m, nil
	case tea.MouseWheelMsg:
		if m.modal() {
			return m, nil
		}
		switch msg.Button {
		case tea.MouseWheelUp:
			m.scrollBy(-wheelLines)
		case tea.MouseWheelDown:
			m.scrollBy(wheelLines)
		}
		return m, nil
	case tea.MouseClickMsg:
		if msg.Button == tea.MouseLeft && !m.modal() {
			m.click(msg.X, msg.Y)
		}
		return m, nil
	case tea.KeyPressMsg:
		return m.key(msg)
	}
	return m, nil
}

func limitRunes(text string, limit int) string {
	if utf8.RuneCountInString(text) <= limit {
		return text
	}
	return string([]rune(text)[:limit])
}

func dropLast(text string) string {
	if text == "" {
		return text
	}
	_, size := utf8.DecodeLastRuneInString(text)
	return text[:len(text)-size]
}

func (m Model) key(key tea.KeyPressMsg) (tea.Model, tea.Cmd) {
	value := key.String()
	if value == "ctrl+c" {
		return m, tea.Quit
	}
	if !m.loaded {
		if value == "q" || value == "esc" {
			return m, tea.Quit
		}
		return m, nil
	}
	if m.input != nil {
		return m.editReason(key, value)
	}
	if m.reviewAsk {
		m.reviewAsk = false
		if value != "s" && value != "y" && value != "enter" {
			m.say(m.w.cancelled, false)
			return m, nil
		}
		job, err := startReview(m.packageRoot, m.view.Session.Repo)
		if err != nil {
			m.say(m.w.reviewFailed(err.Error()), true)
			return m, nil
		}
		m.job = job
		m.say(m.w.reviewStarted, false)
		return m, func() tea.Msg { return reviewDoneMsg{err: job.result()} }
	}
	if m.confirm != "" {
		switch value {
		case "s", "y", "enter":
			m.confirm = ""
			apply, phrase := m.apply, m.phrase()
			return m, func() tea.Msg {
				agent, err := apply.Send(phrase)
				return appliedMsg{agent: agent, err: err}
			}
		case "n", "esc", "q":
			m.confirm = ""
			m.say(m.w.cancelled, false)
		}
		return m, nil
	}
	if m.searching {
		switch value {
		case "esc":
			m.searching, m.filter = false, ""
		case "enter":
			m.searching = false
		case "backspace":
			m.filter = dropLast(m.filter)
		default:
			if key.Text != "" {
				m.filter += termtext.Clean(key.Text)
			}
		}
		m.cursor[m.tab] = 0
		m.invalidate()
		m.ensureVisible()
		return m, nil
	}
	if m.help {
		if value == "esc" || value == "?" || value == "q" {
			m.help = false
		}
		return m, nil
	}
	m.message = ""
	switch value {
	case "q":
		return m, tea.Quit
	case "?":
		m.help = true
	case "tab":
		m.switchTab(1)
	case "shift+tab":
		m.switchTab(-1)
	case "j", "down":
		m.move(1)
	case "k", "up":
		m.move(-1)
	case "g", "home":
		m.cursor[m.tab] = 0
		m.scroll[m.tab] = 0
		m.ensureVisible()
	case "G", "shift+g", "end":
		m.cursor[m.tab] = len(m.page(m.tab).items) - 1
		m.scroll[m.tab] = m.maxScroll()
		m.ensureVisible()
	case "shift+down", "alt+down":
		m.scrollBy(wheelLines)
	case "shift+up", "alt+up":
		m.scrollBy(-wheelLines)
	case "ctrl+d", "pgdown":
		m.halfPage(true)
	case "ctrl+u", "pgup":
		m.halfPage(false)
	case "/", "f":
		m.searching, m.filter = true, ""
		m.invalidate()
	case "esc":
		switch {
		case m.filter != "":
			m.filter = ""
			m.invalidate()
			m.ensureVisible()
		case m.view.Historical:
			return m.toBalance()
		}
	case "ctrl+o":
		return m.back()
	case "r":
		m.busy = true
		return m, m.load(m.run, true)
	case "a":
		return m.applySelection()
	case "o":
		target, ok := m.editTarget()
		if !ok {
			m.say(m.w.nothingToOpen, false)
			return m, nil
		}
		return m, tea.ExecProcess(editorCommand(target), func(err error) tea.Msg { return editorMsg{err: err, warn: target.warn} })
	case "y":
		text := m.copyText()
		if text == "" {
			return m, nil
		}
		m.say(m.w.copiedText(text), false)
		return m, tea.SetClipboard(text)
	case "R":
		return m.askReview()
	default:
		return m.tabKey(value)
	}
	return m, nil
}

func (m Model) toBalance() (tea.Model, tea.Cmd) {
	m.run, m.stack = "", nil
	m.busy = true
	return m, m.load("", false)
}

func (m Model) back() (tea.Model, tea.Cmd) {
	if len(m.stack) == 0 {
		if m.view.Historical {
			return m.toBalance()
		}
		return m, nil
	}
	last := m.stack[len(m.stack)-1]
	m.stack = m.stack[:len(m.stack)-1]
	if last.run != m.run {
		m.run, m.restore, m.busy = last.run, &last, true
		return m, m.load(last.run, false)
	}
	m.tab, m.filter = last.tab, ""
	m.invalidate()
	m.focus(last.key)
	return m, nil
}

func (m Model) tabKey(value string) (tea.Model, tea.Cmd) {
	switch m.tab {
	case tabFindings:
		return m.findingKey(value)
	case tabChanges:
		m.changesKey(value)
	case tabTour:
		if it, ok := m.current(); ok && value == "enter" && it.step >= 0 && m.view.Run != nil {
			for _, path := range m.view.Run.Tour[it.step].Files {
				for index, file := range m.view.Files {
					if file.Path == path {
						m.push()
						m.tab, m.filter = tabChanges, ""
						m.folds[index] = true
						m.invalidate()
						m.focus(fmt.Sprintf("file:%d", index))
						return m, nil
					}
				}
			}
		}
	case tabChain:
		if it, ok := m.current(); ok && value == "enter" && it.stage >= 0 {
			stage := m.view.Chain.Stages[it.stage]
			if stage.Status != "done" || stage.RunID == nil {
				m.say(m.w.stageNotDone, false)
				return m, nil
			}
			m.push()
			m.run, m.busy = *stage.RunID, true
			m.restore = &position{tab: tabFindings}
			return m, m.load(*stage.RunID, false)
		}
	}
	return m, nil
}

func (m Model) findingKey(value string) (tea.Model, tea.Cmd) {
	it, ok := m.current()
	if !ok {
		return m, nil
	}
	if it.group == "resolved" && value == "enter" {
		m.openResolved = !m.openResolved
		m.invalidate()
		m.ensureVisible()
		return m, nil
	}
	if it.finding < 0 {
		return m, nil
	}
	f := m.view.Findings[it.finding]
	readOnly := func() (tea.Model, tea.Cmd) {
		m.say(m.w.readOnly, false)
		return m, nil
	}
	switch value {
	case "enter":
		m.expanded[f.Thread] = !m.expanded[f.Thread]
		m.invalidate()
		m.ensureVisible()
	case "1", "2", "3":
		if m.view.Historical {
			return readOnly()
		}
		verdict := map[string]string{"1": "vale", "2": "descartar", "3": "investigar"}[value]
		reason, drafted := m.drafts[f.Thread]
		if !drafted && f.Rating != nil && f.Rating.Reason != nil {
			reason = *f.Rating.Reason
		}
		m.busy = true
		return m, m.rate(f, verdict, reason, "")
	case "space", "x":
		if m.view.Historical {
			return readOnly()
		}
		if !f.CanPick {
			if f.Status == "resolved" {
				m.say(m.w.resolvedNoPick, false)
			} else {
				m.say(m.w.dismissedNoPick, false)
			}
			return m, nil
		}
		m.busy = true
		return m, m.pick(f, !f.Selected)
	case "m":
		if m.view.Historical {
			return readOnly()
		}
		text, drafted := m.drafts[f.Thread]
		if !drafted && f.Rating != nil && f.Rating.Reason != nil {
			text = *f.Rating.Reason
		}
		m.input = &input{finding: f.ID, thread: f.Thread, text: text}
	case "c":
		var placed []Citation
		for _, citation := range f.Citations {
			if citation.File != nil && citation.Row != nil {
				placed = append(placed, citation)
			}
		}
		if len(placed) == 0 {
			if len(f.Citations) == 0 {
				m.say(m.w.noCitation, false)
			} else {
				m.say(m.w.citationOut, false)
			}
			return m, nil
		}
		target := placed[m.citeNext[f.Thread]%len(placed)]
		m.citeNext[f.Thread]++
		m.jumpRow(*target.File, *target.Row)
	}
	return m, nil
}

func (m *Model) changesKey(value string) {
	pg := m.page(m.tab)
	it, ok := m.current()
	if !ok {
		return
	}
	switch value {
	case "enter":
		if it.row < 0 {
			m.folds[it.file] = !m.fileOpen(it.file)
			m.invalidate()
			m.ensureVisible()
			return
		}
		if marks := m.view.Files[it.file].Rows[it.row].Marks; len(marks) > 0 {
			m.jumpFinding(marks[0])
		}
	case "n", "N":
		step := 1
		if value == "N" {
			step = -1
		}
		for index := m.cursor[m.tab] + step; index >= 0 && index < len(pg.items); index += step {
			candidate := pg.items[index]
			if candidate.row >= 0 && len(m.view.Files[candidate.file].Rows[candidate.row].Marks) > 0 {
				m.cursor[m.tab] = index
				m.ensureVisible()
				return
			}
		}
		m.say(m.w.noMarks, false)
	case "]", "[":
		step := 1
		if value == "[" {
			step = -1
		}
		for index := m.cursor[m.tab] + step; index >= 0 && index < len(pg.items); index += step {
			if pg.items[index].row < 0 {
				m.cursor[m.tab] = index
				m.ensureVisible()
				return
			}
		}
	}
}

func (m Model) editReason(key tea.KeyPressMsg, value string) (tea.Model, tea.Cmd) {
	switch value {
	case "esc":
		m.input = nil
	case "enter":
		edit := m.input
		m.input = nil
		for _, f := range m.view.Findings {
			if f.ID != edit.finding {
				continue
			}
			if f.Rating == nil {
				// Sin valoración, el motivo espera a que se elija una, como en la web.
				m.drafts[f.Thread] = edit.text
				m.invalidate()
				m.say(m.w.chooseVerdict, false)
				return m, nil
			}
			m.busy = true
			return m, m.rate(f, f.Rating.Verdict, edit.text, m.w.reasonSaved)
		}
	case "backspace":
		m.input.text = dropLast(m.input.text)
	case "ctrl+u":
		m.input.text = ""
	default:
		if key.Text != "" {
			m.input.text = limitRunes(m.input.text+termtext.Clean(key.Text), reasonLimit)
		}
	}
	return m, nil
}

// askReview comprueba que se puede revisar aquí y que la rama activa es la de esta sesión, y pregunta.
func (m Model) askReview() (tea.Model, tea.Cmd) {
	switch {
	case m.view.Historical:
		m.say(m.w.readOnly, false)
		return m, nil
	case m.view.Chain != nil:
		m.say(m.w.chainReview, false)
		return m, nil
	case m.job != nil || (m.view.Latest != nil && m.view.Latest.Status == "running"):
		m.say(m.w.reviewBusy, false)
		return m, nil
	case m.packageRoot == "":
		return m, nil
	}
	client, repo := m.client, m.view.Session.Repo
	return m, func() tea.Msg {
		found, err := client.Find(repo, "")
		return foundMsg{found: found, err: err}
	}
}

// phrase es lo que el usuario diría en n_ein; la skill previewer la reconoce.
func (m Model) phrase() string {
	if m.view.Chain != nil {
		return m.w.phraseChain(m.view.Chain.Name)
	}
	return m.w.phrase
}

func (m Model) applyFailure(err error) string {
	var failure applyError
	if !errors.As(err, &failure) {
		return err.Error()
	}
	switch failure.code {
	case "no-origin":
		return m.w.noOrigin
	case "no-agent":
		return m.w.noAgent
	case "busy":
		return m.w.busy(failure.detail)
	case "elsewhere":
		return m.w.elsewhere(failure.detail)
	case "branch":
		return m.w.otherSession(failure.detail)
	case "draft":
		return m.w.originDraft
	case "session":
		return m.w.originMoved
	}
	return m.w.gone(failure.detail)
}

// applySelection pregunta a quién iría lo marcado y espera confirmación; sin Herdr, copia la frase.
func (m Model) applySelection() (tea.Model, tea.Cmd) {
	switch {
	case m.view.Historical:
		m.say(m.w.readOnly, false)
		return m, nil
	case m.view.Picked == 0:
		m.say(m.w.nothingPicked, false)
		return m, nil
	case m.apply == nil:
		m.say(m.w.copied(m.phrase()), false)
		return m, tea.SetClipboard(m.phrase())
	}
	apply := m.apply
	return m, func() tea.Msg {
		target, err := apply.Check()
		return checkedMsg{target: target, err: err}
	}
}

func (m Model) View() tea.View {
	view := tea.NewView(m.screen())
	view.AltScreen = true
	if !m.noMouse {
		view.MouseMode = tea.MouseModeCellMotion
	}
	if m.p.Color {
		view.BackgroundColor = color.RGBA{R: 0x0B, G: 0x0B, B: 0x0B, A: 0xFF}
	}
	return view
}
