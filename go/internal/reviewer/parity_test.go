package reviewer

// =============================================================================
// [CHECK] PANTALLAS PARA COMPARAR
// La TUI en TypeScript (previewer/src/tui) tiene que pintar lo mismo que esta.
// tests/reviewer/parity.ts escribe guiones, este test los ejecuta y vuelca cada
// pantalla, y allí se comparan celda a celda. Sin N_EIN_PARITY no hace nada.
// =============================================================================

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/brand"
)

type parityStep struct {
	Resize []int
	Key    string
	Text   string
	Paste  string
	Wheel  int
	Click  []int
	Wait   int
	Tick   bool
	View   *View
	Fail   *string
	Apply  *struct{ Target, Code, Detail string }
	Review *string
	Found  *Found
}

type parityScript struct {
	Name     string
	Color    bool
	Herdr    bool
	Activity string
	Fail     string
	View     json.RawMessage
	Runs     map[string]json.RawMessage
	Steps    []parityStep
}

type parityFrame struct {
	Screen string
	Log    []string
	Quit   bool
}

type parityWorld struct {
	view   View
	runs   map[string]json.RawMessage
	fail   string
	apply  struct{ Target, Code, Detail string }
	found  Found
	script parityScript
	log    []string
}

func (c *parityWorld) say(format string, args ...any) {
	c.log = append(c.log, fmt.Sprintf(format, args...))
}
func (c *parityWorld) sound() error {
	if c.fail != "" {
		return errors.New(c.fail)
	}
	return nil
}
func (c *parityWorld) copyView() View {
	data, _ := json.Marshal(c.view)
	var view View
	_ = json.Unmarshal(data, &view)
	clean(&view)
	return view
}
func (c *parityWorld) Find(string, string) (Found, error) { return c.found, c.sound() }
func (c *parityWorld) View(_, run string) (View, error) {
	c.say("vista %s", run)
	if err := c.sound(); err != nil {
		return View{}, err
	}
	if run == "" {
		return c.copyView(), nil
	}
	var view View
	_ = json.Unmarshal(c.runs[run], &view)
	clean(&view)
	return view, nil
}
func (c *parityWorld) Version(string) (string, error) { return c.view.Version, c.sound() }
func (c *parityWorld) Progress(string) (Progress, error) {
	return Progress{Status: "running", Started: "2026-12-11T08:56:48Z", Activity: &c.script.Activity}, nil
}
func (c *parityWorld) change(id string, edit func(*Finding)) (View, error) {
	if err := c.sound(); err != nil {
		return View{}, err
	}
	c.view.Picked = 0
	for i := range c.view.Findings {
		f := &c.view.Findings[i]
		if f.ID == id {
			edit(f)
			f.CanPick = f.Status != "resolved" && (f.Rating == nil || f.Rating.Verdict != "descartar")
			if !f.CanPick {
				f.Selected = false
			}
		}
		if f.Selected {
			c.view.Picked++
		}
	}
	c.view.Version += "+"
	return c.copyView(), nil
}
func (c *parityWorld) Rate(id, verdict, reason string) (View, error) {
	c.say("valora %s %s «%s»", id, verdict, reason)
	return c.change(id, func(f *Finding) {
		f.Rating = &Rating{Verdict: verdict}
		if reason != "" {
			f.Rating.Reason = &reason
		}
	})
}
func (c *parityWorld) Select(id string, selected bool) (View, error) {
	c.say("marca %s %v", id, selected)
	return c.change(id, func(f *Finding) { f.Selected = selected })
}
func (c *parityWorld) Close() error { return nil }
func (c *parityWorld) reach() error {
	if c.apply.Code != "" {
		return applyError{code: c.apply.Code, detail: c.apply.Detail}
	}
	return nil
}
func (c *parityWorld) Check() (string, error) { return c.apply.Target, c.reach() }
func (c *parityWorld) Send(phrase string) (string, error) {
	if err := c.reach(); err != nil {
		return "", err
	}
	c.say("entrega %s", phrase)
	return "claude", nil
}
func (c *parityWorld) Notify(title, body string) error {
	c.say("avisa %s · %s", title, body)
	return nil
}

func parityKey(name string) tea.KeyPressMsg {
	var key tea.KeyPressMsg
	parts := strings.Split(name, "+")
	for _, mod := range parts[:len(parts)-1] {
		key.Mod |= map[string]tea.KeyMod{"ctrl": tea.ModCtrl, "alt": tea.ModAlt, "shift": tea.ModShift}[mod]
	}
	last := parts[len(parts)-1]
	if code, ok := map[string]rune{"enter": tea.KeyEnter, "esc": tea.KeyEscape, "tab": tea.KeyTab, "backspace": tea.KeyBackspace, "up": tea.KeyUp, "down": tea.KeyDown,
		"home": tea.KeyHome, "end": tea.KeyEnd, "pgup": tea.KeyPgUp, "pgdown": tea.KeyPgDown}[last]; ok {
		key.Code = code
		return key
	}
	if last == "space" {
		return tea.KeyPressMsg{Code: tea.KeySpace, Text: " "}
	}
	key.Code = []rune(last)[0]
	if key.Mod == 0 {
		key.Text = last
	}
	return key
}

func playParity(t *testing.T, script parityScript) []parityFrame {
	world := &parityWorld{runs: script.Runs, script: script, fail: script.Fail, found: Found{Session: ptr("s1"), Name: "feat/clip"}}
	world.apply.Target = "claude · w1:p1"
	if err := json.Unmarshal(script.View, &world.view); err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 12, 11, 9, 0, 0, 0, time.UTC)
	root := t.TempDir()
	outcome := filepath.Join(root, "outcome")
	_ = os.MkdirAll(filepath.Join(root, "bin"), 0o755)
	_ = os.WriteFile(filepath.Join(root, "bin", "n-ein-previewer"), []byte("#!/bin/sh\n[ -s '"+outcome+"' ] || exit 0\ncat '"+outcome+"' >&2\nexit 1\n"), 0o755)
	m := New(world, "s1", brand.Painter{Color: script.Color})
	m.now = func() time.Time { return now }
	m.packageRoot = root
	if script.Herdr {
		m.apply, m.notify = world, world
	}
	quit := false
	var send func(tea.Msg)
	var run func(tea.Cmd)
	run = func(cmd tea.Cmd) {
		if cmd == nil {
			return
		}
		switch msg := cmd().(type) {
		case nil:
		case tea.QuitMsg:
			quit = true
		case tea.BatchMsg:
			for _, inner := range msg {
				run(inner)
			}
		default:
			if kind := reflect.TypeOf(msg); kind.Name() == "setClipboardMsg" {
				world.say("copia %s", reflect.ValueOf(msg).String())
			} else if kind.PkgPath() == reflect.TypeOf(m).PkgPath() {
				if _, ok := msg.(tickMsg); !ok {
					send(msg)
				}
			}
		}
	}
	send = func(msg tea.Msg) {
		next, cmd := m.Update(msg)
		m = next.(Model)
		run(cmd)
	}
	press := func(key tea.KeyPressMsg) {
		if key.String() == "o" && m.loaded && !m.modal() {
			// El editor no se abre aquí: se apunta y se contesta como si hubiera ido bien.
			if target, ok := m.editTarget(); ok {
				m.message = ""
				world.say("edita %s:%d", target.path, target.line)
				send(editorMsg{warn: target.warn})
				return
			}
		}
		if m.reviewAsk && (key.String() == "s" || key.String() == "y" || key.String() == "enter") {
			world.say("revisa")
		}
		send(key)
	}
	run(m.load("", false))
	var frames []parityFrame
	for _, step := range script.Steps {
		if quit {
			break
		}
		switch {
		case step.Resize != nil:
			send(tea.WindowSizeMsg{Width: step.Resize[0], Height: step.Resize[1]})
		case step.Key != "":
			press(parityKey(step.Key))
		case step.Text != "":
			for _, r := range step.Text {
				press(tea.KeyPressMsg{Code: r, Text: string(r)})
			}
		case step.Paste != "":
			send(tea.PasteMsg{Content: step.Paste})
		case step.Wheel > 0:
			send(tea.MouseWheelMsg{Button: tea.MouseWheelDown})
		case step.Wheel < 0:
			send(tea.MouseWheelMsg{Button: tea.MouseWheelUp})
		case step.Click != nil:
			send(tea.MouseClickMsg{X: step.Click[0], Y: step.Click[1], Button: tea.MouseLeft})
		case step.Wait != 0:
			now = now.Add(time.Duration(step.Wait) * time.Millisecond)
		case step.Tick:
			next, cmd := m.Update(tickMsg(now))
			m = next.(Model)
			// La primera orden del lote es la espera del siguiente latido.
			if !m.loaded || m.busy {
				break
			}
			if batch, ok := cmd().(tea.BatchMsg); ok {
				for _, inner := range batch[1:] {
					run(inner)
				}
			}
		case step.View != nil:
			world.view = *step.View
		case step.Fail != nil:
			world.fail = *step.Fail
		case step.Apply != nil:
			world.apply = *step.Apply
		case step.Review != nil:
			_ = os.WriteFile(outcome, []byte(*step.Review), 0o644)
		case step.Found != nil:
			world.found = *step.Found
		}
		frames = append(frames, parityFrame{Screen: m.screen(), Log: world.log, Quit: quit})
		world.log = nil
	}
	return frames
}

func TestParityScreens(t *testing.T) {
	input, output, found := strings.Cut(os.Getenv("N_EIN_PARITY"), ":")
	if !found {
		t.Skip("lo lanza tests/reviewer/parity.ts")
	}
	data, err := os.ReadFile(input)
	if err != nil {
		t.Fatal(err)
	}
	var given struct {
		Scripts []parityScript
		Printed map[string]View
		Widths  []int
	}
	if err := json.Unmarshal(data, &given); err != nil {
		t.Fatal(err)
	}
	out := struct {
		Scripts [][]parityFrame
		Printed map[string][]string
	}{Printed: map[string][]string{}}
	for _, script := range given.Scripts {
		out.Scripts = append(out.Scripts, playParity(t, script))
	}
	for name, view := range given.Printed {
		clean(&view)
		for _, width := range given.Widths {
			out.Printed[name] = append(out.Printed[name], Printed(view, width))
		}
	}
	written, err := json.Marshal(out)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(output, written, 0o644); err != nil {
		t.Fatal(err)
	}
}
