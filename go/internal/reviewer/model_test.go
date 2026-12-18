package reviewer

import (
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/brand"
)

// ----------------------------------------------------------------------------
// Dobles y utilidades
// ----------------------------------------------------------------------------

func ptr[T any](value T) *T { return &value }

func sampleView() View {
	head, base := strings.Repeat("b", 40), strings.Repeat("a", 40)
	long := make([]Row, 0, 80)
	for i := 1; i <= 80; i++ {
		long = append(long, Row{Kind: "added", Text: fmt.Sprintf("line %d", i), After: ptr(i)})
	}
	return View{
		Schema: Schema, Lang: "es", Version: "v1",
		Session: Session{ID: "s1", Repo: "/repo/demo", Name: "demo", Branch: "feat/clip", PRURL: ptr("https://example.test/pr/1")},
		Run: &Run{ID: "r2", BaseSHA: base, HeadSHA: head, Summary: "Recorta el texto.",
			Spec: &Spec{Source: "head", Path: "docs/work/x.md"},
			Tour: []TourStep{{Title: "El recorte", Plain: "Ahora corta a tres.", Why: "Los nombres se ven cortados.", Files: []string{"text.ts"}}},
			Gaps: []string{"no hay tests"}, Skipped: []string{"e2e de Windows"}, Rejected: []string{"sin citas"},
			Screenshots: []Shot{{Name: "a.png", Caption: "Menú a 240 px", Command: "bun e2e", Source: ".test-artifacts/menu.png", Path: "/runs/r2/screenshots/a.png", Exists: true},
				{Name: "b.png", Caption: "Borrada", Source: "x.png", Path: "/runs/r2/screenshots/b.png"}}},
		Runs: Runs{Count: 2, Usage: "0,40 $ · estimado parcial"},
		Findings: []Finding{
			{ID: "f1", Thread: "f1", Number: 1, Group: "current", Status: "new", Kind: "bug", Severity: "high", Title: "Corta nombres largos",
				Plain: "Un nombre largo se ve cortado.", Condition: "si el texto es largo", Consequence: "se corta", HeadSHA: head,
				Rating: &Rating{Verdict: "vale"}, Selected: true, CanPick: true,
				Citations: []Citation{{Ref: "text.ts@bbbbbbb:L2", Path: "text.ts", SHA: head, Start: 2, End: 2, Text: "  return text.slice(0, 3);", File: ptr(0), Row: ptr(3)}},
				Probe: &Probe{Command: "bash p.sh", State: "reproduced", Label: "fallo reproducido", ExitCode: ptr(1), Output: "falló",
					Baseline: &Baseline{SHA: base, Label: "comprobación superada", Reason: "la base no corta", Output: "ok"}}},
			{ID: "f2", Thread: "f2", Number: 2, Group: "unchecked", Status: "unchecked", Kind: "smell", Severity: "low", Title: "Sin elegir",
				Plain: "Algo menor.", Rating: &Rating{Verdict: "descartar"},
				Probe:        &Probe{Command: "bash q.sh", State: "inconclusive", Label: "resultado inconcluso"},
				EvidenceNote: ptr("Sonda histórica sin resultado explícito de la condición comprobada.")},
			{ID: "f3", Thread: "f3", Number: 3, Group: "resolved", Status: "resolved", Kind: "risk", Severity: "medium", Title: "Arreglado",
				Plain: "Ya no corta.", CheckNote: ptr("ya no corta")},
		},
		Files: []File{
			{Path: "text.ts", Added: 1, Removed: 1, Marks: 1, Open: true, Rows: []Row{
				{Kind: "hunk", Text: "export function clip"},
				{Kind: "same", Text: "export function clip(text: string): string {", Before: ptr(1), After: ptr(1)},
				{Kind: "removed", Text: "  return text;", Before: ptr(2)},
				{Kind: "added", Text: "  return text.slice(0, 3);", After: ptr(2), Cited: true, Marks: []int{1}},
			}},
			{Path: "long.ts", Added: 80, Rows: long},
		},
		Picked: 1,
	}
}

type fakeClient struct {
	view  View
	calls []string
	fail  error
	found *Found
}

func (c *fakeClient) Find(project, chain string) (Found, error) {
	if c.found != nil {
		return *c.found, nil
	}
	return Found{Session: ptr("s1"), Name: "feat/clip"}, nil
}

func (c *fakeClient) Progress(run string) (Progress, error) {
	return Progress{Status: "running", Started: "2026-12-03T10:00:00Z", Activity: ptr("bash · bun test")}, nil
}
func (c *fakeClient) Version(session string) (string, error) { return c.view.Version, nil }
func (c *fakeClient) Close() error                           { return nil }

func (c *fakeClient) View(session, run string) (View, error) {
	c.calls = append(c.calls, "view:"+run)
	view := c.view
	if run != "" {
		view.Historical, view.ReviewLabel = true, &ReviewLabel{Name: "PR 1", Revision: 1}
		view.Findings = append([]Finding(nil), view.Findings...)
		for i := range view.Findings {
			view.Findings[i].CanPick = false
		}
	}
	return view, nil
}

func (c *fakeClient) find(id string) *Finding {
	for i := range c.view.Findings {
		if c.view.Findings[i].ID == id {
			return &c.view.Findings[i]
		}
	}
	return nil
}

func (c *fakeClient) Rate(id, verdict, reason string) (View, error) {
	c.calls = append(c.calls, fmt.Sprintf("rate:%s:%s:%s", id, verdict, reason))
	if c.fail != nil {
		return View{}, c.fail
	}
	c.find(id).Rating = &Rating{Verdict: verdict, Reason: ptr(reason)}
	c.view.Version += "+"
	return c.view, nil
}

func (c *fakeClient) Select(id string, selected bool) (View, error) {
	c.calls = append(c.calls, fmt.Sprintf("select:%s:%v", id, selected))
	c.find(id).Selected = selected
	c.view.Picked = 0
	for _, f := range c.view.Findings {
		if f.Selected && f.Status != "resolved" {
			c.view.Picked++
		}
	}
	c.view.Version += "+"
	return c.view, nil
}

// drain ejecuta las órdenes que producen mensajes del cliente; las esperas del sondeo no se lanzan.
func drain(m Model, cmd tea.Cmd) Model {
	for cmd != nil {
		msg := cmd()
		if batch, ok := msg.(tea.BatchMsg); ok {
			for _, each := range batch {
				m = drain(m, each)
			}
			return m
		}
		switch msg.(type) {
		case loadedMsg, appliedMsg, versionMsg, checkedMsg, progressMsg, foundMsg, reviewDoneMsg, editorMsg:
		default:
			return m
		}
		next, again := m.Update(msg)
		m, cmd = next.(Model), again
	}
	return m
}

func open(t *testing.T, view View) (Model, *fakeClient) {
	t.Helper()
	client := &fakeClient{view: view}
	m := New(client, "s1", brand.Painter{})
	next, _ := m.Update(tea.WindowSizeMsg{Width: 120, Height: 60})
	m = next.(Model)
	return drain(m, m.load("", false)), client
}

func keyOf(name string) tea.KeyPressMsg {
	switch name {
	case "enter":
		return tea.KeyPressMsg{Code: tea.KeyEnter}
	case "esc":
		return tea.KeyPressMsg{Code: tea.KeyEscape}
	case "tab":
		return tea.KeyPressMsg{Code: tea.KeyTab}
	case "shift+tab":
		return tea.KeyPressMsg{Code: tea.KeyTab, Mod: tea.ModShift}
	case "backspace":
		return tea.KeyPressMsg{Code: tea.KeyBackspace}
	case "space":
		return tea.KeyPressMsg{Code: tea.KeySpace, Text: " "}
	case "ctrl+o", "ctrl+d", "ctrl+u":
		return tea.KeyPressMsg{Code: rune(name[len(name)-1]), Mod: tea.ModCtrl}
	}
	r := []rune(name)[0]
	return tea.KeyPressMsg{Code: r, Text: name}
}

func press(m Model, keys ...string) Model {
	for _, name := range keys {
		next, cmd := m.Update(keyOf(name))
		m = drain(next.(Model), cmd)
	}
	return m
}

func typeText(m Model, text string) Model {
	for _, r := range text {
		if r == ' ' {
			m = press(m, "space")
			continue
		}
		m = press(m, string(r))
	}
	return m
}

func screen(m Model) string { return m.screen() }

func focused(t *testing.T, m Model) string {
	t.Helper()
	it, ok := m.current()
	if !ok {
		t.Fatal("sin elemento enfocado")
	}
	return it.key
}

// ----------------------------------------------------------------------------
// Pintura
// ----------------------------------------------------------------------------

func TestFindingShowsItsEvidenceAndKeepsTheTechnicalDetailFolded(t *testing.T) {
	m, _ := open(t, sampleView())
	shown := screen(m)
	for _, want := range []string{
		"// 000  REVISIÓN · feat/clip", "head bbbbbbb · base aaaaaaa · 2 revisiones · 0,40 $ · estimado parcial · PR https://example.test/pr/1",
		"// 002  HALLAZGOS", "vigentes · 1", "01 · alto · fallo · nuevo · sonda: fallo reproducido", "Corta nombres largos",
		"Un nombre largo se ve cortado.", "text.ts@bbbbbbb:L2", "[✓] enviar a n_ein", "1 vale  2 descartar  3 investigar",
		"sin comprobar en la última revisión · 1", "Sonda histórica sin resultado", "— no se envía", "resueltos · 1 · plegado · enter abre",
		"· pendiente: no hay tests", "· omitido por la suite (esperado): e2e de Windows", "· apartados: 1 (sin citas válidas o mal formados)",
		"1 para corregir · a se lo pasa a n_ein",
	} {
		if !strings.Contains(shown, want) {
			t.Fatalf("falta %q en:\n%s", want, shown)
		}
	}
	if strings.Contains(shown, "si el texto es largo") || strings.Contains(shown, "Ya no corta.") {
		t.Fatalf("lo técnico y lo resuelto empiezan plegados:\n%s", shown)
	}
	opened := screen(press(m, "enter"))
	for _, want := range []string{"condición  si el texto es largo", "consecuencia  se corta", "│   return text.slice(0, 3);",
		"sonda  bash p.sh · fallo reproducido · exit 1", "comprobación en la base · aaaaaaa · comprobación superada", "la base no corta"} {
		if !strings.Contains(opened, want) {
			t.Fatalf("el detalle abierto no muestra %q:\n%s", want, opened)
		}
	}
}

func TestModelTextCannotDriveTheTerminal(t *testing.T) {
	view := sampleView()
	view.Findings[0].Title = "Corta\x1b]52;c;aGk=\a nombres\u202e"
	view.Files[0].Rows[3].Text = "x\x1b[2J\x1b[H"
	view.Findings[0].Probe.Output = "ok\u009b31m\xff"
	clean(&view)
	m, _ := open(t, view)
	m = press(m, "enter")
	for _, tab := range []int{tabFindings, tabChanges} {
		m.tab = tab
		m.invalidate()
		if shown := screen(m); strings.ContainsAny(shown, "\x1b\a\u202e\u009b") || strings.Contains(shown, "[2J") {
			t.Fatalf("una secuencia del modelo llega a la terminal: %q", shown)
		}
	}
	if view.Findings[0].Title != "Corta nombres" {
		t.Fatalf("título limpio: %q", view.Findings[0].Title)
	}
}

func TestASecurityFindingSaysSoAndWhetherTheBranchBroughtIt(t *testing.T) {
	view := sampleView()
	view.Findings[0].Security = true
	m, _ := open(t, view)
	shown := screen(m)
	if !strings.Contains(shown, "01 · alto · seguridad · fallo · nuevo · sonda: fallo reproducido") || !strings.Contains(shown, "vigentes · 1 · seguridad 1") {
		t.Fatalf("el hallazgo y su grupo dicen que es de seguridad:\n%s", shown)
	}
	if strings.Contains(shown, "ya estaba") {
		t.Fatalf("lo que trae la rama no lleva la marca de anterior:\n%s", shown)
	}
	view.Findings[0].Preexisting = true
	m, _ = open(t, view)
	if shown = screen(m); !strings.Contains(shown, "01 · alto · seguridad · fallo · ya estaba antes de la rama · nuevo") {
		t.Fatalf("una vulnerabilidad heredada se distingue de las de la rama:\n%s", shown)
	}
	if printed := Printed(view, 120); !strings.Contains(printed, "seguridad · fallo · ya estaba antes de la rama") {
		t.Fatalf("también en la pasada sin TUI:\n%s", printed)
	}
	// El filtro encuentra los de seguridad por su marca.
	m = typeText(press(m, "/"), "seguridad")
	if shown = screen(press(m, "enter")); !strings.Contains(shown, "Corta nombres largos") || strings.Contains(shown, "sin comprobar en la última revisión") {
		t.Fatalf("filtrar por «seguridad» deja solo esos hallazgos:\n%s", shown)
	}
	// Sin ninguno, ni el grupo ni las tarjetas lo nombran.
	m, _ = open(t, sampleView())
	if shown = screen(m); strings.Contains(shown, "seguridad") {
		t.Fatalf("una revisión sin hallazgos de seguridad no los menciona:\n%s", shown)
	}
	english := sampleView()
	english.Lang, english.Findings[0].Security, english.Findings[0].Preexisting = "en", true, true
	m, _ = open(t, english)
	if shown = screen(m); !strings.Contains(shown, "security · bug · already there before the branch") {
		t.Fatalf("en inglés con sus palabras:\n%s", shown)
	}
}

func TestHeaderNamesTheModelThatReviewedAndAFallback(t *testing.T) {
	view := sampleView()
	view.Run.Model, view.Run.Thinking = "claude-bridge/claude-fable-5-2", "high"
	m, _ := open(t, view)
	shown := screen(m)
	if !strings.Contains(shown, "base aaaaaaa · claude-fable-5-2 high · 2 revisiones") || strings.Contains(shown, "respaldo") {
		t.Fatalf("la cabecera nombra el modelo que revisó:\n%s", shown)
	}
	view.Run.Model = "openai-codex/gpt-6.2-sol"
	view.Run.Fallback = &Fallback{Requested: "claude-bridge/claude-fable-5-2", Reason: "el puente de Claude no está instalado"}
	m, _ = open(t, view)
	want := "revisó gpt-6.2-sol, el modelo de respaldo: claude-bridge/claude-fable-5-2 no estaba disponible (el puente de Claude no está instalado)"
	joined := func(text string) string { return strings.Join(strings.Fields(text), " ") }
	if shown = screen(m); !strings.Contains(shown, "gpt-6.2-sol high") || !strings.Contains(joined(shown), want) {
		t.Fatalf("la cabecera dice que revisó el respaldo y por qué, sin cortarlo:\n%s", shown)
	}
	if printed := Printed(view, 80); !strings.Contains(joined(printed), want) {
		t.Fatalf("también en la pasada sin TUI:\n%s", printed)
	}
	// Las líneas de más no descolocan lo que el clic busca en la cabecera.
	rows := strings.Split(screen(m), "\n")
	for y, row := range rows {
		if x := strings.Index(row, "cambios 2"); x >= 0 {
			next, _ := m.Update(tea.MouseClickMsg{Button: tea.MouseLeft, X: len([]rune(row[:x])) + 1, Y: y})
			if next.(Model).tab != tabChanges {
				t.Fatal("el clic sigue encontrando la tira de vistas")
			}
		}
	}
	// Una revisión anterior a este campo no inventa un modelo.
	view.Run.Model, view.Run.Thinking, view.Run.Fallback = "", "", nil
	m, _ = open(t, view)
	if shown = screen(m); !strings.Contains(shown, "base aaaaaaa · 2 revisiones") {
		t.Fatalf("sin modelo guardado la cabecera queda como antes:\n%s", shown)
	}
}

func TestSpecificationLineSaysWhatTheChangeWasJudgedAgainst(t *testing.T) {
	cases := []struct {
		spec Spec
		want string
	}{
		{Spec{Source: "head", Path: "WORK.md"}, "especificación: WORK.md del head"},
		{Spec{Source: "worktree", Path: "WORK.md", Modified: ptr("2026-11-02 13:16")}, "especificación: WORK.md del árbol de trabajo, fuera de git · modificado 2026-11-02 13:16"},
		{Spec{Source: "none", Note: "no hay WORK.md en el head ni en el árbol de trabajo"}, "sin especificación: no hay WORK.md en el head ni en el árbol de trabajo"},
	}
	for _, item := range cases {
		view := sampleView()
		view.Run.Spec = &item.spec
		m, _ := open(t, view)
		m.tab = tabTour
		if shown := screen(m); !strings.Contains(shown, item.want) {
			t.Fatalf("falta %q:\n%s", item.want, shown)
		}
	}
}

func TestTourShowsTheStepsAndScreenshots(t *testing.T) {
	m, _ := open(t, sampleView())
	m = press(m, "tab", "tab")
	shown := screen(m)
	for _, want := range []string{"// 001  QUÉ CAMBIA", "Recorta el texto.", "1. El recorte", "Ahora corta a tres. Los nombres se ven cortados.",
		"capturas · 2", "Menú a 240 px · .test-artifacts/menu.png", "bun e2e", "/runs/r2/screenshots/a.png", "la imagen ya no está en la carpeta de la revisión"} {
		if !strings.Contains(shown, want) {
			t.Fatalf("falta %q:\n%s", want, shown)
		}
	}
	m = press(m, "enter")
	if m.tab != tabChanges || focused(t, m) != "file:0" {
		t.Fatalf("un paso lleva a su primer archivo: %d %s", m.tab, focused(t, m))
	}
}

func TestEnglishUsesItsOwnWords(t *testing.T) {
	view := sampleView()
	view.Lang = "en"
	m, _ := open(t, view)
	m = press(m, "tab", "tab")
	if shown := screen(m); !strings.Contains(shown, "WHAT CHANGES") || !strings.Contains(shown, "2 reviews") {
		t.Fatalf("vista en inglés:\n%s", shown)
	}
}

func TestDiffShowsCountsMarksAndFoldsLongFiles(t *testing.T) {
	m, _ := open(t, sampleView())
	m = press(m, "tab")
	shown := screen(m)
	for _, want := range []string{"// 003  CAMBIOS", "text.ts  +1 −1 · 1 ▸", "+   return text.slice(0, 3);", "▸ 01", "−   return text;",
		"long.ts  +80 −0 · plegado · enter abre"} {
		if !strings.Contains(shown, want) {
			t.Fatalf("falta %q:\n%s", want, shown)
		}
	}
	if strings.Contains(shown, "line 1") {
		t.Fatal("un archivo largo sin marcas empieza plegado")
	}
	m = press(m, "]", "enter")
	if !strings.Contains(screen(m), "line 1") {
		t.Fatalf("enter abre el archivo:\n%s", screen(m))
	}
	view := sampleView()
	view.Truncated = true
	m, _ = open(t, view)
	if shown := screen(press(m, "tab")); !strings.Contains(shown, "el diff no cabía entero") {
		t.Fatalf("un diff cortado lo dice:\n%s", shown)
	}
}

func TestNoticesForARunningOrFailedReviewAndHistoricalEvidence(t *testing.T) {
	view := sampleView()
	view.Latest = &Latest{ID: "r3", Status: "running"}
	m, _ := open(t, view)
	if !strings.Contains(screen(m), "hay una revisión en curso") {
		t.Fatalf("revisión en curso:\n%s", screen(m))
	}
	view.Latest = &Latest{ID: "r3", Status: "failed", Error: ptr("tiempo agotado (25 min)")}
	m, _ = open(t, view)
	if !strings.Contains(screen(m), "la última revisión no terminó: tiempo agotado (25 min)") {
		t.Fatalf("revisión fallida:\n%s", screen(m))
	}
	view.Latest = &Latest{ID: "r3", Status: "cancelled"}
	m, _ = open(t, view)
	if !strings.Contains(screen(m), "la última revisión no terminó: cancelado") {
		t.Fatalf("una cancelación sin motivo usa la palabra del idioma:\n%s", screen(m))
	}
	view = sampleView()
	view.Run = nil
	view.Findings = nil
	m, _ = open(t, view)
	if !strings.Contains(screen(m), "esta rama todavía no tiene una revisión terminada") {
		t.Fatalf("sin revisión terminada:\n%s", screen(m))
	}
}

// ----------------------------------------------------------------------------
// Decisiones
// ----------------------------------------------------------------------------

func TestReasonIsSavedWithTheRatingOrKeptUntilOneIsChosen(t *testing.T) {
	view := sampleView()
	view.Findings[0].Rating = &Rating{Verdict: "vale", Reason: ptr("antes")}
	m, client := open(t, view)
	m = press(m, "m", "ctrl+u")
	m = typeText(m, "lo veo")
	m = press(m, "enter")
	if got := client.calls[len(client.calls)-1]; got != "rate:f1:vale:lo veo" || m.message != "motivo guardado" {
		t.Fatalf("con valoración, el motivo se guarda con ella: %s · %q", got, m.message)
	}
	client.view.Findings[0].Rating = nil
	m = press(m, "r")
	m = press(m, "m")
	m = typeText(m, "falta probarlo")
	m = press(m, "enter")
	if last := client.calls[len(client.calls)-1]; strings.HasPrefix(last, "rate") {
		t.Fatalf("sin valoración no se escribe nada todavía: %s", last)
	}
	if !strings.Contains(screen(m), "motivo: falta probarlo") || !strings.Contains(m.message, "motivo guardado para cuando valores") {
		t.Fatalf("el borrador se ve y se explica:\n%s", screen(m))
	}
	m = press(m, "3")
	if got := client.calls[len(client.calls)-1]; got != "rate:f1:investigar:falta probarlo" {
		t.Fatalf("la valoración lleva el borrador: %s", got)
	}
	if _, ok := m.drafts["f1"]; ok {
		t.Fatal("el borrador se borra al guardarse")
	}
}

func TestOnlyOpenFindingsCanBeSentToNein(t *testing.T) {
	m, client := open(t, sampleView())
	m = press(m, "space")
	if got := client.calls[len(client.calls)-1]; got != "select:f1:false" || m.view.Picked != 0 {
		t.Fatalf("espacio quita la selección: %s %d", got, m.view.Picked)
	}
	if !strings.Contains(screen(m), "espacio marca «enviar a n_ein» en lo que quieras corregir") {
		t.Fatalf("sin selección, el pie explica cómo elegir:\n%s", screen(m))
	}
	calls := len(client.calls)
	m = press(m, "j", "space")
	if len(client.calls) != calls || m.message != "lo descartado no se envía a corregir" {
		t.Fatalf("lo descartado no se envía: %v %q", client.calls[calls:], m.message)
	}
	m = press(m, "j", "enter", "j", "x")
	if focused(t, m) != "f:f3" || len(client.calls) != calls || m.message != "lo resuelto ya no se envía" {
		t.Fatalf("lo resuelto tampoco: %s %v %q", focused(t, m), client.calls[calls:], m.message)
	}
}

func TestAFailedDecisionIsShownAndKeepsTheView(t *testing.T) {
	m, client := open(t, sampleView())
	client.fail = errors.New("un hallazgo descartado no se puede enviar a corregir")
	m = press(m, "2")
	if !m.messageError || !strings.Contains(screen(m), "un hallazgo descartado no se puede enviar a corregir") || m.view.Findings[0].Rating.Verdict != "vale" {
		t.Fatalf("el error del revisor se enseña sin perder la vista: %q", m.message)
	}
}

// ----------------------------------------------------------------------------
// Navegación
// ----------------------------------------------------------------------------

func TestCitationJumpsToItsLineAndCtrlOComesBack(t *testing.T) {
	m, _ := open(t, sampleView())
	m = press(m, "c")
	if m.tab != tabChanges || focused(t, m) != "row:0:3" {
		t.Fatalf("c lleva a la línea citada: %d %s", m.tab, focused(t, m))
	}
	m = press(m, "ctrl+o")
	if m.tab != tabFindings || focused(t, m) != "f:f1" {
		t.Fatalf("ctrl+o vuelve al hallazgo: %d %s", m.tab, focused(t, m))
	}
	m = press(m, "tab", "g", "n")
	if focused(t, m) != "row:0:3" {
		t.Fatalf("n va a la siguiente marca: %s", focused(t, m))
	}
	m = press(m, "enter")
	if m.tab != tabFindings || focused(t, m) != "f:f1" {
		t.Fatalf("enter sobre una marca abre su hallazgo: %d %s", m.tab, focused(t, m))
	}
	m = press(m, "j", "c")
	if m.message != "este hallazgo no cita líneas" {
		t.Fatalf("sin citas lo dice: %q", m.message)
	}
}

func TestFilterNarrowsTheViewUntilEsc(t *testing.T) {
	m, _ := open(t, sampleView())
	m = press(m, "/")
	m = typeText(m, "elegir")
	m = press(m, "enter")
	shown := screen(m)
	if strings.Contains(shown, "Corta nombres largos") || !strings.Contains(shown, "Sin elegir") || !strings.Contains(shown, "filtro: elegir") {
		t.Fatalf("el filtro deja lo que coincide:\n%s", shown)
	}
	if shown := screen(press(m, "esc")); !strings.Contains(shown, "Corta nombres largos") {
		t.Fatalf("esc limpia el filtro:\n%s", shown)
	}
}

func TestHalfPageScrollsInsideATallFinding(t *testing.T) {
	view := sampleView()
	view.Findings[0].Probe.Output = strings.Repeat("salida\n", 120)
	m, _ := open(t, view)
	next, _ := m.Update(tea.WindowSizeMsg{Width: 120, Height: 30})
	m = press(next.(Model), "enter")
	before := m.scroll[tabFindings]
	m = press(m, "ctrl+d")
	if m.scroll[tabFindings] <= before || focused(t, m) != "f:f1" {
		t.Fatalf("ctrl+d recorre el hallazgo alto sin saltar al siguiente: %d→%d %s", before, m.scroll[tabFindings], focused(t, m))
	}
	m = press(m, "ctrl+u")
	if m.scroll[tabFindings] > before+2 || !strings.Contains(screen(m), "▸ 01 · alto") {
		t.Fatalf("ctrl+u vuelve al principio del hallazgo: %d", m.scroll[tabFindings])
	}
}

func TestChainStageOpensReadOnlyEvidenceAndEscReturns(t *testing.T) {
	view := sampleView()
	view.Chain = &Chain{Name: "serie", Revision: 2, Complete: false, Drift: []string{"one"},
		LastReviewed: &LastReviewed{Stage: "PR 1", Revision: 2, HeadSHA: strings.Repeat("c", 40)},
		Stages: []Stage{{Name: "PR 1", Kind: "change", Status: "done", RunID: ptr("r1"), BaseSHA: strings.Repeat("a", 40), HeadSHA: strings.Repeat("c", 40), PRURL: ptr("https://example.test/pr/1")},
			{Name: "final", Kind: "integration", Status: "pending", BaseSHA: strings.Repeat("a", 40), HeadSHA: strings.Repeat("d", 40)}}}
	view.Findings[0].History = []Event{{RunID: "r1", Stage: "PR 1", Outcome: "detected", Revision: 2, HeadSHA: strings.Repeat("c", 40), Note: "Corta nombres largos"}}
	m, client := open(t, view)
	if shown := screen(m); !strings.Contains(shown, "detectado en: PR 1 · última comprobación: PR 1 (detectado)") || !strings.Contains(shown, "REVISIÓN · CADENA · serie") {
		t.Fatalf("historial del hallazgo en la cadena:\n%s", shown)
	}
	m = press(m, "tab", "tab")
	shown := screen(m)
	for _, want := range []string{"// 004  CADENA", "Revisión parcial · integración pendiente", "última comprobación: PR 1 · evaluación 2 · ccccccc",
		"Las referencias han cambiado. Estos resultados corresponden a los SHA guardados: one", "1. PR 1 · revisado · aaaaaaa → ccccccc", "2. Integración · pendiente"} {
		if !strings.Contains(shown, want) {
			t.Fatalf("falta %q:\n%s", want, shown)
		}
	}
	m = press(m, "j", "enter")
	if m.message != "este tramo no tiene una revisión terminada" {
		t.Fatalf("un tramo pendiente no se abre: %q", m.message)
	}
	m = press(m, "k", "enter")
	if client.calls[len(client.calls)-1] != "view:r1" || !m.view.Historical || m.tab != tabFindings || !strings.Contains(screen(m), "Evidencia histórica · valora y selecciona en el balance actual · PR 1") {
		t.Fatalf("un tramo abre su evidencia histórica: %v\n%s", client.calls, screen(m))
	}
	calls := len(client.calls)
	m = press(m, "1", "space", "m")
	if len(client.calls) != calls || m.input != nil || m.message != "evidencia histórica: esc vuelve al balance para decidir" {
		t.Fatalf("lo histórico es de solo lectura: %v %q", client.calls[calls:], m.message)
	}
	next, cmd := m.Update(versionMsg{version: "v2"})
	m = drain(next.(Model), cmd)
	if client.calls[len(client.calls)-1] != "view:r1" || !m.view.Historical {
		t.Fatalf("una actualización no convierte lo histórico en el balance: %v", client.calls)
	}
	m = press(m, "esc")
	if client.calls[len(client.calls)-1] != "view:" || m.view.Historical {
		t.Fatalf("esc vuelve al balance: %v", client.calls)
	}
}

func TestRefreshKeepsTheCursorOnTheSameFinding(t *testing.T) {
	m, client := open(t, sampleView())
	m = press(m, "j")
	client.view.Findings = append([]Finding{{ID: "f0", Thread: "f0", Number: 1, Group: "current", Status: "new", Title: "Nuevo"}}, client.view.Findings...)
	client.view.Version = "v2"
	next, cmd := m.Update(versionMsg{version: "v2"})
	m = drain(next.(Model), cmd)
	if focused(t, m) != "f:f2" || !strings.Contains(screen(m), "Nuevo") {
		t.Fatalf("la vista nueva conserva el hallazgo enfocado: %s", focused(t, m))
	}
}

// Una palabra que falte en un idioma rompería la TUI al pintarla: las dos tablas van completas.
func TestBothLanguagesFillEveryWord(t *testing.T) {
	for _, table := range []words{spanish, english} {
		value := reflect.ValueOf(table)
		for i := range value.NumField() {
			field := value.Field(i)
			empty := field.IsZero()
			if field.Kind() == reflect.Map || field.Kind() == reflect.Slice {
				empty = field.Len() == 0
			}
			if empty {
				t.Fatalf("%s: falta %s", table.lang, value.Type().Field(i).Name)
			}
		}
	}
}

func TestOnceDrawsTourAndFindingsWithoutEscapes(t *testing.T) {
	view := sampleView()
	view.Chain = &Chain{Name: "serie", Complete: true, Stages: []Stage{{Name: "PR 1", Kind: "change", Status: "done", BaseSHA: "a", HeadSHA: "b"}}}
	printed := Printed(view, 80)
	for _, want := range []string{"// 000  REVISIÓN · CADENA · serie", "// 001  QUÉ CAMBIA", "1. El recorte", "// 002  HALLAZGOS",
		"01 · alto · fallo · nuevo · sonda: fallo reproducido", "· pendiente: no hay tests", "// 004  CADENA", "Integración revisada", "PR https://example.test/pr/1"} {
		if !strings.Contains(printed, want) {
			t.Fatalf("falta %q en:\n%s", want, printed)
		}
	}
	if strings.ContainsAny(printed, "\x1b▸") || strings.Contains(printed, "// 003") {
		t.Fatalf("una pasada sin color, sin cursor y sin el diff:\n%s", printed)
	}
}
