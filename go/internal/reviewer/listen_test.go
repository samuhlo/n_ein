package reviewer

import (
	"encoding/json"
	"io"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode"
)

// Lo que hace la interfaz de sesión con cada entrega (session/src/review.ts), para probar aquí el
// lado del revisor. Las reglas de quien escucha las comprueba tests/session/turn.ts.

// Delivery es una entrega ya comprobada. Con Phrase vacía solo se pregunta si puede recibirla.
type Delivery struct {
	Session, Phrase string
	// Deadline es hasta cuándo espera el revisor.
	Deadline time.Time
	Reply    func(string)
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
	// GUARD -> «aplica la revisión» lee la sesión de la rama activa: con otra, aplicaría otra selección.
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
