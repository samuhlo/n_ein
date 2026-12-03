package reviewer

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"testing"
)

// fakeServer arranca este mismo binario de test como si fuera `n-ein-previewer serve --stdio`.
func fakeServer(t *testing.T, mode string) *Process {
	t.Helper()
	cmd := exec.Command(os.Args[0], "-test.run=TestFakeStdioServer")
	cmd.Env = append(os.Environ(), "REVIEWER_FAKE_SERVER="+mode)
	process, err := Start(cmd)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = process.Close() })
	return process
}

// TestFakeStdioServer no es un test: es el servidor falso que lanza fakeServer.
func TestFakeStdioServer(t *testing.T) {
	mode := os.Getenv("REVIEWER_FAKE_SERVER")
	if mode == "" {
		return
	}
	lines := bufio.NewScanner(os.Stdin)
	expected := 1
	for lines.Scan() {
		var request map[string]any
		if err := json.Unmarshal(lines.Bytes(), &request); err != nil {
			os.Exit(3)
		}
		if int(request["id"].(float64)) != expected {
			fmt.Printf("{\"id\":%v,\"ok\":false,\"error\":\"id fuera de orden\"}\n", request["id"])
			continue
		}
		expected++
		id := request["id"]
		switch request["op"] {
		case "view":
			title, _ := json.Marshal("Corta\x1b[2J nombres")
			fmt.Printf("{\"id\":%v,\"ok\":true,\"result\":{\"schema\":%d,\"lang\":\"es\",\"version\":\"v1\",\"session\":{\"id\":%q,\"repo\":\"/r\",\"name\":\"r\",\"branch\":\"b\",\"prUrl\":null},\"findings\":[{\"id\":\"f1\",\"title\":%s}],\"files\":[]}}\n",
				id, map[bool]int{true: Schema + 1, false: Schema}[mode == "future"], request["session"], title)
		case "garbage":
			fmt.Println("no es json")
		case "rate":
			fmt.Printf("{\"id\":%v,\"ok\":false,\"error\":\"valoración desconocida\"}\n", id)
		case "find":
			fmt.Printf("{\"id\":%v,\"ok\":true,\"result\":{\"session\":null,\"name\":\"feat/x\"}}\n", id)
		case "die":
			fmt.Fprintln(os.Stderr, "[ERR] :: STORE_FAIL :: reason: esquema 9")
			os.Exit(1)
		}
	}
	os.Exit(0)
}

func TestClientTalksInOrderedLinesAndCleansTheView(t *testing.T) {
	process := fakeServer(t, "ok")
	view, err := process.View("s1", "")
	if err != nil {
		t.Fatal(err)
	}
	if view.Session.ID != "s1" || view.Findings[0].Title != "Corta nombres" {
		t.Fatalf("vista: %+v", view)
	}
	if _, err := process.Rate("f1", "quizá", ""); err == nil || err.Error() != "valoración desconocida" {
		t.Fatalf("el error del revisor llega tal cual: %v", err)
	}
	found, err := process.Find("/r", "")
	if err != nil || found.Session != nil || found.Name != "feat/x" {
		t.Fatalf("find: %+v %v", found, err)
	}
	if err := process.Close(); err != nil {
		t.Fatalf("cerrar la entrada termina el servidor: %v", err)
	}
}

func TestClientRejectsAViewFromANewerSchema(t *testing.T) {
	process := fakeServer(t, "future")
	if _, err := process.View("s1", ""); err == nil || !strings.Contains(err.Error(), "esquema") {
		t.Fatalf("una vista más nueva no se pinta a medias: %v", err)
	}
}

func TestClientDoesNotHangOnAGarbledAnswerFromALiveServer(t *testing.T) {
	process := fakeServer(t, "ok")
	if err := process.call("garbage", nil, nil); err == nil || !strings.Contains(err.Error(), "ilegible") {
		t.Fatalf("una respuesta ilegible rompe el cliente sin colgarlo: %v", err)
	}
}

func TestClientReportsAServerThatDies(t *testing.T) {
	process := fakeServer(t, "ok")
	err := process.call("die", nil, nil)
	if err == nil || !strings.Contains(err.Error(), "esquema 9") {
		t.Fatalf("el motivo de la caída llega a la TUI: %v", err)
	}
	if _, err := process.View("s1", ""); err == nil {
		t.Fatal("tras la caída no se espera una respuesta que no llegará")
	}
}
