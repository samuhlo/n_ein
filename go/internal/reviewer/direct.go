package reviewer

// =============================================================================
// [AUTH] ENTREGA A LA TUI DE ORIGEN
// `nein tui` escucha en un socket privado mientras dura su terminal. El revisor
// le pregunta si puede recibir la selección y luego se la entrega. Por el
// socket no viaja texto libre: quien escucha compone la frase, y si no llega
// respuesta no se reintenta por teclado. Quien escucha es session/src/review.ts.
// =============================================================================

import (
	"encoding/json"
	"errors"
	"io"
	"net"
	"strings"
	"time"
)

// ReviewSocket es la variable con la que la sesión hereda el socket de su terminal.
const ReviewSocket = "N_EIN_REVIEW_SOCKET"

// errNoListener dice que ya nadie escucha en el socket apuntado: esa terminal cerró su sesión.
var errNoListener = errors.New("nadie escucha en el socket de origen")

type reviewRequest struct {
	Repo, Pane, Session, Branch, Chain string
	Send, English                      bool
}

func (r reviewRequest) phrase() string {
	w := spanish
	if r.English {
		w = english
	}
	if r.Chain != "" {
		return w.phraseChain(r.Chain)
	}
	return w.phrase
}

// deliver pregunta a la TUI de origen (phrase vacía) o le entrega la frase.
func (a HerdrApplier) deliver(origin Origin, phrase string) error {
	r := reviewRequest{Repo: a.Repo, Pane: origin.Pane, Session: origin.Session, Branch: a.Branch, Chain: a.Chain, Send: phrase != ""}
	if r.Send && phrase != r.phrase() {
		r.English = true
		if phrase != r.phrase() {
			return applyError{code: "gone", detail: "n_ein"}
		}
	}
	conn, err := net.DialTimeout("unix", origin.Socket, time.Second)
	if err != nil {
		return errNoListener
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(10 * time.Second))
	var answer string
	if json.NewEncoder(conn).Encode(r) != nil || json.NewDecoder(io.LimitReader(conn, 4096)).Decode(&answer) != nil {
		return applyError{code: "gone", detail: "n_ein"}
	}
	if answer == "" {
		return nil
	}
	code, detail, _ := strings.Cut(answer, ":")
	if code == "branch" {
		detail = activeBranch(a.Repo)
	}
	return applyError{code: code, detail: detail}
}
