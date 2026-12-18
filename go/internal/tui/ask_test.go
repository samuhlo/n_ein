package tui

import (
	"fmt"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/engine"
)

var guardQuestion = engine.Question{
	ID: "q1", Method: engine.AskConfirm, Title: "Comando destructivo",
	Message: "rm recursivo fuera del temporal.\n\nrm -rf victima\n\n¿Lo ejecuto?",
}

// asking deja la sesión con un comando esperando la respuesta de la guarda.
func asking(t *testing.T, width, height int) *harness {
	t.Helper()
	h := open(t, width, height)
	h.typeText("limpia la carpeta")
	h.key(tea.KeyEnter, 0)
	h.event(engine.ToolStarted{ID: "t", Name: "bash", Args: map[string]any{"command": "rm -rf victima"}})
	h.ask(guardQuestion)
	return h
}

// ask abre una pregunta de Pi y deja pasar el instante en el que las teclas no cuentan.
func (h *harness) ask(questions ...engine.Question) {
	h.t.Helper()
	for _, question := range questions {
		h.event(question)
	}
	h.now = h.now.Add(time.Second)
}

// Quien escribe mientras ein trabaja no puede confirmar sin querer: lo que venía tecleando
// no cuenta al aparecer la pregunta, y las letras nunca mueven la elección de una confirmación.
func TestStrayKeysCannotConfirm(t *testing.T) {
	h := open(t, 72, 24)
	h.typeText("limpia la carpeta")
	h.key(tea.KeyEnter, 0)
	h.event(engine.ToolStarted{ID: "t", Name: "bash", Args: map[string]any{"command": "rm -rf victima"}}, guardQuestion)
	h.key(tea.KeyDown, 0)
	h.key(tea.KeyEnter, 0)
	if len(h.engine.answers) != 0 || !strings.Contains(h.model.screen(), "▸ no ejecutar") {
		t.Fatalf("una tecla en vuelo contestó la pregunta: %#v\n%s", h.engine.answers, h.model.screen())
	}
	h.now = h.now.Add(time.Second)
	h.typeText("mejor ejecuta eso jk")
	if !strings.Contains(h.model.screen(), "▸ no ejecutar") {
		t.Fatalf("las letras movieron la elección:\n%s", h.model.screen())
	}
	h.key(tea.KeyEnter, 0)
	if answer, ok := h.answered("q1"); !ok || answer != engine.Confirm(false) {
		t.Fatalf("respuesta: %#v (dada: %v)", answer, ok)
	}
	if h.input() != "" {
		t.Fatalf("lo tecleado sobre el panel no debía llegar al editor: %q", h.input())
	}
}

func (h *harness) answered(id string) (engine.Answer, bool) {
	answer, ok := h.engine.answers[id]
	return answer, ok
}

func TestPermissionChoicesKeepTheGuard(t *testing.T) {
	h := open(t, 96, 28)
	h.ask(engine.Question{ID: "p", Method: engine.AskSelect, Title: "Comando destructivo\nBorrado.\nrm -rf src", Options: []string{"No ejecutar", "Ejecutar una vez", "Siempre en esta sesión", "Activar automático"}})
	h.typeText("j")
	if screen := h.model.screen(); !strings.Contains(screen, "COMANDO DESTRUCTIVO") || !strings.Contains(screen, "rm -rf src") || !strings.Contains(screen, "▸ No ejecutar") {
		t.Fatal(screen)
	}
	h.key(tea.KeyDown, 0)
	h.key(tea.KeyDown, 0)
	h.key(tea.KeyEnter, 0)
	if a, ok := h.answered("p"); !ok || a != engine.Value("Siempre en esta sesión") {
		t.Fatalf("permiso: %+v", a)
	}
}

func TestGuardQuestionIsAPanel(t *testing.T) {
	h := asking(t, 72, 24)
	h.expectScreen(`
  n_ein   sesión                                    proyecto · preview

  ▏ limpia la carpeta

  ? ejecuta   rm -rf victima






  ────────────────────────────────────────────────────────────────────

  // 001  COMANDO DESTRUCTIVO

  rm recursivo fuera del temporal.
  rm -rf victima
  ¿Lo ejecuto?

  ▸ no ejecutar       ein busca otra forma
    ejecutar          solo esta vez

  ↑↓ mover · enter elegir · esc no ejecutar · tab plegar
`)
	if len(h.engine.answers) != 0 {
		t.Fatalf("respondió sin que nadie eligiera: %#v", h.engine.answers)
	}
}

func TestGuardAnswers(t *testing.T) {
	for name, c := range map[string]struct {
		keys func(h *harness)
		want engine.Answer
	}{
		"enter sobre lo seguro": {func(h *harness) { h.key(tea.KeyEnter, 0) }, engine.Confirm(false)},
		"esc":                   {func(h *harness) { h.key(tea.KeyEscape, 0) }, engine.Cancel()},
		"bajar y elegir":        {func(h *harness) { h.key(tea.KeyDown, 0); h.key(tea.KeyEnter, 0) }, engine.Confirm(true)},
		"bajar, subir y elegir": {func(h *harness) { h.key(tea.KeyDown, 0); h.key(tea.KeyUp, 0); h.key(tea.KeyEnter, 0) }, engine.Confirm(false)},
		"no pasa del final": {func(h *harness) {
			h.key(tea.KeyDown, 0)
			h.key(tea.KeyDown, 0)
			h.key(tea.KeyDown, 0)
			h.key(tea.KeyEnter, 0)
		}, engine.Confirm(true)},
	} {
		h := asking(t, 72, 24)
		c.keys(h)
		if answer, ok := h.answered("q1"); !ok || answer != c.want {
			t.Errorf("%s: respuesta %#v (dada: %v)", name, answer, ok)
		}
		if h.engine.aborts != 0 {
			t.Errorf("%s: interrumpió el turno en vez de responder", name)
		}
		screen := h.model.screen()
		if strings.Contains(screen, "COMANDO DESTRUCTIVO") || !strings.Contains(screen, "enter lo encola") {
			t.Errorf("%s: el panel sigue en pantalla:\n%s", name, screen)
		}
		// Con la pregunta cerrada, las teclas vuelven a lo de siempre y no se responde dos veces.
		h.engine.answers = map[string]engine.Answer{}
		h.key(tea.KeyEnter, 0)
		if len(h.engine.answers) != 0 {
			t.Errorf("%s: respondió otra vez: %#v", name, h.engine.answers)
		}
	}
}

func TestTypingDuringAConfirmationGoesNowhere(t *testing.T) {
	h := asking(t, 72, 24)
	h.typeText("y")
	h.send(tea.PasteMsg{Content: "sí"})
	if len(h.engine.answers) != 0 || h.input() != "" {
		t.Fatalf("respuestas %#v, entrada %q", h.engine.answers, h.input())
	}
}

func TestSelectReturnsTheWholeOption(t *testing.T) {
	h := open(t, 72, 24)
	h.ask(engine.Question{ID: "s1", Method: engine.AskSelect, Title: "¿Parpadea también la línea de lo que trae?", Options: []string{
		"no, queda fija (recomendada) — el menú no se mueve",
		"sí, parpadea — llama más la atención",
		"Otra respuesta",
	}})
	h.expectScreen(`
  n_ein   sesión                                    proyecto · preview











  ────────────────────────────────────────────────────────────────────

  // 001  DECISIÓN

  ¿Parpadea también la línea de lo que trae?

  ▸ no, queda fija (recomendada)  el menú no se mueve
    sí, parpadea                  llama más la atención
    Otra respuesta

  j/k mover · enter elegir · esc cancelar · tab plegar
`)
	h.typeText("j")
	h.key(tea.KeyEnter, 0)
	if answer, _ := h.answered("s1"); answer != engine.Value("sí, parpadea — llama más la atención") {
		t.Fatalf("respuesta: %#v", answer)
	}
}

// Una explicación que no cabe junto a su opción va debajo, entera: quien elige tiene que poder leerla.
func TestSelectShowsLongExplanationsInFull(t *testing.T) {
	h := open(t, 72, 28)
	h.ask(engine.Question{ID: "s2", Method: engine.AskSelect, Title: "¿Cómo prefieres desactivar el aviso de nueva versión?", Options: []string{
		"Variable de entorno (recomendada) — Puedes configurarla una vez en tu shell y el aviso queda desactivado en todas las ejecuciones",
		"Opción del comando — Solo afecta a la ejecución en la que la pasas",
		"Otra respuesta",
	}})
	h.expectScreen(`
  n_ein   sesión                                    proyecto · preview












  ────────────────────────────────────────────────────────────────────

  // 001  DECISIÓN

  ¿Cómo prefieres desactivar el aviso de nueva versión?

  ▸ Variable de entorno (recomendada)
      Puedes configurarla una vez en tu shell y el aviso queda
      desactivado en todas las ejecuciones
    Opción del comando
      Solo afecta a la ejecución en la que la pasas
    Otra respuesta

  j/k mover · enter elegir · esc cancelar · tab plegar
`)
	h.typeText("j")
	if screen := h.model.screen(); !strings.Contains(screen, "    Variable de entorno (recomendada)\n") || !strings.Contains(screen, "  ▸ Opción del comando\n") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	h.key(tea.KeyEnter, 0)
	if answer, _ := h.answered("s2"); answer != engine.Value("Opción del comando — Solo afecta a la ejecución en la que la pasas") {
		t.Fatalf("respuesta: %v", answer)
	}
	// En una pantalla baja se ve entera la opción elegida, con su explicación, y las teclas.
	short := open(t, 72, 14)
	short.ask(engine.Question{ID: "s3", Method: engine.AskSelect, Title: "¿Cuál?", Options: []string{
		"Primera — " + strings.Repeat("explicación larga ", 8),
		"Segunda — " + strings.Repeat("otra explicación larga ", 8),
		"Tercera — corta",
	}})
	short.typeText("j")
	screen := short.model.screen()
	if !strings.Contains(screen, "▸ Segunda\n") || !strings.Contains(screen, "otra explicación larga") || !strings.Contains(screen, "enter elegir") || len(short.screen()) != 14 {
		t.Fatalf("pantalla:\n%s", screen)
	}
}

func TestSelectWithAHeadingTitle(t *testing.T) {
	h := open(t, 72, 24)
	h.ask(engine.Question{ID: "s2", Method: engine.AskSelect, Title: "// 004 PROCESOS", Options: []string{"servidor · activo", "tests · terminado"}})
	screen := h.model.screen()
	if !strings.Contains(screen, "// 001  PROCESOS\n\n  ▸ servidor · activo") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	h.key(tea.KeyEscape, 0)
	if answer, ok := h.answered("s2"); !ok || answer != engine.Cancel() {
		t.Fatalf("respuesta: %#v", answer)
	}
}

func TestInputAnswersWithTheText(t *testing.T) {
	h := open(t, 72, 24)
	h.ask(engine.Question{ID: "i1", Method: engine.AskInput, Title: "Id proveedor/modelo", Placeholder: "openai-codex/gpt-6-sol"})
	screen := h.model.screen()
	if !strings.Contains(screen, "// 001  ID PROVEEDOR/MODELO\n\n  ▸ openai-codex/gpt-6-sol\n\n  enter responde · esc cancelar") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	h.typeText("nein/autoo")
	h.key(tea.KeyBackspace, 0)
	if !strings.Contains(h.model.screen(), "  ▸ nein/auto█") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.key(tea.KeyEnter, 0)
	if answer, _ := h.answered("i1"); answer != engine.Value("nein/auto") {
		t.Fatalf("respuesta: %#v", answer)
	}
	if h.input() != "" {
		t.Fatalf("lo escrito en el panel pasó a la entrada: %q", h.input())
	}
}

func TestEditorKeepsThePrefillAndSavesWithCtrlS(t *testing.T) {
	h := open(t, 72, 24)
	h.ask(engine.Question{ID: "e1", Method: engine.AskEditor, Title: "T2 · consulta", Prefill: "línea uno\nlínea dos"})
	h.key(tea.KeyEnter, 0)
	h.typeText("tres")
	screen := h.model.screen()
	if !strings.Contains(screen, "// 001  T2 · CONSULTA\n\n  línea uno\n  línea dos\n  tres█\n\n  ctrl+s guarda · enter salto de línea · esc cancelar") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	h.key('s', tea.ModCtrl)
	if answer, _ := h.answered("e1"); answer != engine.Value("línea uno\nlínea dos\ntres") {
		t.Fatalf("respuesta: %#v", answer)
	}
}

// Pi da por cancelada una pregunta con plazo cuando vence: el panel se retira y se dice.
func TestTimedQuestionExpires(t *testing.T) {
	h := open(t, 72, 24)
	h.event(engine.Question{ID: "c9", Method: engine.AskConfirm, Title: "Borrar sesión", Message: "Se pierden los mensajes.", Timeout: 10 * time.Second})
	h.now = h.now.Add(4 * time.Second)
	if !strings.Contains(h.model.screen(), "  ▸ no\n    sí\n\n  ↑↓ mover · enter elegir · esc cancelar · 6 s") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.key(tea.KeyTab, 0)
	if !strings.Contains(h.model.screen(), "tab abrir · 6 s") {
		t.Fatal(h.model.screen())
	}
	h.now = h.now.Add(7 * time.Second)
	h.send(tickMsg(h.now))
	screen := h.model.screen()
	if strings.Contains(screen, "BORRAR SESIÓN") || !strings.Contains(screen, "? Borrar sesión · sin respuesta a tiempo") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	if answer, ok := h.answered("c9"); !ok || answer != engine.Cancel() {
		t.Fatalf("respuesta: %#v", answer)
	}
}

func TestFoldedQuestionReadsWithoutAnswering(t *testing.T) {
	h := long(t)
	h.send(tea.WindowSizeMsg{Width: 72, Height: 16})
	h.ask(engine.Question{ID: "p", Method: engine.AskSelect, Title: "¿Cómo seguimos?", Options: []string{"seguir", "parar"}})
	h.key(tea.KeyDown, 0)
	before := h.model.room()
	h.key(tea.KeyTab, 0)
	h.key(tea.KeyEnter, 0)
	h.key(tea.KeyUp, 0)
	if screen := h.model.screen(); !strings.Contains(screen, "tab abrir · ¿Cómo seguimos?") || strings.Contains(screen, "▸ parar") || h.model.room() <= before || h.model.scroll != 1 || len(h.engine.answers) != 0 {
		t.Fatal(screen)
	}
	h.key(tea.KeyTab, 0)
	if screen := h.model.screen(); !strings.Contains(screen, "▸ parar") || !strings.Contains(screen, "tab plegar") {
		t.Fatal(screen)
	}
	h.key(tea.KeyEnter, 0)
	if a, ok := h.answered("p"); !ok || a != engine.Value("parar") {
		t.Fatalf("respuesta: %+v", a)
	}
}

func TestFoldKeepsTextAndGuardSafe(t *testing.T) {
	h := open(t, 72, 24)
	h.ask(engine.Question{ID: "txt", Method: engine.AskInput, Title: "Texto"}, guardQuestion)
	h.typeText("a medias")
	h.key(tea.KeyTab, 0)
	h.send(tea.PasteMsg{Content: "ignorado"})
	h.key(tea.KeyTab, 0)
	h.key(tea.KeyEnter, 0)
	if a, ok := h.answered("txt"); !ok || a != engine.Value("a medias") {
		t.Fatalf("texto: %+v", a)
	}
	h.key(tea.KeyTab, 0)
	h.now = h.now.Add(time.Second)
	h.key(tea.KeyDown, 0)
	h.key(tea.KeyEnter, 0)
	h.key(tea.KeyEscape, 0)
	if a, ok := h.answered(guardQuestion.ID); !ok || a != engine.Cancel() {
		t.Fatalf("permiso: %+v", a)
	}
}

func TestQuestionsWaitInLine(t *testing.T) {
	h := open(t, 72, 24)
	h.ask(
		engine.Question{ID: "a", Method: engine.AskConfirm, Title: "Primera"},
		engine.Question{ID: "b", Method: engine.AskConfirm, Title: "Segunda"},
	)
	if !strings.Contains(h.model.screen(), "// 001  PRIMERA  · 1 de 2") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	h.key(tea.KeyDown, 0)
	h.key(tea.KeyEnter, 0)
	if !strings.Contains(h.model.screen(), "// 001  SEGUNDA") || strings.Contains(h.model.screen(), "de 2") {
		t.Fatalf("pantalla:\n%s", h.model.screen())
	}
	// La siguiente pregunta también tiene su instante de gracia: el enter de la anterior no la contesta.
	h.key(tea.KeyEnter, 0)
	if _, answered := h.engine.answers["b"]; answered {
		t.Fatal("el enter de la primera contestó la segunda")
	}
	h.now = h.now.Add(time.Second)
	h.key(tea.KeyEnter, 0)
	if h.engine.answers["a"] != engine.Confirm(true) || h.engine.answers["b"] != engine.Confirm(false) {
		t.Fatalf("respuestas: %#v", h.engine.answers)
	}
}

// Una lista más larga que la pantalla enseña la ventana donde está la opción elegida.
func TestLongListFollowsTheCursor(t *testing.T) {
	h := open(t, 72, 20)
	var options []string
	for i := 1; i <= 40; i++ {
		options = append(options, fmt.Sprintf("sesión %02d", i))
	}
	h.ask(engine.Question{ID: "l", Method: engine.AskSelect, Title: "// 004 SESIONES", Options: options})
	if lines := h.screen(); len(lines) != 20 || !strings.Contains(strings.Join(lines, "\n"), "▸ sesión 01") {
		t.Fatalf("pantalla de %d líneas:\n%s", len(lines), strings.Join(lines, "\n"))
	}
	h.typeText(strings.Repeat("j", 29))
	screen := h.model.screen()
	if !strings.Contains(screen, "▸ sesión 30") || strings.Contains(screen, "sesión 01") || !strings.Contains(screen, "enter elegir") {
		t.Fatalf("pantalla:\n%s", screen)
	}
	h.key(tea.KeyEnter, 0)
	if answer, _ := h.answered("l"); answer != engine.Value("sesión 30") {
		t.Fatalf("respuesta: %#v", answer)
	}
}

func TestQuittingWithAQuestionOpenAnswersNothing(t *testing.T) {
	h := asking(t, 72, 24)
	// Salir pide dos ctrl+c; con una pregunta abierta, el primero tampoco la contesta.
	h.key('c', tea.ModCtrl)
	if h.engine.closed != 0 || len(h.engine.answers) != 0 {
		t.Fatalf("tras el primero: cierres %d, respuestas %#v", h.engine.closed, h.engine.answers)
	}
	h.key('c', tea.ModCtrl)
	if h.engine.closed != 1 || len(h.engine.answers) != 0 {
		t.Fatalf("cierres %d, respuestas %#v", h.engine.closed, h.engine.answers)
	}
}

func TestPanelFitsNarrowAndShortTerminals(t *testing.T) {
	for _, size := range [][2]int{{40, 12}, {60, 20}, {200, 50}} {
		h := asking(t, size[0], size[1])
		h.event(engine.Question{ID: "s", Method: engine.AskSelect, Title: strings.Repeat("pregunta larga ", 12), Options: []string{
			strings.Repeat("opción ", 20) + " — " + strings.Repeat("nota ", 20), "otra",
		}})
		lines := h.screen()
		if len(lines) != size[1] {
			t.Fatalf("%v: %d líneas", size, len(lines))
		}
		for _, line := range lines {
			if got := ansi.StringWidth(line); got > size[0] {
				t.Fatalf("%v: línea de %d: %q", size, got, line)
			}
		}
		// Por poco sitio que haya, las opciones y las teclas se ven.
		screen := strings.Join(lines, "\n")
		if !strings.Contains(screen, "▸ no ejecutar") || !strings.Contains(screen, "enter elegir") {
			t.Fatalf("%v: el panel no cabe:\n%s", size, screen)
		}
	}
}

// Pi puede dar por cerrada una pregunta sin avisar (su herramienta se cortó): cuando esa
// herramienta termina, el panel ya no tiene a quién contestar y se retira.
func TestPanelLeavesWhenItsToolEnds(t *testing.T) {
	h := asking(t, 72, 24)
	h.event(engine.ToolFinished{ID: "t", Name: "bash", Output: "Command aborted", Failed: true})
	screen := h.model.screen()
	if strings.Contains(screen, "COMANDO DESTRUCTIVO") || !strings.Contains(screen, "enter lo encola") {
		t.Fatalf("el panel sigue abierto sin nadie a quien contestar:\n%s", screen)
	}

	asked := open(t, 72, 24)
	asked.typeText("pregunta")
	asked.key(tea.KeyEnter, 0)
	asked.event(engine.ToolStarted{ID: "a", Name: "nein_ask", Args: map[string]any{}})
	asked.ask(engine.Question{ID: "s", Method: engine.AskSelect, Title: "¿Cuál?", Options: []string{"una", "otra"}})
	asked.event(engine.ToolFinished{ID: "a", Name: "nein_ask", Ran: true})
	if strings.Contains(asked.model.screen(), "DECISIÓN") {
		t.Fatalf("la pregunta de nein_ask debía irse con su herramienta:\n%s", asked.model.screen())
	}

	// El selector de un comando no depende de ninguna herramienta: sigue ahí aunque acabe una.
	command := open(t, 72, 24)
	command.typeText("hazlo")
	command.key(tea.KeyEnter, 0)
	command.event(engine.ToolStarted{ID: "b", Name: "bash", Args: map[string]any{"command": "sleep 5"}})
	command.ask(engine.Question{ID: "p", Method: engine.AskSelect, Title: "// 004 PROCESOS", Options: []string{"servidor"}})
	command.event(engine.ToolFinished{ID: "b", Name: "bash", Ran: true})
	if !strings.Contains(command.model.screen(), "// 001  PROCESOS") {
		t.Fatalf("el selector del comando desapareció:\n%s", command.model.screen())
	}
}

// Con la conversación llena, el panel no se pega a su última línea.
func TestPanelKeepsABlankLineAboveItsRule(t *testing.T) {
	h := long(t)
	h.event(engine.ToolStarted{ID: "z", Name: "bash", Args: map[string]any{"command": "rm -rf victima"}})
	h.ask(guardQuestion)
	lines := h.screen()
	for index, line := range lines {
		if strings.HasPrefix(strings.TrimSpace(line), "──") {
			if strings.TrimSpace(lines[index-1]) != "" || !strings.Contains(lines[index-2], "? ejecuta   rm -rf victima") {
				t.Fatalf("sobre la regla: %q y %q", lines[index-2], lines[index-1])
			}
			return
		}
	}
	t.Fatalf("pantalla sin regla:\n%s", strings.Join(lines, "\n"))
}
