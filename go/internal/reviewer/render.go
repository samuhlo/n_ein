package reviewer

// =============================================================================
// [UI] PINTURA DE LA TUI
// Cada vista se construye como una página: líneas ya pintadas y los elementos
// que el cursor puede elegir (un hallazgo, un archivo, una fila del diff, un
// paso). Después solo se pinta la ventana visible, con la banda cálida y `▸`
// sobre el elemento enfocado, como en el launcher. Funciones puras: entra el
// modelo, sale texto.
// =============================================================================

import (
	"fmt"
	"strings"

	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
	"n_ein/internal/difftext"
)

const (
	tabTour = iota
	tabFindings
	tabChanges
	tabChain
)

// Un bloque de código o salida largo se corta: el resto vive en la carpeta de la revisión.
const codeLimit = 400

type item struct {
	key     string
	line    int
	height  int
	finding int
	file    int
	row     int
	step    int
	stage   int
	group   string
}

type page struct {
	lines []string
	items []item
}

// builder añade líneas con un margen de dos columnas para el `▸` del cursor.
type builder struct {
	page
	p     brand.Painter
	width int
}

func (b *builder) add(text string) {
	b.lines = append(b.lines, "  "+text)
}

func (b *builder) blank() {
	b.lines = append(b.lines, "")
}

// wrapped parte un texto en líneas que caben, con su sangría y color.
func (b *builder) wrapped(text, indent, color string) {
	room := max(10, b.width-len(indent))
	for _, line := range strings.Split(ansi.Wrap(text, room, ""), "\n") {
		b.add(indent + b.p.Fg(color, line))
	}
}

// code pinta un bloque con `│`, cortando las líneas que no caben y los bloques enormes.
func (b *builder) code(text, indent string, w words) {
	lines := strings.Split(strings.TrimRight(text, "\n"), "\n")
	extra := 0
	if len(lines) > codeLimit {
		extra, lines = len(lines)-codeLimit, lines[:codeLimit]
	}
	room := max(10, b.width-len(indent)-2)
	for _, line := range lines {
		b.add(indent + b.p.Fg(brand.Structure, "│ ") + b.p.Fg(brand.Muted, ansi.Truncate(line, room, "…")))
	}
	if extra > 0 {
		more := fmt.Sprintf("… %d líneas más", extra)
		if w.lang == "en" {
			more = fmt.Sprintf("… %d more lines", extra)
		}
		b.add(indent + b.p.Fg(brand.Faint, more))
	}
}

func (b *builder) start(it item) int {
	it.line = len(b.lines)
	b.items = append(b.items, it)
	return len(b.items) - 1
}

func (b *builder) end(index int) {
	b.items[index].height = len(b.lines) - b.items[index].line
}

// close cierra un elemento que puede haber quedado sin líneas: entonces no existe.
func (b *builder) close(index int) {
	if b.end(index); b.items[index].height == 0 {
		b.items = b.items[:index]
	}
}

func newItem(key string) item {
	return item{key: key, finding: -1, file: -1, row: -1, step: -1, stage: -1}
}

// link es un enlace OSC 8: lo abre la terminal del portátil, también por SSH. Sin color, texto llano.
func (m Model) link(url, text string) string {
	if !m.p.Color {
		return text + " " + url
	}
	return ansi.SetHyperlink(url) + text + ansi.ResetHyperlink()
}

func short(sha string) string {
	if len(sha) > 7 {
		return sha[:7]
	}
	return sha
}

func matches(filter string, texts ...string) bool {
	if filter == "" {
		return true
	}
	needle := strings.ToLower(filter)
	for _, text := range texts {
		if strings.Contains(strings.ToLower(text), needle) {
			return true
		}
	}
	return false
}

// ----------------------------------------------------------------------------
// QUÉ CAMBIA
// ----------------------------------------------------------------------------

func (m Model) specLine(b *builder) {
	spec := m.view.Run.Spec
	if spec == nil {
		return
	}
	switch spec.Source {
	case "none":
		b.wrapped(m.w.specNone(spec.Note), "", brand.Yellow)
	case "head":
		b.wrapped(m.w.specHead(spec.Path), "", brand.Muted)
	default:
		modified := "?"
		if spec.Modified != nil {
			modified = *spec.Modified
		}
		b.wrapped(m.w.specWorktree(spec.Path, modified), "", brand.Muted)
	}
}

func (m Model) tourPage(width int) page {
	b := &builder{p: m.p, width: width}
	run := m.view.Run
	if run == nil {
		b.add(m.p.Fg(brand.Yellow, m.w.none))
		return b.page
	}
	m.specLine(b)
	if run.Summary != "" {
		b.blank()
		b.wrapped(run.Summary, "", brand.Concrete)
	}
	for index, step := range run.Tour {
		if !matches(m.filter, step.Title, step.Plain, step.Why, strings.Join(step.Files, " ")) {
			continue
		}
		b.blank()
		it := newItem(fmt.Sprintf("step:%d", index))
		it.step = index
		at := b.start(it)
		b.add(m.p.Fg(brand.Structure, fmt.Sprintf("%d.", index+1)) + " " + m.p.Bold(m.p.Fg(brand.Concrete, step.Title)))
		b.wrapped(strings.TrimSpace(step.Plain+" "+step.Why), "   ", brand.Muted)
		if len(step.Files) > 0 {
			b.wrapped(strings.Join(step.Files, " · "), "   ", brand.Faint)
		}
		b.end(at)
	}
	if m.filter != "" && len(b.items) == 0 {
		b.blank()
		b.add(m.p.Fg(brand.Faint, m.w.noResults))
	}
	if len(run.Screenshots) > 0 {
		b.blank()
		at := b.start(newItem("shots"))
		b.add(m.p.Fg(brand.Muted, fmt.Sprintf("%s · %d", m.w.screenshots, len(run.Screenshots))))
		for _, shot := range run.Screenshots {
			b.wrapped(shot.Caption+" · "+shot.Source, "   ", brand.Concrete)
			if shot.Command != "" {
				b.wrapped(shot.Command, "   ", brand.Faint)
			}
			if shot.Exists {
				b.wrapped(shot.Path, "   ", brand.Faint)
			} else {
				b.wrapped(m.w.shotMissing, "   ", brand.Yellow)
			}
		}
		b.end(at)
	}
	return b.page
}

// ----------------------------------------------------------------------------
// HALLAZGOS
// ----------------------------------------------------------------------------

// decisionLines son la valoración y si va a n_ein, en dos líneas para que quepan en un panel estrecho.
func (m Model) decisionLines(f Finding) (string, string) {
	p, w := m.p, m.w
	chosen := ""
	if f.Rating != nil {
		chosen = f.Rating.Verdict
	}
	verdicts := p.Fg(brand.Muted, w.valid)
	if m.view.Historical {
		label := "—"
		if chosen != "" {
			label = w.verdict[chosen]
		}
		verdicts += " " + p.Fg(brand.Concrete, label)
	} else {
		for i, verdict := range []string{"vale", "descartar", "investigar"} {
			text := fmt.Sprintf("%d %s", i+1, w.verdict[verdict])
			if verdict == chosen {
				verdicts += "  " + p.Bold(p.Fg(brand.Concrete, text))
			} else {
				verdicts += "  " + p.Fg(brand.Faint, text)
			}
		}
	}
	var pick string
	switch {
	case f.CanPick && f.Selected:
		pick = p.Bold(p.Fg(brand.Concrete, "[✓] "+w.pick))
	case f.CanPick:
		pick = p.Fg(brand.Faint, "[ ] "+w.pick)
	case f.Selected && f.Status != "resolved" && m.view.Historical:
		pick = p.Fg(brand.Muted, "✓ "+w.pick)
	default:
		pick = p.Fg(brand.Faint, "— "+w.noPick)
	}
	return verdicts, pick
}

func (m Model) eventName(event Event) string {
	if event.Integration {
		return m.w.integration
	}
	return event.Stage
}

func (m Model) findingCard(b *builder, index int) {
	p, w, f := m.p, m.w, m.view.Findings[index]
	it := newItem("f:" + f.Thread)
	it.finding = index
	at := b.start(it)
	// Cada marca lleva su color: una que cierra el suyo dejaría sin tono a las que la siguen.
	tags := []string{p.Bold(p.Fg(brand.Concrete, fmt.Sprintf("%02d", f.Number))), p.Fg(brand.Muted, w.severity[f.Severity])}
	if f.Security {
		tags = append(tags, p.Bold(p.Fg(brand.Yellow, w.security)))
	}
	tags = append(tags, p.Fg(brand.Muted, w.kind[f.Kind]))
	if f.Preexisting {
		tags = append(tags, p.Fg(brand.Concrete, w.preexisting))
	}
	tags = append(tags, p.Fg(brand.Muted, w.status[f.Status]))
	if f.Probe != nil {
		tags = append(tags, p.Fg(brand.Muted, w.probe+": "+f.Probe.Label))
	}
	b.add(strings.Join(tags, p.Fg(brand.Muted, " · ")))
	for _, line := range strings.Split(ansi.Wrap(f.Title, max(10, b.width-3), ""), "\n") {
		b.add("   " + p.Bold(p.Fg(brand.Concrete, line)))
	}
	b.wrapped(f.Plain, "   ", brand.Concrete)
	if f.EvidenceNote != nil {
		b.wrapped(*f.EvidenceNote, "   ", brand.Muted)
	}
	if f.CheckNote != nil {
		b.wrapped(*f.CheckNote, "   ", brand.Muted)
	}
	if len(f.History) > 0 {
		first, last := f.History[0], f.History[len(f.History)-1]
		b.wrapped(fmt.Sprintf("%s: %s · %s: %s (%s)", w.detected, m.eventName(first), w.lastCheck, m.eventName(last), w.event[last.Outcome]), "   ", brand.Muted)
	}
	var refs []string
	for _, citation := range f.Citations {
		refs = append(refs, citation.Ref)
	}
	if len(refs) > 0 && f.Status != "resolved" {
		b.wrapped(strings.Join(refs, " · "), "   ", brand.Faint)
	}
	verdicts, pick := m.decisionLines(f)
	reason := m.drafts[f.Thread]
	if reason == "" && f.Rating != nil && f.Rating.Reason != nil {
		reason = *f.Rating.Reason
	}
	b.add("   " + verdicts)
	b.add("   " + pick)
	if reason != "" {
		b.wrapped(w.reason+": "+reason, "   ", brand.Muted)
	}
	if m.expanded[f.Thread] {
		m.findingDetail(b, f)
	}
	b.end(at)
}

func (m Model) findingDetail(b *builder, f Finding) {
	p, w := m.p, m.w
	label := func(key, value string) {
		if value != "" {
			b.wrapped(p.Fg(brand.Muted, key+"  ")+value, "   ", brand.Concrete)
		}
	}
	b.add("   " + p.Fg(brand.Structure, "// "+w.detail))
	label(w.condition, f.Condition)
	label(w.consequence, f.Consequence)
	label(w.unproven, f.Verification)
	label(w.seenAt, short(f.HeadSHA))
	if len(f.Citations) > 0 {
		b.add("   " + p.Fg(brand.Muted, w.cited))
		for _, citation := range f.Citations {
			b.add("     " + p.Fg(brand.Faint, citation.Ref))
			b.code(citation.Text, "     ", w)
		}
	}
	if probe := f.Probe; probe != nil {
		head := w.probe + "  " + probe.Command + " · " + probe.Label
		if probe.ExitCode != nil {
			head += fmt.Sprintf(" · exit %d", *probe.ExitCode)
		}
		b.wrapped(head, "   ", brand.Muted)
		if probe.Reason != nil {
			b.wrapped(*probe.Reason, "     ", brand.Concrete)
		}
		if probe.File != nil && probe.Source != nil {
			b.add("     " + p.Fg(brand.Faint, *probe.File))
			b.code(*probe.Source, "     ", w)
		}
		if probe.Output != "" {
			b.add("     " + p.Fg(brand.Muted, w.output))
			b.code(probe.Output, "     ", w)
		}
		if base := probe.Baseline; base != nil {
			b.wrapped(fmt.Sprintf("%s · %s · %s", w.baseline, short(base.SHA), base.Label), "     ", brand.Muted)
			b.wrapped(base.Reason, "     ", brand.Concrete)
			if base.Output != "" {
				b.code(base.Output, "     ", w)
			}
		}
	}
	if len(f.History) > 0 {
		b.add("   " + p.Fg(brand.Muted, w.history))
		for _, event := range f.History {
			b.wrapped(fmt.Sprintf("%s · %s · %s %d · %s", m.eventName(event), w.event[event.Outcome], w.snapshot, event.Revision, short(event.HeadSHA)), "     ", brand.Concrete)
			if event.Note != "" {
				b.wrapped(event.Note, "       ", brand.Faint)
			}
		}
	}
}

func (m Model) findingsPage(width int) page {
	b := &builder{p: m.p, width: width}
	p, w, view := m.p, m.w, m.view
	if view.Run == nil {
		b.add(p.Fg(brand.Yellow, w.none))
		return b.page
	}
	if len(view.Findings) == 0 {
		b.add(p.Fg(brand.Concrete, w.noFindings))
	}
	for _, group := range []struct{ name, label string }{{"current", w.current}, {"unchecked", w.unchecked}, {"resolved", w.resolved}} {
		var members []int
		secure := 0
		for index, f := range view.Findings {
			refs := ""
			for _, citation := range f.Citations {
				refs += " " + citation.Ref
			}
			// Las marcas también se buscan: «seguridad» deja solo esos hallazgos.
			marks := ""
			if f.Security {
				marks += " " + w.security
			}
			if f.Preexisting {
				marks += " " + w.preexisting
			}
			if f.Group == group.name && matches(m.filter, f.Title, f.Plain, refs, marks) {
				members = append(members, index)
				if f.Security {
					secure++
				}
			}
		}
		if len(members) == 0 {
			continue
		}
		folded := group.name == "resolved" && !m.openResolved && m.filter == ""
		label := fmt.Sprintf("%s · %d", group.label, len(members))
		if secure > 0 && group.name != "resolved" {
			label += fmt.Sprintf(" · %s %d", w.security, secure)
		}
		if group.name == "resolved" {
			it := newItem("g:resolved")
			it.group = group.name
			at := b.start(it)
			if folded {
				label += " · " + w.folded
			}
			b.add(p.Fg(brand.Muted, label))
			b.end(at)
		} else {
			b.add(p.Fg(brand.Muted, label))
		}
		if folded {
			b.blank()
			continue
		}
		for _, index := range members {
			b.blank()
			m.findingCard(b, index)
		}
		b.blank()
	}
	if m.filter != "" && len(b.items) == 0 {
		b.add(p.Fg(brand.Faint, w.noResults))
	}
	// Lo que sigue a los hallazgos es un elemento más: el cursor llega a él y la página se recorre entera.
	at := b.start(newItem("notes"))
	for _, gap := range view.Run.Gaps {
		b.wrapped("· "+w.gap+": "+gap, "", brand.Muted)
	}
	for _, skipped := range view.Run.Skipped {
		b.wrapped("· "+w.skipped+": "+skipped, "", brand.Faint)
	}
	if len(view.Run.Rejected) > 0 {
		b.wrapped("· "+w.rejected(len(view.Run.Rejected)), "", brand.Faint)
		for _, rejected := range view.Run.Rejected {
			b.wrapped(rejected, "   ", brand.Faint)
		}
	}
	b.close(at)
	return b.page
}

// ----------------------------------------------------------------------------
// CAMBIOS
// ----------------------------------------------------------------------------

func (m Model) fileOpen(index int) bool {
	if open, ok := m.folds[index]; ok {
		return open
	}
	return m.view.Files[index].Open
}

func (m Model) changesPage(width int) page {
	b := &builder{p: m.p, width: width}
	p, w, view := m.p, m.w, m.view
	if view.Run == nil {
		b.add(p.Fg(brand.Yellow, w.none))
		return b.page
	}
	if view.Truncated {
		b.add(p.Fg(brand.Yellow, w.truncated))
		b.blank()
	}
	for index, file := range view.Files {
		if !matches(m.filter, file.Path) {
			continue
		}
		it := newItem(fmt.Sprintf("file:%d", index))
		it.file = index
		at := b.start(it)
		count := fmt.Sprintf("+%d −%d", file.Added, file.Removed)
		if file.Marks > 0 {
			count += fmt.Sprintf(" · %d ▸", file.Marks)
		}
		head := p.Bold(p.Fg(brand.Concrete, file.Path)) + "  " + p.Fg(brand.Muted, count)
		open := m.fileOpen(index)
		if !open {
			head += p.Fg(brand.Faint, " · "+w.folded)
		}
		b.add(head)
		b.end(at)
		if open {
			if len(file.Rows) == 0 {
				b.add("  " + p.Fg(brand.Faint, w.noLines))
			}
			for r, row := range file.Rows {
				it := newItem(fmt.Sprintf("row:%d:%d", index, r))
				it.file, it.row = index, r
				at := b.start(it)
				b.add(difftext.Render(m.p, row, width-2))
				b.end(at)
			}
		}
		b.blank()
	}
	if m.filter != "" && len(b.items) == 0 {
		b.add(p.Fg(brand.Faint, w.noResults))
	}
	return b.page
}

// ----------------------------------------------------------------------------
// CADENA
// ----------------------------------------------------------------------------

func (m Model) chainPage(width int) page {
	b := &builder{p: m.p, width: width}
	p, w, chain := m.p, m.w, m.view.Chain
	if chain == nil {
		return b.page
	}
	b.add(p.Bold(p.Fg(brand.Concrete, chain.Name)) + p.Fg(brand.Muted, fmt.Sprintf(" · %s %d", w.snapshot, chain.Revision)))
	if chain.Complete {
		b.add(p.Fg(brand.Concrete, w.integrated))
	} else {
		b.add(p.Fg(brand.Yellow, w.partial))
		if last := chain.LastReviewed; last != nil {
			b.wrapped(fmt.Sprintf("%s: %s · %s %d · %s", w.lastCheck, last.Stage, w.snapshot, last.Revision, short(last.HeadSHA)), "", brand.Muted)
		}
	}
	if len(chain.Drift) > 0 {
		b.wrapped(w.drift+" "+strings.Join(chain.Drift, ", "), "", brand.Yellow)
	}
	for index, stage := range chain.Stages {
		b.blank()
		it := newItem(fmt.Sprintf("stage:%d", index))
		it.stage = index
		at := b.start(it)
		name := stage.Name
		if stage.Kind == "integration" {
			name = w.integration
		}
		b.add(p.Fg(brand.Structure, fmt.Sprintf("%d.", index+1)) + " " + p.Bold(p.Fg(brand.Concrete, name)) +
			p.Fg(brand.Muted, fmt.Sprintf(" · %s · %s → %s", w.stageStatus[stage.Status], short(stage.BaseSHA), short(stage.HeadSHA))))
		if stage.PRURL != nil {
			b.add("   " + p.Fg(brand.Faint, m.link(*stage.PRURL, "PR")))
		}
		if stage.Error != nil {
			b.wrapped(*stage.Error, "   ", brand.Yellow)
		}
		b.end(at)
	}
	return b.page
}

// ----------------------------------------------------------------------------
// PANTALLA
// ----------------------------------------------------------------------------

func (m Model) tabs() []int {
	tabs := []int{tabTour, tabFindings, tabChanges}
	if m.view.Chain != nil {
		tabs = append(tabs, tabChain)
	}
	return tabs
}

// La tira de vistas es la cuarta línea de la cabecera contando desde abajo; el clic la busca ahí.
const (
	tabGap          = "   "
	tabStripFromEnd = 4
)

// modelName quita el proveedor: en la cabecera basta con el nombre del modelo.
func modelName(id string) string {
	if at := strings.LastIndex(id, "/"); at >= 0 {
		return id[at+1:]
	}
	return id
}

func (m Model) tabLabel(tab int) string {
	label := m.w.tabs[tab]
	switch tab {
	case tabFindings:
		label += fmt.Sprintf(" %d", len(m.view.Findings))
	case tabChanges:
		label += fmt.Sprintf(" %d", len(m.view.Files))
	}
	return label
}

func (m Model) headerLines(total int) []string {
	p, w, view := m.p, m.w, m.view
	name := view.Session.Branch
	if view.Chain != nil {
		name = w.chain + " · " + view.Chain.Name
	}
	left := "  " + p.Wordmark() + "   " + p.Fg(brand.Muted, "revisor")
	right := ansi.Truncate(view.Session.Name+" · "+name, max(0, total-ansi.StringWidth(left)-4), "…")
	lines := []string{left + strings.Repeat(" ", max(1, total-ansi.StringWidth(left)-ansi.StringWidth(right)-2)) + p.Fg(brand.Faint, right), ""}
	lines = append(lines, "  "+p.Heading(0, w.title+" · "+name))
	var meta []string
	if run := view.Run; run != nil {
		meta = append(meta, "head "+short(run.HeadSHA), "base "+short(run.BaseSHA))
		if run.Model != "" {
			meta = append(meta, strings.TrimSpace(modelName(run.Model)+" "+run.Thinking))
		}
	}
	meta = append(meta, w.reviews(view.Runs.Count), view.Runs.Usage)
	if view.Session.PRURL != nil {
		meta = append(meta, m.link(*view.Session.PRURL, "PR"))
	}
	lines = append(lines, "  "+p.Fg(brand.Muted, strings.Join(meta, " · ")))
	if run := view.Run; run != nil && run.Fallback != nil {
		note := w.modelFallback(modelName(run.Model), run.Fallback.Requested, run.Fallback.Reason)
		// Entera aunque ocupe dos líneas: el motivo es lo que dice cómo recuperar el modelo elegido.
		for _, line := range strings.Split(ansi.Wrap(note, max(10, min(total-2, textWidth)), ""), "\n") {
			lines = append(lines, "  "+p.Fg(brand.Yellow, line))
		}
	}
	if view.Historical {
		label := ""
		if view.ReviewLabel != nil {
			label = " · " + view.ReviewLabel.Name
		} else if view.Run != nil {
			label = " · " + short(view.Run.HeadSHA)
		}
		lines = append(lines, "  "+p.Fg(brand.Yellow, w.historical+label))
	}
	if latest := view.Latest; latest != nil {
		switch latest.Status {
		case "running":
			line := w.running
			if m.progress != nil && m.progress.Status == "running" {
				activity := ""
				if m.progress.Activity != nil {
					activity = *m.progress.Activity
				}
				line = w.reviewing(elapsed(m.progress.Started, m.now()), activity)
			}
			lines = append(lines, "  "+p.Fg(brand.Yellow, ansi.Truncate("▸ "+line, total-2, "…")))
		case "done":
		default:
			reason := w.stageStatus[latest.Status]
			if latest.Error != nil {
				reason = *latest.Error
			}
			lines = append(lines, "  "+p.Fg(brand.Yellow, ansi.Truncate(w.failed(reason), total-2, "…")))
		}
	}
	var strip []string
	for _, tab := range m.tabs() {
		label := m.tabLabel(tab)
		if tab == m.tab {
			strip = append(strip, p.Bold(p.Fg(brand.Concrete, label)))
		} else {
			strip = append(strip, p.Fg(brand.Faint, label))
		}
	}
	lines = append(lines, "", "  "+strings.Join(strip, tabGap), "")
	titles := [4]string{w.tour, w.findings, w.changes, w.chain}
	lines = append(lines, "  "+p.Heading(m.tab+1, titles[m.tab]), "")
	return lines
}

func (m Model) footerLines(total int) []string {
	p, w := m.p, m.w
	status := ""
	switch {
	case m.reviewAsk:
		status = p.Bold(p.Fg(brand.Yellow, w.confirmReview))
	case m.confirm != "":
		status = p.Bold(p.Fg(brand.Yellow, w.confirm(m.phrase(), m.confirm)))
	case m.input != nil:
		status = p.Fg(brand.Muted, w.reasonDraft+": ") + p.Fg(brand.Concrete, m.input.text) + p.Fg(brand.Yellow, "█")
	case m.searching:
		status = p.Fg(brand.Muted, w.filter+": ") + p.Fg(brand.Concrete, m.filter) + p.Fg(brand.Yellow, "█")
	case m.message != "":
		color := brand.Concrete
		if m.messageError {
			color = brand.Removed
		}
		status = p.Fg(color, m.message)
	case m.view.Historical:
		status = p.Fg(brand.Muted, w.historical)
	default:
		color := brand.Muted
		if m.view.Picked > 0 {
			color = brand.Concrete
		}
		status = p.Fg(color, w.picked(m.view.Picked))
		if m.filter != "" {
			status += p.Fg(brand.Faint, " · "+w.filter+": "+m.filter)
		}
	}
	keys := w.keys[m.tab]
	switch {
	case m.confirm != "" || m.reviewAsk:
		keys = w.keysConfirm
	case m.input != nil || m.searching:
		keys = w.keysInput
	case m.help:
		keys = w.keysHelp
	}
	return []string{m.hiddenLine(), "  " + ansi.Truncate(status, total-2, "…"), "  " + p.Fg(brand.Faint, ansi.Truncate(keys, total-2, "…"))}
}

// hiddenLine dice cuántas líneas de la página quedan por encima y por debajo de la ventana.
func (m Model) hiddenLine() string {
	if !m.loaded || m.help {
		return ""
	}
	up := m.scroll[m.tab]
	down := len(m.page(m.tab).lines) - up - m.room()
	var parts []string
	if up > 0 {
		parts = append(parts, fmt.Sprintf("↑ %d", up))
	}
	if down > 0 {
		parts = append(parts, fmt.Sprintf("↓ %d", down))
	}
	if len(parts) == 0 {
		return ""
	}
	return "  " + m.p.Fg(brand.Faint, strings.Join(parts, " · ")+" "+m.w.moreLines)
}

// screen compone cabecera, la ventana de la página y el pie, rellenando el alto.
func (m Model) screen() string {
	total := m.total()
	if !m.loaded {
		message := m.w.loading
		if m.loadError != "" {
			message = m.loadError
		}
		return "\n  " + m.p.Wordmark() + "   " + m.p.Fg(brand.Muted, message) + "\n"
	}
	header := m.headerLines(total)
	for i, line := range header {
		header[i] = ansi.Truncate(line, total, "…")
	}
	footer := m.footerLines(total)
	room := m.contentHeight(len(header), len(footer))
	var body []string
	if m.help {
		for _, line := range m.w.help {
			body = append(body, "  "+m.p.Fg(brand.Concrete, line))
		}
	} else {
		pg := m.page(m.tab)
		cursor := m.cursor[m.tab]
		focus := -1
		if cursor >= 0 && cursor < len(pg.items) {
			focus = pg.items[cursor].line
		}
		top := m.scroll[m.tab]
		for i := top; i < len(pg.lines) && i < top+room; i++ {
			line := ansi.Truncate(pg.lines[i], total, "…")
			if i == focus {
				line = m.p.Fg(brand.Yellow, "▸") + strings.TrimPrefix(line, " ")
				if m.p.Color {
					line += strings.Repeat(" ", max(0, total-ansi.StringWidth(line)))
					line = m.p.Bg(brand.FocusBand, line)
				}
			}
			body = append(body, line)
		}
	}
	for len(body) < room {
		body = append(body, "")
	}
	return strings.Join(append(append(header, body...), footer...), "\n")
}

// Printed pinta una vez, sin color ni cursor, lo que hace falta para decidir: qué cambia, los
// hallazgos y la cadena. El diff se queda en la TUI: entero no cabe en la salida de un script.
func Printed(view View, width int) string {
	m := New(nil, view.Session.ID, brand.Painter{})
	m.width = width
	m.applyView(view, false)
	header := m.headerLines(m.total())
	// Sin pestañas: fuera la tira de vistas y el título de la vista activa.
	lines := append([]string(nil), header[:len(header)-5]...)
	titles := [4]string{m.w.tour, m.w.findings, m.w.changes, m.w.chain}
	for _, tab := range m.tabs() {
		if tab == tabChanges {
			continue
		}
		lines = append(lines, "", "  "+m.p.Heading(tab+1, titles[tab]), "")
		for _, line := range m.page(tab).lines {
			lines = append(lines, strings.TrimRight(line, " "))
		}
	}
	return strings.Join(lines, "\n") + "\n"
}
