package reviewer

// =============================================================================
// [AUTH] ENTREGA A LA TUI DE ORIGEN
// `nein tui` escucha en un socket privado mientras dura su terminal. El revisor
// le pregunta si puede recibir la selección y luego se la entrega. Por el
// socket no viaja texto libre: quien escucha compone la frase, y si no llega
// respuesta no se reintenta por teclado.
// =============================================================================

import (
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode"
)

// ReviewSocket es la variable con la que la sesión hereda el socket de su terminal.
const ReviewSocket = "N_EIN_REVIEW_SOCKET"

// errNoListener dice que ya nadie escucha en el socket apuntado: esa terminal cerró su sesión.
var errNoListener = errors.New("nadie escucha en el socket de origen")

// Delivery llega al bucle de la TUI. Con Phrase vacía solo se pregunta si puede recibirla.
// Reply contesta una vez: vacío si se aceptó, o el motivo como `código` o `código:detalle`.
type Delivery struct {
	Session, Phrase string
	// Deadline es hasta cuándo espera el revisor: después ya ha dicho que no llegó.
	Deadline time.Time
	Reply    func(string)
}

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

// valid exige una rama o una cadena, nunca las dos, y un nombre de cadena de una línea.
func (r reviewRequest) valid(pane string) bool {
	if r.Pane != pane || r.Session == "" || (r.Branch == "") == (r.Chain == "") || len(r.Chain) > 200 {
		return false
	}
	return !strings.ContainsFunc(r.Chain, unicode.IsControl)
}

// ListenReviews abre el socket de esta terminal para el panel de Herdr dado y entrega cada
// petición válida a deliver. Devuelve la ruta del socket y cómo cerrarlo.
func ListenReviews(project, pane string, deliver func(Delivery)) (string, func(), error) {
	// BLINDAJE -> El directorio es 0700: solo el usuario de esta terminal llega al socket.
	dir, err := os.MkdirTemp("", "nein-")
	if err != nil {
		return "", nil, err
	}
	path := filepath.Join(dir, "a")
	listener, err := net.Listen("unix", path)
	if err != nil {
		os.Remove(dir)
		return "", nil, err
	}
	go func() {
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			go serveReview(conn, project, pane, deliver)
		}
	}()
	return path, func() { listener.Close(); os.Remove(dir) }, nil
}

func serveReview(conn net.Conn, project, pane string, deliver func(Delivery)) {
	defer conn.Close()
	deadline := time.Now().Add(8 * time.Second)
	_ = conn.SetDeadline(deadline)
	var r reviewRequest
	if json.NewDecoder(io.LimitReader(conn, 16384)).Decode(&r) != nil || !r.valid(pane) {
		return
	}
	reply := json.NewEncoder(conn)
	if !within(r.Repo, project) {
		_ = reply.Encode("elsewhere:" + project)
		return
	}
	// BLINDAJE -> «aplica la revisión» lee la sesión de la rama activa: con otra, aplicaría otra selección.
	if r.Branch != "" && activeBranch(project) != r.Branch {
		_ = reply.Encode("branch")
		return
	}
	result := make(chan string, 1)
	d := Delivery{Session: r.Session, Deadline: deadline, Reply: func(code string) {
		select {
		case result <- code:
		default:
		}
	}}
	if r.Send {
		d.Phrase = r.phrase()
	}
	go deliver(d)
	select {
	case code := <-result:
		_ = reply.Encode(code)
	case <-time.After(time.Until(deadline)):
	}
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
