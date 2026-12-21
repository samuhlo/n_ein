package reviewer

import (
	"errors"
	"path/filepath"
	"strings"
	"testing"
)

func applierWith(t *testing.T, agent string, record bool) (HerdrApplier, func() []string) {
	t.Helper()
	h, calls := fakeHerdr(t, `[]`, agent)
	origins := filepath.Join(t.TempDir(), "herdr-origins.json")
	if record {
		if err := RecordOrigin(origins, "/repo/demo#feat/clip", Origin{Pane: "w1:p1", Tab: "w1:t1"}); err != nil {
			t.Fatal(err)
		}
	}
	return HerdrApplier{Herdr: h, Origins: origins, Key: "/repo/demo#feat/clip", Repo: "/repo/demo"}, calls
}

func prompted(calls []string) bool {
	for _, call := range calls {
		if strings.HasPrefix(call, "[agent][prompt]") {
			return true
		}
	}
	return false
}

func TestApplySendsThePhraseToTheIdleAgentOfTheSameRepoAndFocusesIt(t *testing.T) {
	a, calls := applierWith(t, `{"agent":"claude","agent_status":"idle","cwd":"/repo/demo/src","pane_id":"w1:p1","tab_id":"w1:t1"}`, true)
	target, err := a.Check()
	if err != nil || target != "claude · w1:p1" {
		t.Fatalf("destino: %q %v", target, err)
	}
	if prompted(calls()) {
		t.Fatal("comprobar no escribe nada")
	}
	agent, err := a.Send("aplica la revisión")
	if err != nil || agent != "claude" {
		t.Fatalf("envío: %q %v", agent, err)
	}
	got := calls()
	if got[len(got)-2] != "[agent][prompt][w1:p1][aplica la revisión]" || got[len(got)-1] != "[tab][focus][w1:t1]" {
		t.Fatalf("la frase va al panel de origen y se enfoca su pestaña: %v", got)
	}
}

func TestApplyRefusesABusyAgentAnotherFolderOrNoAgent(t *testing.T) {
	cases := []struct {
		agent  string
		record bool
		code   string
	}{
		{`{"agent":"claude","agent_status":"working","cwd":"/repo/demo","pane_id":"w1:p1","tab_id":"w1:t1"}`, true, "busy"},
		{`{"agent":"pi","agent_status":"blocked","cwd":"/repo/demo","pane_id":"w1:p1","tab_id":"w1:t1"}`, true, "busy"},
		{`{"agent":"claude","agent_status":"idle","cwd":"/repo/demo-other","pane_id":"w1:p1","tab_id":"w1:t1"}`, true, "elsewhere"},
		{`{"agent":null,"agent_status":"unknown","cwd":"/repo/demo","pane_id":"w1:p1","tab_id":"w1:t1"}`, true, "no-agent"},
		{`{"agent":"claude","agent_status":"idle","cwd":"/repo/demo","pane_id":"w1:p1","tab_id":"w1:t1"}`, false, "no-origin"},
	}
	for _, item := range cases {
		a, calls := applierWith(t, item.agent, item.record)
		_, err := a.Send("aplica la revisión")
		var failure applyError
		if !errors.As(err, &failure) || failure.code != item.code {
			t.Fatalf("%s: %v", item.code, err)
		}
		if prompted(calls()) {
			t.Fatalf("%s: no se escribe en el panel", item.code)
		}
	}
	a, _ := applierWith(t, `null`, true)
	failHerdr(t, a.Herdr, "agent get", "agent target w1:p1 not found")
	if _, err := a.Check(); err == nil || !strings.Contains(err.Error(), "not found") {
		t.Fatalf("un panel cerrado se explica: %v", err)
	}
}

func TestApplyRefusesWhenTheRepositoryIsOnAnotherBranch(t *testing.T) {
	repo, _ := gitRepo(t)
	h, calls := fakeHerdr(t, `[]`, `{"agent":"claude","agent_status":"idle","cwd":"`+repo+`","pane_id":"w1:p1","tab_id":"w1:t1"}`)
	origins := filepath.Join(t.TempDir(), "herdr-origins.json")
	if err := RecordOrigin(origins, "k", Origin{Pane: "w1:p1", Tab: "w1:t1"}); err != nil {
		t.Fatal(err)
	}
	a := HerdrApplier{Herdr: h, Origins: origins, Key: "k", Repo: repo, Branch: "feat/clip"}
	_, err := a.Send("aplica la revisión")
	var failure applyError
	if !errors.As(err, &failure) || failure.code != "branch" || failure.detail != "main" || prompted(calls()) {
		t.Fatalf("con otra rama activa, el agente aplicaría la selección de otra sesión: %v", err)
	}
	a.Branch = "main"
	if _, err := a.Send("aplica la revisión"); err != nil || !prompted(calls()) {
		t.Fatalf("con la rama revisada activa sí se envía: %v", err)
	}
	m, _ := open(t, sampleView())
	m.apply = &fakeApplier{fail: applyError{code: "branch", detail: "main"}}
	if m = press(m, "a"); !strings.HasPrefix(m.message, "la rama activa es main y la revisión es de otra") {
		t.Fatalf("la negativa lo explica: %q", m.message)
	}
}

type fakeApplier struct {
	target string
	fail   error
	sent   []string
}

func (f *fakeApplier) Check() (string, error) { return f.target, f.fail }
func (f *fakeApplier) Send(phrase string) (string, error) {
	if f.fail != nil {
		return "", f.fail
	}
	f.sent = append(f.sent, phrase)
	return "claude", nil
}

func TestApplyAsksBeforeSendingAndExplainsARefusal(t *testing.T) {
	m, _ := open(t, sampleView())
	apply := &fakeApplier{target: "claude · w1:p1"}
	m.apply = apply
	m = press(m, "a")
	if !strings.Contains(screen(m), "¿envío «aplica la revisión» a claude · w1:p1? s/n") || len(apply.sent) != 0 {
		t.Fatalf("a pregunta antes de enviar:\n%s", screen(m))
	}
	m = press(m, "n")
	if len(apply.sent) != 0 || m.message != "no se ha enviado nada" {
		t.Fatalf("n cancela: %v %q", apply.sent, m.message)
	}
	m = press(m, "a", "s")
	if len(apply.sent) != 1 || apply.sent[0] != "aplica la revisión" || m.message != "enviado a claude: «aplica la revisión»" {
		t.Fatalf("s envía: %v %q", apply.sent, m.message)
	}
	apply.fail = applyError{code: "busy", detail: "working"}
	m = press(m, "a")
	if m.confirm != "" || !strings.HasPrefix(m.message, "el agente está ocupado (working): espera a que termine · di «aplica la revisión» en n_ein") {
		t.Fatalf("una negativa se explica y deja la frase: %q", m.message)
	}
	// Las negativas propias de `nein tui` dicen qué hacer, no «el panel no responde».
	for code, want := range map[string]string{
		"draft":   "n_ein tiene un mensaje a medio escribir: envíalo o bórralo antes · di «aplica la revisión» en n_ein",
		"session": "n_ein ya está en otra conversación, no en la que pidió esta revisión · di «aplica la revisión» en n_ein",
	} {
		apply.fail = applyError{code: code}
		if m = press(m, "a"); m.confirm != "" || !strings.HasPrefix(m.message, want) {
			t.Fatalf("%s: %q", code, m.message)
		}
	}
}

func TestApplyWithoutHerdrOrSelectionOnlyGuides(t *testing.T) {
	view := sampleView()
	view.Chain = &Chain{Name: "serie"}
	m, _ := open(t, view)
	m = press(m, "a")
	if m.message != "di «aplica la revisión de la cadena serie» en n_ein; la he copiado si tu terminal lo permite" {
		t.Fatalf("sin Herdr se enseña y copia la frase de la cadena: %q", m.message)
	}
	m.apply = &fakeApplier{target: "claude · w1:p1"}
	m.view.Picked = 0
	m = press(m, "a")
	if m.confirm != "" || m.message != "no hay nada marcado: espacio marca lo que quieras corregir" {
		t.Fatalf("sin selección no se ofrece enviar: %q", m.message)
	}
}
