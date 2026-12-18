package reviewer

import (
	"fmt"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
)

// manyFindings es una revisión con n hallazgos vigentes: no caben en una pantalla baja.
func manyFindings(n int) View {
	view := sampleView()
	view.Findings = nil
	for i := 1; i <= n; i++ {
		id := fmt.Sprintf("f%d", i)
		view.Findings = append(view.Findings, Finding{ID: id, Thread: id, Number: i, Group: "current", Status: "new", Kind: "bug", Severity: "medium",
			Title: fmt.Sprintf("Hallazgo número %d", i), Plain: fmt.Sprintf("Explicación del %d.", i), CanPick: true})
	}
	return view
}

func sized(t *testing.T, view View, height int) Model {
	t.Helper()
	m, _ := open(t, view)
	next, _ := m.Update(tea.WindowSizeMsg{Width: 120, Height: height})
	return next.(Model)
}

func wheel(m Model, button tea.MouseButton, times int) Model {
	for range times {
		next, _ := m.Update(tea.MouseWheelMsg{Button: button})
		m = next.(Model)
	}
	return m
}

// onScreen dice si el elemento enfocado tiene alguna línea dentro de la ventana. Una ventana que
// no enseña ningún elemento (el principio de una página en una terminal muy baja) no puede tenerlo.
func onScreen(m Model) bool {
	top := m.scroll[m.tab]
	seen := func(it item) bool { return it.line < top+m.room() && it.line+max(1, it.height) > top }
	if it, ok := m.current(); ok && seen(it) {
		return true
	}
	for _, it := range m.page(m.tab).items {
		if seen(it) {
			return false
		}
	}
	return true
}

func TestTheWheelScrollsAndTheCursorStaysInSight(t *testing.T) {
	m := sized(t, manyFindings(12), 30)
	if shown := screen(m); strings.Contains(shown, "Hallazgo número 9") {
		t.Fatalf("la pantalla baja no enseña el final:\n%s", shown)
	}
	m = wheel(m, tea.MouseWheelDown, 14)
	shown := screen(m)
	if !strings.Contains(shown, "Hallazgo número 9") || strings.Contains(shown, "Hallazgo número 1\n") {
		t.Fatalf("la rueda baja la página:\n%s", shown)
	}
	// Las teclas valoran el elemento enfocado: no puede quedarse fuera de lo que se ve.
	if !onScreen(m) || focused(t, m) == "f:f1" {
		t.Fatalf("el cursor sigue a la rueda: %s", focused(t, m))
	}
	m = wheel(m, tea.MouseWheelUp, 40)
	if m.scroll[tabFindings] != 0 || !onScreen(m) || !strings.Contains(screen(m), "Hallazgo número 1\n") {
		t.Fatalf("la rueda vuelve al principio: %d %s", m.scroll[tabFindings], focused(t, m))
	}
}

func TestTheWheelDoesNothingWhileSomethingIsBeingAnswered(t *testing.T) {
	m := press(sized(t, manyFindings(12), 30), "m")
	if m = wheel(m, tea.MouseWheelDown, 5); m.scroll[tabFindings] != 0 || m.input == nil {
		t.Fatalf("escribiendo un motivo la rueda no mueve la página: %d", m.scroll[tabFindings])
	}
}

func TestJShowsTheWholeFindingBeforeMovingOn(t *testing.T) {
	m := sized(t, manyFindings(12), 30)
	whole := func(m Model) bool {
		it, _ := m.current()
		top := m.scroll[m.tab]
		return it.line >= top && it.line+it.height <= top+m.room()
	}
	for step := 1; step < 12; step++ {
		m = press(m, "j")
		if focused(t, m) != fmt.Sprintf("f:f%d", step+1) || !whole(m) {
			t.Fatalf("j enfoca el hallazgo %d y lo enseña entero: %s\n%s", step+1, focused(t, m), screen(m))
		}
	}
	// Un hallazgo que la rueda dejó a medias: j lo termina de enseñar antes de pasar al siguiente.
	m = press(m, "g")
	m = wheel(m, tea.MouseWheelDown, 1)
	m = press(m, "j", "j", "j")
	before := focused(t, m)
	m = wheel(m, tea.MouseWheelUp, 1)
	if whole(m) {
		t.Fatalf("el caso necesita un hallazgo cortado por abajo:\n%s", screen(m))
	}
	if m = press(m, "j"); focused(t, m) != before || !whole(m) {
		t.Fatalf("j enseña entero el hallazgo cortado sin saltarlo: %s → %s\n%s", before, focused(t, m), screen(m))
	}
}

func TestJReachesWhatFollowsTheLastFinding(t *testing.T) {
	view := manyFindings(6)
	for i := 1; i <= 40; i++ {
		view.Run.Gaps = append(view.Run.Gaps, fmt.Sprintf("comprobación pendiente %d", i))
	}
	m := sized(t, view, 30)
	for range 40 {
		m = press(m, "j")
	}
	shown := screen(m)
	if !strings.Contains(shown, "comprobación pendiente 40") || !strings.Contains(shown, "sin citas") {
		t.Fatalf("j llega al final de la página, tras el último hallazgo:\n%s", shown)
	}
	for range 40 {
		m = press(m, "k")
	}
	if m.scroll[tabFindings] != 0 || focused(t, m) != "f:f1" {
		t.Fatalf("k vuelve al principio: %d %s", m.scroll[tabFindings], focused(t, m))
	}
	if shown := screen(press(m, "G")); !strings.Contains(shown, "sin citas") {
		t.Fatalf("G enseña el final de la página:\n%s", shown)
	}
}

func TestAViewWithoutFindingsStillScrolls(t *testing.T) {
	view := manyFindings(0)
	view.Picked = 0
	for i := 1; i <= 60; i++ {
		view.Run.Gaps = append(view.Run.Gaps, fmt.Sprintf("comprobación pendiente %d", i))
	}
	m := sized(t, view, 24)
	m = press(m, "tab") // sin hallazgos se abre en «qué cambia»
	if m.tab != tabFindings {
		t.Fatalf("vista: %d", m.tab)
	}
	if shown := screen(wheel(m, tea.MouseWheelDown, 8)); !strings.Contains(shown, "comprobación pendiente 30") {
		t.Fatalf("la rueda desplaza una vista sin hallazgos:\n%s", shown)
	}
	for _, keys := range [][]string{{"ctrl+d", "ctrl+d", "ctrl+d", "ctrl+d", "ctrl+d", "ctrl+d", "ctrl+d", "ctrl+d", "ctrl+d", "ctrl+d"}, {"G"}} {
		if shown := screen(press(m, keys...)); !strings.Contains(shown, "comprobación pendiente 60") {
			t.Fatalf("%v llega al final sin hallazgos:\n%s", keys[0], shown)
		}
	}
}

func TestTheTourScrollsDownToItsScreenshots(t *testing.T) {
	view := sampleView()
	for i := 2; i <= 12; i++ {
		view.Run.Tour = append(view.Run.Tour, TourStep{Title: fmt.Sprintf("Paso %d", i), Plain: "Hace una cosa.", Why: "Importa.", Files: []string{"long.ts"}})
	}
	m := press(sized(t, view, 24), "shift+tab")
	if m.tab != tabTour || strings.Contains(screen(m), "Menú a 240 px") {
		t.Fatalf("el caso necesita las capturas fuera de la pantalla:\n%s", screen(m))
	}
	for range 30 {
		m = press(m, "j")
	}
	if shown := screen(m); !strings.Contains(shown, "Menú a 240 px") || !strings.Contains(shown, "la imagen ya no está") {
		t.Fatalf("j llega a las capturas:\n%s", shown)
	}
}

func TestTheFooterSaysHowMuchIsHidden(t *testing.T) {
	m := sized(t, manyFindings(12), 30)
	if shown := screen(m); !strings.Contains(shown, "↓") || strings.Contains(shown, "↑") {
		t.Fatalf("arriba del todo solo queda texto debajo:\n%s", shown)
	}
	if shown := screen(wheel(m, tea.MouseWheelDown, 2)); !strings.Contains(shown, "↑ 6 · ↓") {
		t.Fatalf("a media página dice lo que queda arriba y abajo:\n%s", shown)
	}
	if shown := screen(press(m, "G")); strings.Contains(shown, "↓") || !strings.Contains(shown, "↑") {
		t.Fatalf("al final solo queda texto arriba:\n%s", shown)
	}
	if shown := screen(sized(t, manyFindings(1), 60)); strings.ContainsAny(shown, "↑↓") {
		t.Fatalf("si cabe entera no hay marca:\n%s", shown)
	}
}

func TestAClickFocusesWhatIsUnderIt(t *testing.T) {
	m := sized(t, manyFindings(12), 30)
	rows := strings.Split(screen(m), "\n")
	at := func(text string) (int, int) {
		for y, row := range rows {
			if x := strings.Index(row, text); x >= 0 {
				return len([]rune(row[:x])), y
			}
		}
		t.Fatalf("no se pinta %q:\n%s", text, strings.Join(rows, "\n"))
		return 0, 0
	}
	x, y := at("Explicación del 3.")
	next, _ := m.Update(tea.MouseClickMsg{Button: tea.MouseLeft, X: x, Y: y})
	if m = next.(Model); focused(t, m) != "f:f3" {
		t.Fatalf("el clic enfoca el hallazgo de esa línea: %s", focused(t, m))
	}
	x, y = at("cambios 2")
	next, _ = m.Update(tea.MouseClickMsg{Button: tea.MouseLeft, X: x + 1, Y: y})
	if m = next.(Model); m.tab != tabChanges {
		t.Fatalf("el clic en una vista la abre: %d", m.tab)
	}
	// Una pregunta abierta no se contesta ni se abandona con un clic.
	m = press(m, "shift+tab", "m")
	next, _ = m.Update(tea.MouseClickMsg{Button: tea.MouseLeft, X: x + 1, Y: y})
	if m = next.(Model); m.tab != tabFindings || m.input == nil {
		t.Fatalf("escribiendo un motivo el clic no cambia de vista: %d", m.tab)
	}
}

func TestTheMouseIsAskedForUnlessItIsLeftToTheTerminal(t *testing.T) {
	m := sized(t, manyFindings(2), 30)
	if m.View().MouseMode != tea.MouseModeCellMotion {
		t.Fatal("la TUI pide la rueda y el clic")
	}
	m.noMouse = true
	if m.View().MouseMode != tea.MouseModeNone {
		t.Fatal("con N_EIN_TUI_MOUSE=0 el ratón es de la terminal")
	}
}

// En cualquier vista y con cualquier alto, j acaba en el final de la página y k en el principio:
// ninguna se queda desplazando sin avanzar.
func TestJAndKAlwaysReachBothEndsOfEveryView(t *testing.T) {
	view := manyFindings(7)
	view.Chain = &Chain{Name: "serie", Complete: true, Stages: []Stage{{Name: "PR 1", Kind: "change", Status: "done", BaseSHA: "a", HeadSHA: "b"}}}
	for i := 2; i <= 9; i++ {
		view.Run.Tour = append(view.Run.Tour, TourStep{Title: fmt.Sprintf("Paso %d", i), Plain: "Hace una cosa.", Why: "Importa.", Files: []string{"long.ts"}})
	}
	for _, height := range []int{12, 17, 24, 41} {
		m := sized(t, view, height)
		for range len(m.tabs()) {
			m = press(m, "tab")
			name := fmt.Sprintf("vista %d a %d líneas", m.tab, height)
			for range 400 {
				m = press(m, "j")
			}
			if m.scroll[m.tab] != m.maxScroll() || m.cursor[m.tab] != len(m.page(m.tab).items)-1 {
				t.Fatalf("%s: j no llega al final: %d de %d, elemento %d de %d", name, m.scroll[m.tab], m.maxScroll(), m.cursor[m.tab], len(m.page(m.tab).items))
			}
			before := m
			if m = press(m, "j"); m.scroll[m.tab] != before.scroll[m.tab] || m.cursor[m.tab] != before.cursor[m.tab] {
				t.Fatalf("%s: en el final j ya no mueve nada", name)
			}
			for range 400 {
				m = press(m, "k")
			}
			if m.scroll[m.tab] != 0 || m.cursor[m.tab] != 0 {
				t.Fatalf("%s: k no vuelve al principio: %d, elemento %d", name, m.scroll[m.tab], m.cursor[m.tab])
			}
			m = wheel(m, tea.MouseWheelDown, 400)
			if m.scroll[m.tab] != m.maxScroll() || !onScreen(m) {
				t.Fatalf("%s: la rueda no llega al final con el cursor a la vista: %d de %d", name, m.scroll[m.tab], m.maxScroll())
			}
			if m = wheel(m, tea.MouseWheelUp, 400); m.scroll[m.tab] != 0 || !onScreen(m) {
				t.Fatalf("%s: la rueda no vuelve al principio con el cursor a la vista", name)
			}
		}
	}
}
