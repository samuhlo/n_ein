package tui

import (
	"encoding/json"
	"net"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/engine"
	"n_ein/internal/reviewer"
)

// delivery es una entrega del revisor a la sesión «original»; phrase vacía solo pregunta.
func (h *harness) delivery(session, phrase string) *[]string {
	h.t.Helper()
	replies := &[]string{}
	h.send(reviewMsg{reviewer.Delivery{
		Session: session, Phrase: phrase, Deadline: h.now.Add(8 * time.Second),
		Reply: func(code string) { *replies = append(*replies, code) },
	}})
	return replies
}

func openOriginal(t *testing.T) *harness {
	h := open(t, 100, 24)
	h.engine.stats.Session = "original"
	return h
}

func TestTheReviewerHandsItsSelectionToTheIdleSession(t *testing.T) {
	h := openOriginal(t)
	if replies := h.delivery("original", ""); strings.Join(*replies, ",") != "" || len(*replies) != 1 || len(h.engine.prompts) != 0 {
		t.Fatalf("preguntar no envía nada y dice que se puede: %q %q", *replies, h.engine.prompts)
	}
	replies := h.delivery("original", "aplica la revisión")
	if len(*replies) != 1 || (*replies)[0] != "" {
		t.Fatalf("la entrega se confirma una vez: %q", *replies)
	}
	if len(h.engine.prompts) != 1 || h.engine.prompts[0] != "aplica la revisión" || len(h.engine.steered) != 0 {
		t.Fatalf("la frase abre un turno: %q %q", h.engine.prompts, h.engine.steered)
	}
	if !h.model.working() || !strings.Contains(strings.Join(h.screen(), "\n"), "aplica la revisión") {
		t.Fatalf("el turno se ve en la conversación:\n%s", strings.Join(h.screen(), "\n"))
	}
}

func TestTheReviewerIsRefusedWhenTheSessionCannotTakeIt(t *testing.T) {
	cases := []struct {
		name    string
		session string
		prepare func(h *harness)
		code    string
	}{
		{"otra conversación", "anterior", func(*harness) {}, "session"},
		{"turno en marcha", "original", func(h *harness) { h.typeText("hola"); h.key(tea.KeyEnter, 0) }, "busy:working"},
		{"pregunta abierta", "original", func(h *harness) {
			h.typeText("hola")
			h.key(tea.KeyEnter, 0)
			h.ask(engine.Question{ID: "p", Method: engine.AskSelect, Title: "¿Sigo?", Options: []string{"Sí", "No"}})
		}, "busy:blocked"},
		{"borrador", "original", func(h *harness) { h.typeText("a medias") }, "draft"},
		{"Pi caído", "original", func(h *harness) { h.send(closedMsg{}) }, "no-agent"},
	}
	for _, item := range cases {
		for _, phrase := range []string{"", "aplica la revisión"} {
			h := openOriginal(t)
			item.prepare(h)
			prompts, steered, draft := len(h.engine.prompts), len(h.engine.steered), h.model.editor.Value()
			replies := h.delivery(item.session, phrase)
			if len(*replies) != 1 || (*replies)[0] != item.code {
				t.Fatalf("%s (%q): respuesta %q", item.name, phrase, *replies)
			}
			if len(h.engine.prompts) != prompts || len(h.engine.steered) != steered || h.model.editor.Value() != draft {
				t.Fatalf("%s (%q): no se envía ni se toca lo escrito", item.name, phrase)
			}
		}
	}
}

// Entre la comprobación y la entrega puede empezar un turno: manda lo que haya al entregar.
func TestTheReviewerIsRefusedWhenATurnStartsBeforeTheDelivery(t *testing.T) {
	h := openOriginal(t)
	replies := &[]string{}
	d := reviewer.Delivery{Session: "original", Phrase: "aplica la revisión", Deadline: h.now.Add(8 * time.Second),
		Reply: func(code string) { *replies = append(*replies, code) }}
	next, verify := h.model.Update(reviewMsg{d})
	h.model = next.(Model)
	h.typeText("otra cosa")
	h.key(tea.KeyEnter, 0)
	h.run(verify)
	if strings.Join(*replies, ",") != "busy:working" || len(h.engine.prompts) != 1 || h.engine.prompts[0] != "otra cosa" || len(h.engine.steered) != 0 {
		t.Fatalf("la frase no entra en un turno ajeno: %q %q %q", *replies, h.engine.prompts, h.engine.steered)
	}
}

func TestALateOrRejectedDeliveryIsNotReportedAsSent(t *testing.T) {
	h := openOriginal(t)
	replies := &[]string{}
	h.send(reviewMsg{reviewer.Delivery{Session: "original", Phrase: "aplica la revisión", Deadline: h.now,
		Reply: func(code string) { *replies = append(*replies, code) }}})
	if len(*replies) != 0 || len(h.engine.prompts) != 0 {
		t.Fatalf("fuera de plazo el revisor ya dijo que no llegó: no se envía después: %q %q", *replies, h.engine.prompts)
	}
	h.engine.rejected = engine.ErrClosed
	if replies := h.delivery("original", "aplica la revisión"); strings.Join(*replies, ",") != "gone" || h.model.working() {
		t.Fatalf("si Pi no la acepta, el revisor lo sabe: %q", *replies)
	}
}

// De punta a punta: lo que el revisor pide por el socket de la terminal llega al bucle de la
// interfaz como mensaje, y lo que esta conteste vuelve al revisor.
func TestTheTerminalSocketBringsReviewerRequestsToTheInterface(t *testing.T) {
	herdr := map[string]string{"HERDR_ENV": "1", "HERDR_PANE_ID": "w1:p1"}
	for _, env := range []map[string]string{{}, {"HERDR_PANE_ID": "w1:p1"}, {"HERDR_ENV": "1"}} {
		if socket, _ := listenReviews(t.TempDir(), func(key string) string { return env[key] }, func(tea.Msg) {}); socket != "" {
			t.Fatalf("fuera de Herdr no hay a quién devolver la selección: %v", env)
		}
	}
	project := t.TempDir()
	h := openOriginal(t)
	socket, stop := listenReviews(project, func(key string) string { return herdr[key] }, func(message tea.Msg) { h.send(message) })
	defer stop()
	if socket == "" {
		t.Fatal("dentro de Herdr la terminal escucha")
	}
	conn, err := net.Dial("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	request := map[string]any{"Repo": project, "Pane": "w1:p1", "Session": "original", "Chain": "serie", "Send": true}
	var answer string
	if err := json.NewEncoder(conn).Encode(request); err != nil {
		t.Fatal(err)
	}
	if err := json.NewDecoder(conn).Decode(&answer); err != nil || answer != "" {
		t.Fatalf("respuesta: %q %v", answer, err)
	}
	if len(h.engine.prompts) != 1 || h.engine.prompts[0] != "aplica la revisión de la cadena serie" {
		t.Fatalf("encargos: %q", h.engine.prompts)
	}
}
