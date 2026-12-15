package engine

// =============================================================================
// [CHECK] MOTOR SIN PI
// El cliente habla con este mismo binario de test, que hace de Pi: reproduce
// la transcripción grabada de Pi real o se comporta mal a propósito.
// =============================================================================

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"os/signal"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"
)

// fakePi arranca este binario como si fuera Pi en el modo indicado.
func fakePi(t *testing.T, mode string) *Pi {
	t.Helper()
	cmd := exec.Command(os.Args[0], "-test.run=TestFakePi")
	cmd.Env = append(os.Environ(), "ENGINE_FAKE_PI="+mode)
	pi, err := StartPi(cmd)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = pi.Close() })
	return pi
}

// TestFakePi no es un test: es el Pi falso que lanza fakePi.
func TestFakePi(t *testing.T) {
	mode := os.Getenv("ENGINE_FAKE_PI")
	if mode == "" {
		return
	}
	// Al cerrarse la entrada el Pi falso termina, como el real: next corta el guion.
	in := bufio.NewReader(os.Stdin)
	next := func() string {
		line, err := in.ReadString('\n')
		if err != nil {
			panic(inputClosed)
		}
		return strings.TrimRight(line, "\n")
	}
	defer func() {
		if cause := recover(); cause != nil && cause != inputClosed {
			panic(cause)
		}
		// El «PASS» con el que acaba un binario de test no es un registro de Pi.
		os.Stdout, _ = os.OpenFile(os.DevNull, os.O_WRONLY, 0)
	}()
	switch mode {
	case "replay":
		replay(next)
	case "strange":
		next()
		fmt.Println(`{"id":"1","type":"response","command":"prompt","success":true,"data":{"disposition":"started"}}`)
		fmt.Println(`{"type":"evento_del_futuro","dato":1}`)
		fmt.Println(`esto no es json`)
		fmt.Println(`{"type":"message_update","assistantMessageEvent":{"type":"bloque_del_futuro","contentIndex":0}}`)
		fmt.Println(`{"type":"tool_execution_start","toolCallId":7,"toolName":"bash"}`)
		fmt.Println(`{"type":"extension_ui_request","id":"q-futuro","method":"dialogo_del_futuro","title":"¿?"}`)
		fmt.Printf("{\"type\":\"message_update\",\"assistantMessageEvent\":{\"type\":\"text_delta\",\"contentIndex\":0,\"delta\":%q}}\n", "contestó: "+next())
		fmt.Println(`{"type":"message_update","assistantMessageEvent":{"type":"text_delta","contentIndex":0,"delta":" borra\u001b[2J pantalla"}}`)
		fmt.Println(`{"type":"tool_execution_start","toolCallId":"t1","toolName":"bash","args":{"command":"printf '\u001b]52;c;aGk=\u0007'"}}`)
		fmt.Println(`{"type":"extension_error","extensionPath":"/ruta/a/guard.ts","event":"tool_call","error":"se rompió"}`)
		fmt.Println(`{"type":"agent_settled","aborted":false}`)
		next()
	case "compaction":
		// Los ejemplos de docs/json.md de Pi, más los detalles de una edición.
		next()
		fmt.Println(`{"id":"1","type":"response","command":"prompt","success":true,"data":{"disposition":"started"}}`)
		fmt.Println(`{"type":"compaction_start","reason":"threshold"}`)
		fmt.Println(`{"type":"compaction_end","reason":"threshold","result":{"summary":"Resumen","firstKeptEntryId":"abc","tokensBefore":150000,"estimatedTokensAfter":32000,"details":{}},"aborted":false,"willRetry":false}`)
		fmt.Println(`{"type":"compaction_end","reason":"manual","aborted":true,"willRetry":false}`)
		fmt.Println(`{"type":"compaction_end","reason":"overflow","aborted":false,"willRetry":false,"errorMessage":"sin modelo"}`)
		fmt.Println(`{"type":"auto_retry_end","success":false,"attempt":3,"finalError":"529 overloaded"}`)
		fmt.Println(`{"type":"tool_execution_end","toolCallId":"e1","toolName":"edit","result":{"content":[{"type":"text","text":"ok"}],"details":{"diff":"+a\u001b[2J\n-b"}},"isError":false,"durationMs":3}`)
		fmt.Println(`{"type":"agent_settled","aborted":false}`)
		next()
	case "stats":
		// El ejemplo de get_session_stats de docs/rpc-commands.md de Pi.
		next()
		fmt.Println(`{"id":"1","type":"response","command":"get_state","success":true,"data":{"model":{"provider":"nein","id":"auto"},"thinkingLevel":"medium","sessionId":"abc123"}}`)
		next()
		fmt.Println(`{"id":"2","type":"response","command":"get_session_stats","success":true,"data":{"sessionId":"abc123","tokens":{"input":50000,"output":10000,"cacheRead":40000,"cacheWrite":5000,"total":105000},"cost":0.45,"contextUsage":{"tokens":60000,"contextWindow":200000,"percent":30}}}`)
		next()
	case "switch":
		// Los dos ejemplos de switch_session de docs/rpc-commands.md de Pi: aceptado y cancelado.
		if sent := next(); !strings.Contains(sent, `"type":"switch_session"`) || !strings.Contains(sent, `"sessionPath":"/tmp/una.jsonl"`) {
			fmt.Fprintln(os.Stderr, "orden inesperada: "+sent)
			os.Exit(3)
		}
		fmt.Println(`{"id":"1","type":"response","command":"switch_session","success":true,"data":{"cancelled":false}}`)
		next()
		fmt.Println(`{"id":"2","type":"response","command":"switch_session","success":true,"data":{"cancelled":true}}`)
		next()
	case "reject":
		next()
		fmt.Println(`{"id":"1","type":"response","command":"prompt","success":false,"error":"Agent is already streaming"}`)
		next()
	case "handled":
		next()
		fmt.Println(`{"id":"1","type":"response","command":"prompt","success":true,"data":{"disposition":"handled"}}`)
		next()
	case "late":
		next()
		fmt.Println(`{"id":"1","type":"response","command":"prompt","success":true,"data":{"disposition":"started"}}`)
		fmt.Println(`{"type":"tool_execution_start","toolCallId":"t1","toolName":"bash","args":{"command":"rm -rf victima"}}`)
		next()
		fmt.Println(`{"type":"extension_ui_request","id":"q-tarde","method":"confirm","title":"Comando destructivo","message":"¿Lo ejecuto?"}`)
		fmt.Printf("{\"type\":\"extension_ui_request\",\"id\":\"n1\",\"method\":\"notify\",\"message\":%q}\n", next())
		fmt.Println(`{"type":"agent_settled","aborted":true}`)
		fmt.Println(`{"id":"2","type":"response","command":"abort","success":true}`)
		next()
	case "die":
		next()
		fmt.Fprintln(os.Stderr, "[ERR] :: PI_VERSION :: expected: 1.7.0 | actual: \x1b[31m1.6.0\x1b[0m")
		os.Exit(69)
	case "stubborn":
		signal.Ignore(syscall.SIGTERM)
		fmt.Println(`{"type":"extension_ui_request","id":"n1","method":"notify","message":"listo"}`)
		time.Sleep(time.Minute)
	}
}

var inputClosed = errors.New("entrada cerrada")

// replay reproduce testdata/session.rpc: escribe lo que Pi escribió y, donde el cliente habló,
// exige exactamente la misma línea.
func replay(next func() string) {
	data, err := os.ReadFile(transcript)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(3)
	}
	out := bufio.NewWriter(os.Stdout)
	for number, line := range bytes.Split(bytes.TrimRight(data, "\n"), []byte("\n")) {
		record := string(line[2:])
		if line[0] == '<' {
			fmt.Fprintln(out, record)
			continue
		}
		out.Flush()
		if got := next(); got != record {
			fmt.Fprintf(os.Stderr, "línea %d de la grabación: el cliente envió %s y se esperaba %s", number+1, got, record)
			os.Exit(3)
		}
	}
	out.Flush()
	next()
}

func exit(t *testing.T, pi *Pi) Exited {
	t.Helper()
	rest := drain(t, pi)
	if len(rest) == 0 {
		t.Fatal("el motor no contó su salida")
	}
	last, ok := rest[len(rest)-1].(Exited)
	if !ok {
		t.Fatalf("lo último no es la salida: %v", summary(rest))
	}
	return last
}

// La grabación de Pi real es el contrato: el cliente la entiende entera y vuelve a enviar,
// byte a byte, lo mismo que envió al grabarla.
func TestRecordedSessionReplays(t *testing.T) {
	pi := fakePi(t, "replay")
	session(t, pi, func(string, []Event) {})
	if err := pi.Close(); err != nil {
		t.Fatal(err)
	}
	if last := exit(t, pi); last.Err != nil {
		t.Fatalf("salida: %v", last.Err)
	}
	if skipped := pi.Skipped(); skipped != 0 {
		t.Fatalf("la grabación trae %d registros que el motor no entiende", skipped)
	}
}

func TestUnknownRecordsAreCountedAndTheSessionGoesOn(t *testing.T) {
	pi := fakePi(t, "strange")
	events := turn(t, pi, "hola", nil)
	want := []string{
		// El diálogo desconocido se cancela solo: Pi no se queda esperando.
		`texto 0: contestó: {"cancelled":true,"id":"q-futuro","type":"extension_ui_response"} borra pantalla`,
		"empieza t1 bash: printf ''",
		"asentado",
	}
	if lines := summary(events); !slices.Equal(lines, want) {
		t.Fatalf("visto:\n  %s", strings.Join(lines, "\n  "))
	}
	if !slices.Contains(events, Event(Notice{Level: "error", Text: "guard.ts: se rompió"})) {
		t.Fatalf("falta el aviso del fallo de la extensión: %#v", events)
	}
	if skipped := pi.Skipped(); skipped != 5 {
		t.Fatalf("registros sin entender: %d, esperados 5", skipped)
	}
}

func TestCompactionRetriesAndToolDetails(t *testing.T) {
	pi := fakePi(t, "compaction")
	events := turn(t, pi, "hola", nil)
	expect(t, "compactación", events,
		"compacta: threshold",
		"compactado: 150000 → 32000 ",
		"compactado: 0 → 0 ",
		"compactado: 0 → 0 sin modelo",
		"reintento agotado: 529 overloaded",
		"acaba e1 edit: bien",
		"asentado")
	if aborted, ok := events[2].(Compacted); !ok || !aborted.Aborted || aborted.Reason != "manual" {
		t.Fatalf("compactación cancelada: %#v", events[2])
	}
	if edit, ok := events[5].(ToolFinished); !ok || edit.Details["diff"] != "+a\n-b" || edit.Duration != 3*time.Millisecond {
		t.Fatalf("detalles de la edición: %#v", events[5])
	}
	if skipped := pi.Skipped(); skipped != 0 {
		t.Fatalf("registros sin entender: %d", skipped)
	}
}

// Una pregunta que llega cuando ya se pidió interrumpir no se enseña: se rechaza sola.
func TestQuestionArrivingDuringAbortIsDeclined(t *testing.T) {
	pi := fakePi(t, "late")
	events := turn(t, pi, "bash: rm -rf victima", func(event Event) {
		if _, running := event.(ToolStarted); running {
			if err := pi.Abort(); err != nil {
				t.Errorf("interrumpir: %v", err)
			}
		}
	})
	expect(t, "pregunta tardía", events, "empieza t1 bash: rm -rf victima", "asentado tras interrumpir")
	if !slices.Contains(events, Event(Notice{Level: "info", Text: `{"cancelled":true,"id":"q-tarde","type":"extension_ui_response"}`})) {
		t.Fatalf("la pregunta tardía no se rechazó: %#v", events)
	}
}

func TestRejectedPromptReturnsPisReason(t *testing.T) {
	pi := fakePi(t, "reject")
	if _, err := pi.Prompt("otra cosa"); err == nil || err.Error() != "Agent is already streaming" {
		t.Fatalf("error: %v", err)
	}
}

func TestHandledPromptStartsNoTurn(t *testing.T) {
	pi := fakePi(t, "handled")
	if disposition, err := pi.Prompt("/nein:equipo"); err != nil || disposition != Handled {
		t.Fatalf("disposición %q, error %v", disposition, err)
	}
}

func TestCrashReportsItsCause(t *testing.T) {
	pi := fakePi(t, "die")
	if _, err := pi.Prompt("hola"); !errors.Is(err, ErrClosed) {
		t.Fatalf("la orden pendiente debía fallar con el motor cerrado: %v", err)
	}
	last := exit(t, pi)
	if last.Err == nil || last.Err.Error() != "exit status 69 · [ERR] :: PI_VERSION :: expected: 1.7.0 | actual: 1.6.0" {
		t.Fatalf("causa: %v", last.Err)
	}
	if _, err := pi.Prompt("otra vez"); !errors.Is(err, ErrClosed) {
		t.Fatalf("orden tras la caída: %v", err)
	}
	if err := pi.Answer("nadie", Confirm(true)); err == nil {
		t.Fatal("se aceptó la respuesta a una pregunta que nadie hizo")
	}
}

func TestCloseKillsAProcessThatWillNotLeave(t *testing.T) {
	pi := fakePi(t, "stubborn")
	pi.grace, pi.patience = 100*time.Millisecond, 100*time.Millisecond
	// Con el aviso recibido, el proceso ya ignora la señal de cierre.
	if first := <-pi.Events(); first != Event(Notice{Level: "info", Text: "listo"}) {
		t.Fatalf("primer evento: %#v", first)
	}
	started := time.Now()
	if err := pi.Close(); err != nil {
		t.Fatal(err)
	}
	if took := time.Since(started); took > 5*time.Second {
		t.Fatalf("cerrar tardó %s", took)
	}
	if last := exit(t, pi); last.Err != nil {
		t.Fatalf("salida tras cerrar: %v", last.Err)
	}
	gone(t, pi)
}

// Las medidas de la sesión traen también lo que el modelo lleva escrito: de ahí salen los tokens
// de cada turno.
func TestStatsCountWhatTheModelHasWritten(t *testing.T) {
	pi := fakePi(t, "stats")
	stats, err := pi.Stats()
	if err != nil || stats.Output != 10000 || stats.ContextTokens != 60000 || stats.ContextPercent != 30 || stats.Model != "nein/auto" {
		t.Fatalf("medidas: %+v, %v", stats, err)
	}
}

// Cambiar de sesión envía la ruta de su fichero, y una extensión puede impedirlo.
func TestSwitchSessionSendsThePathAndReportsACancel(t *testing.T) {
	pi := fakePi(t, "switch")
	if switched, err := pi.SwitchSession("/tmp/una.jsonl"); err != nil || !switched {
		t.Fatalf("aceptado: %v, %v", switched, err)
	}
	if switched, err := pi.SwitchSession("/tmp/otra.jsonl"); err != nil || switched {
		t.Fatalf("cancelado por una extensión: %v, %v", switched, err)
	}
}
