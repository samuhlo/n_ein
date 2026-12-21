package tui

// =============================================================================
// [UI] PANEL DE MODELOS — /modelos
// Una tabla de usos con su modelo y su esfuerzo, como /nein:models en Pi: la
// conversación en curso, el principal, cada clase de encargo y el esfuerzo de
// Claude. enter abre el catálogo, que se estrecha escribiendo. Nada se aplica
// ni se escribe hasta guardar: la fila de la sesión cambia el modelo de esta
// conversación y las demás van a models.json del canal, donde las lee Pi.
// La tabla puede guardarse con un nombre: un perfil. El activo va en el título
// y `p` pasa al siguiente, con sus modelos en las filas.
// =============================================================================

import (
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strings"
	"unicode/utf8"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
	"n_ein/internal/engine"
	"n_ein/internal/models"
	"n_ein/internal/termtext"
)

const (
	// rowSession es la fila del modelo de esta conversación; no se guarda.
	rowSession = "sesion"
	rowClaude  = "claude"
	// router es el modelo virtual que elige uno por encargo: una clase no puede apuntar a él.
	router = "nein/auto"

	queryLimit = 80
	// originWidth es el ancho de la columna que dice de dónde sale el valor de la fila.
	originWidth = 7
)

type modelsMsg struct {
	catalog  []engine.ModelInfo
	session  models.Choice
	defaults map[string]models.Choice
	saved    models.Saved
	path     string
	// broken es por qué no se pueden editar los ajustes guardados; vacío si se puede.
	broken string
	err    error
}

type modelSetMsg struct {
	model, level string
	err          error
}

// modelsView es el panel abierto: lo guardado, el borrador y dónde está el cursor.
type modelsView struct {
	catalog []engine.ModelInfo
	rows    []string
	cursor  int
	// session es el borrador de la fila de la sesión y sessionWas, lo que había al abrir.
	session, sessionWas models.Choice
	defaults            map[string]models.Choice
	saved, draft        models.Saved
	path, broken        string
	// picking abre el catálogo para la fila del cursor; query es lo escrito y pick, su cursor.
	picking bool
	query   string
	pick    int
	// warned dice que esc ya avisó de los cambios sin guardar; failure, por qué no se guardó.
	warned  bool
	failure string
	// naming abre el campo del nombre de un perfil, para guardar la tabla o renombrar el activo.
	naming, name string
	// loose es la tabla sin nombre que había al pasar a un perfil: se puede volver a ella.
	loose map[string]models.Choice
}

const (
	namingSave   = "save"
	namingRename = "rename"
	// looseProfile marca en la rueda de perfiles la tabla sin nombre; ningún perfil puede llamarse así.
	looseProfile = "/"
)

// option es una fila del catálogo: un modelo de Pi o el id escrito a mano.
type option struct {
	model  engine.ModelInfo
	custom bool
}

func (o option) name() string { return o.model.Provider + "/" + o.model.ID }

// ----------------------------------------------------------------------------
// ABRIR
// ----------------------------------------------------------------------------

func (m Model) askModel() tea.Cmd {
	session, options := m.engine, m.options
	return func() tea.Msg {
		catalog, err := session.Models()
		if err != nil {
			return modelsMsg{err: err}
		}
		stats, err := session.Stats()
		if err != nil {
			return modelsMsg{err: err}
		}
		msg := modelsMsg{catalog: catalog, session: models.Choice{Model: stats.Model, Thinking: stats.Thinking}}
		if options.Package == "" {
			return msg
		}
		// Un paquete o unos ajustes que no se entienden no impiden cambiar el modelo de la sesión.
		fail := func(err error) tea.Msg { msg.broken = err.Error(); return msg }
		if msg.defaults, err = models.Defaults(options.Package); err != nil {
			return fail(err)
		}
		if msg.path, err = models.Path(options.Channel); err != nil {
			return fail(err)
		}
		if msg.saved, err = models.Read(msg.path); err != nil {
			return fail(err)
		}
		return msg
	}
}

func (m Model) openModels(msg modelsMsg) Model {
	v := &modelsView{
		catalog: msg.catalog, rows: []string{rowSession},
		session: msg.session, sessionWas: msg.session,
		defaults: msg.defaults, saved: msg.saved, path: msg.path, broken: msg.broken,
		draft: models.Saved{
			Agents: maps.Clone(msg.saved.Agents), Claude: msg.saved.Claude,
			Profile: msg.saved.Profile, Profiles: map[string]map[string]models.Choice{},
		},
	}
	if v.draft.Agents == nil {
		v.draft.Agents = map[string]models.Choice{}
	}
	for name, profile := range msg.saved.Profiles {
		v.draft.Profiles[name] = maps.Clone(profile)
	}
	if msg.defaults != nil && msg.broken == "" {
		v.rows = append(append(append(v.rows, models.Principal), models.Classes...), rowClaude)
	}
	m.models, m.focus, m.changes = v, false, false
	return m
}

// ----------------------------------------------------------------------------
// BORRADOR
// ----------------------------------------------------------------------------

// choice es lo que la fila vale ahora mismo: el borrador o, sin él, el valor del paquete.
func (v *modelsView) choice(row string) models.Choice {
	if row == rowSession {
		return v.session
	}
	if drafted, ok := v.draft.Agents[row]; ok {
		return drafted
	}
	return v.defaults[row]
}

func (v *modelsView) set(row string, choice models.Choice) {
	if row == rowSession {
		v.session = choice
		return
	}
	v.draft.Agents[row] = choice
}

func (v *modelsView) changed(row string) bool {
	switch row {
	case rowSession:
		return v.session != v.sessionWas
	case rowClaude:
		return v.draft.Claude != v.saved.Claude
	}
	drafted, isDrafted := v.draft.Agents[row]
	kept, isKept := v.saved.Agents[row]
	return isDrafted != isKept || drafted != kept
}

func (v *modelsView) dirty() bool {
	return slices.ContainsFunc(v.rows, v.changed) || v.profileChanged()
}

// ----------------------------------------------------------------------------
// PERFILES
// ----------------------------------------------------------------------------

// profiled dice si el panel puede tocar perfiles: hace falta la tabla guardada.
func (v *modelsView) profiled() bool { return len(v.rows) > 1 }

// profileChanged dice si cambió qué perfil está activo o lo que guarda alguno de los otros.
// Lo que cambia dentro del activo ya lo marcan sus filas.
func (v *modelsView) profileChanged() bool {
	if v.draft.Profile != v.saved.Profile || len(v.draft.Profiles) != len(v.saved.Profiles) {
		return true
	}
	for name, profile := range v.draft.Profiles {
		kept, ok := v.saved.Profiles[name]
		if !ok || (name != v.draft.Profile && !reflect.DeepEqual(profile, kept)) {
			return true
		}
	}
	return false
}

// wheel son los perfiles por los que pasa `p`: el paquete, los guardados y, si la hay, la tabla sin nombre.
func (v *modelsView) wheel() []string {
	names := append([]string{""}, v.draft.ProfileNames()...)
	if v.loose != nil || (v.draft.Profile == "" && len(v.draft.Agents) > 0) {
		names = append(names, looseProfile)
	}
	return names
}

// current es dónde está la tabla en la rueda.
func (v *modelsView) current() string {
	switch {
	case v.draft.Profile != "":
		return v.draft.Profile
	case len(v.draft.Agents) > 0:
		return looseProfile
	}
	return ""
}

// nextProfile pone en las filas el perfil siguiente. Lo editado en el que se deja no se pierde:
// se queda en su perfil del borrador, o apartado si la tabla no tenía nombre.
func (v *modelsView) nextProfile() {
	wheel, here := v.wheel(), v.current()
	switch {
	case here == looseProfile:
		v.loose = maps.Clone(v.draft.Agents)
	case here != "":
		v.draft.Profiles[here] = maps.Clone(v.draft.Agents)
	}
	switch next := wheel[(slices.Index(wheel, here)+1)%len(wheel)]; next {
	case "":
		v.draft.Agents, v.draft.Profile = map[string]models.Choice{}, ""
	case looseProfile:
		v.draft.Agents, v.draft.Profile = maps.Clone(v.loose), ""
	default:
		v.draft.Agents, v.draft.Profile = maps.Clone(v.draft.Profiles[next]), next
	}
}

// named cierra el campo del nombre: guarda la tabla como perfil o renombra el activo.
// Devuelve por qué no se pudo, o nada.
func (m Model) named() string {
	v := m.models
	name := strings.Join(strings.Fields(v.name), " ")
	if !models.ValidProfileName(name) {
		return m.w.profileBadName
	}
	// Ni guardar como ni renombrar pisan otro perfil: se perdería sin haberlo visto.
	if name != v.draft.Profile && v.draft.Profiles[name] != nil {
		return m.w.profileTaken(name)
	}
	if v.naming == namingRename {
		if err := v.draft.Rename(v.draft.Profile, name); err != nil {
			return err.Error()
		}
		return ""
	}
	if err := v.draft.SaveAs(name); err != nil {
		return err.Error()
	}
	// La tabla ya tiene nombre: no queda ninguna suelta a la que volver.
	v.loose = nil
	return ""
}

func (m Model) nameKey(key tea.KeyPressMsg) (tea.Model, tea.Cmd) {
	v := m.models
	v.failure = ""
	switch value := key.String(); {
	case value == "esc":
		v.naming = ""
	case value == "enter":
		if v.failure = m.named(); v.failure == "" {
			v.naming = ""
		}
	case value == "backspace":
		if v.name != "" {
			_, size := utf8.DecodeLastRuneInString(v.name)
			v.name = v.name[:len(v.name)-size]
		}
	case value == "ctrl+u":
		v.name = ""
	case key.Text != "":
		v.name = limitRunes(v.name+termtext.Clean(key.Text), queryLimit)
	}
	return m, nil
}

// levels son los niveles que admite un modelo. De uno que Pi no lista no se sabe: todos.
func (v *modelsView) levels(model string) []string {
	for _, known := range v.catalog {
		if known.Provider+"/"+known.ID == model && len(known.Levels) > 0 {
			return known.Levels
		}
	}
	return models.Thinking
}

// nearest es el nivel de levels más cercano al pedido: él mismo, el siguiente más alto que
// exista o, si no hay, el más alto que quede por debajo. Es lo que haría Pi al recortarlo.
func nearest(level string, levels []string) string {
	if len(levels) == 0 || slices.Contains(levels, level) {
		return level
	}
	wanted := slices.Index(models.Thinking, level)
	if wanted < 0 {
		return levels[0]
	}
	for _, candidate := range models.Thinking[wanted:] {
		if slices.Contains(levels, candidate) {
			return candidate
		}
	}
	return levels[len(levels)-1]
}

// cycle pasa el esfuerzo de la fila al nivel siguiente o al anterior, dando la vuelta.
func (v *modelsView) cycle(row string, step int) {
	if row == rowClaude {
		// El primer paso es dejárselo a Claude Code.
		scale := append([]string{""}, models.ClaudeEffort...)
		at := max(0, slices.Index(scale, v.draft.Claude))
		v.draft.Claude = scale[(at+step+len(scale))%len(scale)]
		return
	}
	current := v.choice(row)
	if current.Model == "" {
		return
	}
	levels := v.levels(current.Model)
	at := slices.Index(levels, current.Thinking)
	next := nearest(current.Thinking, levels)
	if at >= 0 {
		next = levels[(at+step+len(levels))%len(levels)]
	}
	if next != current.Thinking {
		v.set(row, models.Choice{Model: current.Model, Thinking: next})
	}
}

// restore devuelve la fila a como estaba sin ajuste: el valor del paquete, el esfuerzo que
// decida Claude Code o, en la sesión, el modelo que tenía al abrir el panel.
func (v *modelsView) restore(row string) {
	switch row {
	case rowSession:
		v.session = v.sessionWas
	case rowClaude:
		v.draft.Claude = ""
	default:
		delete(v.draft.Agents, row)
	}
}

// options son los modelos que se ofrecen a la fila del cursor, estrechados por lo escrito.
func (v *modelsView) options() []option {
	row := v.rows[v.cursor]
	words := strings.Fields(strings.ToLower(v.query))
	var list []option
	exact := false
	for _, model := range v.catalog {
		candidate := option{model: model}
		name := candidate.name()
		if name == router && row != rowSession && row != models.Principal {
			continue
		}
		exact = exact || name == strings.TrimSpace(v.query)
		text := strings.ToLower(name + " " + model.Name)
		if !slices.ContainsFunc(words, func(word string) bool { return !strings.Contains(text, word) }) {
			list = append(list, candidate)
		}
	}
	// Un id con forma de proveedor/modelo que Pi no lista se puede usar tal cual.
	if id := strings.TrimSpace(v.query); !exact && id != router && models.ValidModel(id) {
		provider, rest, _ := strings.Cut(id, "/")
		list = append(list, option{model: engine.ModelInfo{Provider: provider, ID: rest}, custom: true})
	}
	return list
}

// filter cambia lo escrito en el catálogo. El cursor va a la primera coincidencia o, sin nada
// escrito, al modelo que la fila ya tiene.
func (v *modelsView) filter(query string) {
	v.query, v.pick = limitRunes(query, queryLimit), 0
	if v.query == "" {
		current := v.choice(v.rows[v.cursor]).Model
		v.pick = max(0, slices.IndexFunc(v.options(), func(o option) bool { return o.name() == current }))
	}
}

// ----------------------------------------------------------------------------
// TECLAS
// ----------------------------------------------------------------------------

func (m Model) modelsKey(key tea.KeyPressMsg) (tea.Model, tea.Cmd) {
	v := m.models
	if v.picking {
		return m.pickKey(key)
	}
	if v.naming != "" {
		return m.nameKey(key)
	}
	value := key.String()
	warned := v.warned
	v.warned, v.failure = false, ""
	row := v.rows[v.cursor]
	switch value {
	case "esc":
		// Lo cambiado no se pierde con una tecla suelta: la primera vez avisa.
		if v.dirty() && !warned {
			v.warned = true
			return m, nil
		}
		m.models = nil
	case "up", "k":
		v.cursor = max(0, v.cursor-1)
	case "down", "j":
		v.cursor = min(len(v.rows)-1, v.cursor+1)
	case "e", "right":
		v.cycle(row, 1)
	case "left":
		v.cycle(row, -1)
	case "r":
		v.restore(row)
	case "enter":
		// Claude usa el modelo de Claude Code: en su fila solo hay esfuerzo.
		if row == rowClaude {
			v.cycle(row, 1)
			break
		}
		v.picking = true
		v.filter("")
	case "s", "ctrl+s":
		return m.saveModels()
	}
	if !v.profiled() {
		return m, nil
	}
	switch value {
	case "p":
		v.nextProfile()
	case "g":
		v.naming, v.name = namingSave, ""
	case "n":
		if v.draft.Profile != "" {
			v.naming, v.name = namingRename, v.draft.Profile
		}
	case "x":
		// Borrar el activo deja la tabla como está, sin nombre.
		if v.draft.Profile != "" {
			_ = v.draft.Delete(v.draft.Profile)
		}
	}
	return m, nil
}

func (m Model) pickKey(key tea.KeyPressMsg) (tea.Model, tea.Cmd) {
	v := m.models
	options := v.options()
	switch value := key.String(); {
	case value == "esc":
		v.picking = false
	case value == "up":
		v.pick = max(0, v.pick-1)
	case value == "down":
		v.pick = min(max(0, len(options)-1), v.pick+1)
	case value == "enter":
		if v.pick >= len(options) {
			break
		}
		row, chosen := v.rows[v.cursor], options[v.pick].name()
		// El esfuerzo que tenía la fila se conserva, ajustado a lo que el modelo nuevo admite.
		level := v.choice(row).Thinking
		if level == "" {
			level = "medium"
		}
		v.set(row, models.Choice{Model: chosen, Thinking: nearest(level, v.levels(chosen))})
		v.picking = false
	case value == "backspace":
		if v.query != "" {
			_, size := utf8.DecodeLastRuneInString(v.query)
			v.filter(v.query[:len(v.query)-size])
		}
	case value == "ctrl+u":
		v.filter("")
	case key.Text != "":
		v.filter(v.query + termtext.Clean(key.Text))
	}
	return m, nil
}

// modelsPaste lleva lo pegado al filtro del catálogo, en una línea.
func (m *Model) modelsPaste(content string) {
	v := m.models
	switch line := strings.Join(strings.Fields(termtext.Clean(content)), " "); {
	case v.picking:
		v.filter(v.query + line)
	case v.naming != "":
		v.name = limitRunes(v.name+line, queryLimit)
	}
}

// ----------------------------------------------------------------------------
// GUARDAR
// ----------------------------------------------------------------------------

// saveModels escribe en el canal las filas cambiadas y aplica la de la sesión. Si el fichero no
// se puede escribir el panel sigue abierto con el motivo, y la sesión no se toca.
func (m Model) saveModels() (tea.Model, tea.Cmd) {
	v := m.models
	profiles := v.profileChanged()
	var stored, told []string
	for _, row := range v.rows {
		if row == rowSession {
			continue
		}
		// Con otro perfil activo la tabla entera es otra: se escriben todas sus filas y se anuncia el perfil.
		if v.changed(row) || (profiles && row != rowClaude) {
			stored = append(stored, row)
		}
		if v.changed(row) && (!profiles || row == rowClaude) {
			told = append(told, row)
		}
	}
	if len(stored) > 0 || profiles {
		err := models.Update(v.path, func(saved *models.Saved) {
			if profiles {
				saved.Profile, saved.Profiles = v.draft.Profile, map[string]map[string]models.Choice{}
				for name, profile := range v.draft.Profiles {
					saved.Profiles[name] = maps.Clone(profile)
				}
			}
			for _, row := range stored {
				drafted, isDrafted := v.draft.Agents[row]
				switch {
				case row == rowClaude:
					saved.Claude = v.draft.Claude
				case isDrafted:
					saved.Agents[row] = drafted
				default:
					delete(saved.Agents, row)
				}
			}
		})
		if err != nil {
			v.failure = err.Error()
			return m, nil
		}
		if profiles {
			m.note("info", m.w.profileSaved(m.profileName(v.current())))
		}
		for _, row := range told {
			m.note("info", m.w.modelSaved(m.w.modelRows[row], m.savedValue(row), m.w.modelWhen[m.whenKey(row)]))
		}
	}
	m.models = nil
	if v.session == v.sessionWas {
		return m, nil
	}
	session, choice, was := m.engine, v.session, v.sessionWas
	return m, func() tea.Msg {
		if choice.Model != was.Model {
			provider, id, _ := strings.Cut(choice.Model, "/")
			if err := session.SetModel(engine.ModelInfo{Provider: provider, ID: id}); err != nil {
				return modelSetMsg{model: choice.Model, err: err}
			}
		}
		return modelSetMsg{model: choice.Model, level: choice.Thinking, err: session.SetThinking(choice.Thinking)}
	}
}

func (m Model) whenKey(row string) string {
	if row == models.Principal || row == rowClaude {
		return row
	}
	return "clase"
}

// savedValue es lo que quedó guardado en una fila, dicho en una línea.
func (m Model) savedValue(row string) string {
	v := m.models
	if row == rowClaude {
		if v.draft.Claude == "" {
			return m.w.claudeDefault
		}
		return v.draft.Claude
	}
	if drafted, ok := v.draft.Agents[row]; ok {
		return drafted.Model + " · " + drafted.Thinking
	}
	return m.w.packageValue
}

// ----------------------------------------------------------------------------
// PINTAR
// ----------------------------------------------------------------------------

// modelsColumns reparte el ancho: con sitio, modelo, barra de esfuerzo y origen; al estrecharse
// se van el origen y después la barra y la fila de cabecera.
type modelsColumns struct {
	label, model, level int
	bar, origin, short  bool
}

func modelsLayout(width int) modelsColumns {
	bar := len(models.Thinking) + 1
	switch {
	case width >= 64:
		return modelsColumns{label: 11, level: 11, bar: true, origin: true, model: width - 11 - 2 - 2 - bar - 11 - 2 - originWidth - 2}
	case width >= 50:
		return modelsColumns{label: 11, level: 11, bar: true, model: width - 11 - 2 - 2 - bar - 11 - 2}
	}
	return modelsColumns{label: 9, level: 7, short: true, model: max(4, width-9-1-1-7-2)}
}

func pad(text string, width int) string {
	text = ansi.Truncate(text, width, "…")
	return text + strings.Repeat(" ", max(0, width-ansi.StringWidth(text)))
}

func shortModel(model string) string {
	if _, id, ok := strings.Cut(model, "/"); ok {
		return id
	}
	return model
}

// effortBar pinta el nivel sobre su escala; todas las barras ocupan lo mismo.
func (m Model) effortBar(level string, scale []string) string {
	filled := slices.Index(scale, level) + 1
	return m.p.Fg(brand.Concrete, strings.Repeat("▰", filled)) + m.p.Fg(brand.Structure, strings.Repeat("▱", len(scale)-filled)) +
		strings.Repeat(" ", len(models.Thinking)-len(scale))
}

// modelsBody pinta la tabla o el catálogo en el sitio de la conversación. Devuelve también la
// línea del cursor.
func (m Model) modelsBody(width, rows int) ([]string, int) {
	v, p := m.models, m.p
	if v.picking {
		return m.catalogBody(width, rows)
	}
	columns := modelsLayout(width)
	gap := "  "
	if columns.short {
		gap = " "
	}
	head := pad(m.w.colUse, columns.label) + gap + pad(m.w.colModel, columns.model) + gap
	if columns.bar {
		head += pad(m.w.colEffort, len(models.Thinking)+1+columns.level)
	} else {
		head += pad(m.w.colEffort, columns.level)
	}
	if columns.origin {
		head += gap + m.w.colOrigin
	}
	lines := []string{m.modelsTitle(width), ""}
	// En estrecho las tres columnas se explican solas y la fila de cabecera no cabe entera.
	if !columns.short {
		lines = append(lines, p.Fg(brand.Faint, strings.TrimRight(head, " ")))
	}
	marked := -1
	for index, row := range v.rows {
		focus := index == v.cursor
		label := p.Fg(brand.Muted, pad(m.w.modelRows[row], columns.label))
		if focus {
			label = p.Bold(p.Fg(brand.Concrete, pad(m.w.modelRows[row], columns.label)))
			marked = len(lines)
		}
		var model, effort, origin string
		if row == rowClaude {
			level := v.draft.Claude
			model, origin = p.Fg(brand.Faint, pad(m.w.claudeModel, columns.model)), m.w.originSaved
			if level == "" {
				level, origin = m.w.effortDefault, m.w.originClaude
				if columns.short {
					level = m.w.effortShort
				}
			}
			effort = p.Fg(brand.Concrete, pad(level, columns.level))
			if columns.bar {
				effort = m.effortBar(v.draft.Claude, models.ClaudeEffort) + " " + effort
			}
		} else {
			choice := v.choice(row)
			name := choice.Model
			switch routed := name + " → " + shortModel(m.route.Model); {
			case name == "":
				name = "–"
			case row == rowSession && name == router && m.route.Model != "" && !v.changed(row) && ansi.StringWidth(routed) <= columns.model:
				// Con el enrutador se ve también a quién le tocó este encargo.
				name = routed
			case ansi.StringWidth(name) > columns.model:
				// Si no cabe entero, lo que distingue al modelo es su id, no su proveedor.
				name = shortModel(name)
			}
			model, effort = p.Fg(brand.Concrete, pad(name, columns.model)), p.Fg(brand.Concrete, pad(choice.Thinking, columns.level))
			if columns.bar {
				effort = m.effortBar(choice.Thinking, models.Thinking) + " " + effort
			}
			_, drafted := v.draft.Agents[row]
			switch {
			case row == rowSession:
				origin = m.w.originNow
			case drafted:
				origin = m.w.originSaved
			default:
				origin = m.w.originPackage
			}
		}
		line := label + gap + model + gap + effort
		if columns.origin {
			line += gap + p.Fg(brand.Faint, pad(origin, originWidth))
		}
		if v.changed(row) {
			line += " " + p.Fg(brand.Yellow, "•")
		}
		lines = append(lines, strings.TrimRight(line, " "))
	}
	if v.broken != "" {
		lines = append(lines, "")
		for _, line := range m.wrapped(m.w.modelsBroken(v.broken), width) {
			lines = append(lines, p.Fg(brand.Muted, line))
		}
	}
	return window(lines, marked, rows)
}

// profileName es cómo se llama en pantalla un puesto de la rueda de perfiles.
func (m Model) profileName(name string) string {
	switch name {
	case "":
		return m.w.profilePackage
	case looseProfile:
		return m.w.profileLoose
	}
	return name
}

// modelsTitle es el título del panel con el perfil activo y, si caben, sus teclas.
func (m Model) modelsTitle(width int) string {
	v, p := m.models, m.p
	title := p.Heading(1, m.w.modelsHeading)
	if !v.profiled() {
		return title
	}
	title += "  " + p.Fg(brand.Faint, m.w.profileLabel) + " " + p.Fg(brand.Concrete, m.profileName(v.current()))
	if v.profileChanged() {
		title += " " + p.Fg(brand.Yellow, "•")
	}
	keys := m.w.keysProfile
	if v.draft.Profile != "" {
		keys = m.w.keysProfileNamed
	}
	if room := width - ansi.StringWidth(title) - 3; room >= ansi.StringWidth(strings.Split(keys, " · ")[0]) {
		title += "   " + p.Fg(brand.Faint, fitKeys(keys, room))
	}
	return ansi.Truncate(title, width, "…")
}

// window recorta las líneas a rows conservando la marcada a la vista.
func window(lines []string, marked, rows int) ([]string, int) {
	if len(lines) <= rows || rows <= 0 {
		return lines, marked
	}
	top := max(0, min(marked-rows+1, len(lines)-rows))
	return lines[top : top+rows], marked - top
}

func contextLabel(tokens int) string {
	switch {
	case tokens <= 0:
		return ""
	case tokens >= 1_000_000 && tokens%1_000_000 == 0:
		return fmt.Sprintf("%dM", tokens/1_000_000)
	case tokens >= 1_000_000:
		return fmt.Sprintf("%.1fM", float64(tokens)/1_000_000)
	}
	return fmt.Sprintf("%dK", tokens/1000)
}

// catalogBody pinta el catálogo para la fila del cursor: id, nombre, contexto y cuál tiene ya.
func (m Model) catalogBody(width, rows int) ([]string, int) {
	v, p := m.models, m.p
	row := v.rows[v.cursor]
	options := v.options()
	title := p.Heading(2, m.w.pickHeading) + p.Fg(brand.Faint, "  "+m.w.pickFor(m.w.modelRows[row]))
	if len(options) > 0 {
		title += p.Fg(brand.Faint, " · "+m.w.position(min(v.pick, len(options)-1)+1, len(options)))
	}
	lines := []string{ansi.Truncate(title, width, "…"), ""}
	if len(options) == 0 {
		return append(lines, p.Fg(brand.Faint, m.w.noMatches)), -1
	}
	ids, names := 0, 0
	for _, o := range options {
		if !o.custom {
			ids, names = max(ids, ansi.StringWidth(o.name())), max(names, ansi.StringWidth(o.model.Name))
		}
	}
	// Al estrecharse se van el nombre, la marca de «actual» y el contexto; el id se ve entero
	// mientras quepa, porque dos proveedores pueden servir el mismo modelo.
	const context = 5
	mark := 2 + ansi.StringWidth(m.w.current)
	showMark := ids+2+context+mark <= width
	showContext := ids+2+context <= width
	names = min(names, width-ids-2-2-context-mark)
	if names < 8 {
		names = 0
	}
	ids = min(ids, width)
	current := v.choice(row).Model
	room := max(1, rows-len(lines))
	top := max(0, min(v.pick-room/2, len(options)-room))
	marked := -1
	for index := top; index < min(len(options), top+room); index++ {
		o, focus := options[index], index == v.pick
		if focus {
			marked = len(lines)
		}
		if o.custom {
			lines = append(lines, p.Fg(brand.Concrete, ansi.Truncate(m.w.customModel(o.name()), width, "…")))
			continue
		}
		line := p.Fg(brand.Concrete, pad(o.name(), ids))
		if provider, rest, ok := strings.Cut(pad(o.name(), ids), "/"); ok {
			if focus {
				rest = p.Bold(p.Fg(brand.Concrete, rest))
			} else {
				rest = p.Fg(brand.Concrete, rest)
			}
			line = p.Fg(brand.Faint, provider+"/") + rest
		}
		if names > 0 {
			line += "  " + p.Fg(brand.Muted, pad(o.model.Name, names))
		}
		if showContext {
			size := contextLabel(o.model.Context)
			line += "  " + p.Fg(brand.Faint, strings.Repeat(" ", max(0, context-len(size)))+size)
		}
		if showMark && o.name() == current {
			line += "  " + p.Fg(brand.Faint, m.w.current)
		}
		lines = append(lines, strings.TrimRight(line, " "))
	}
	return lines, marked
}

// modelsFoot es lo que va bajo el panel: para qué sirve la fila, o el filtro del catálogo.
func (m Model) modelsFoot(total, across int) ([]string, int) {
	v, p := m.models, m.p
	lines := []string{ansi.Truncate(m.workingLine(), total, "…"), "", p.Fg(brand.Structure, strings.Repeat("─", total))}
	if v.picking {
		return append(lines, m.field(v.query, m.w.filterHint, total), "", p.Fg(brand.Faint, fitKeys(m.w.keysPick, across)), ""), 3
	}
	if v.naming != "" {
		lines = append(lines, m.field(v.name, m.w.profileNameHint, total))
		if v.failure != "" {
			return append(lines, "  "+p.Fg(brand.Removed, ansi.Truncate("× "+v.failure, max(1, total-2), "…")), p.Fg(brand.Faint, fitKeys(m.w.keysProfileName, across)), ""), 3
		}
		return append(lines, "", p.Fg(brand.Faint, fitKeys(m.w.keysProfileName, across)), ""), 3
	}
	row := v.rows[v.cursor]
	hint := p.Fg(brand.Faint, ansi.Truncate(m.modelHint(row), max(1, total-2), "…"))
	switch {
	case v.failure != "":
		hint = p.Fg(brand.Removed, ansi.Truncate("× "+v.failure, max(1, total-2), "…"))
	case v.warned:
		hint = p.Fg(brand.Concrete, ansi.Truncate(m.w.unsaved, max(1, total-2), "…"))
	}
	return append(lines, "  "+hint, "", p.Fg(brand.Faint, fitKeys(m.w.keysModels, across)), ""), 3
}

func (m Model) modelHint(row string) string {
	// Con el enrutador, la fila de la sesión dice quién responde ahora de verdad.
	if row == rowSession && m.route.Model != "" && !m.models.changed(row) {
		return m.w.answering(shortModel(m.route.Model), m.route.Thinking, m.route.Class) + " · " + m.w.sessionShort
	}
	return m.w.modelHints[row]
}
