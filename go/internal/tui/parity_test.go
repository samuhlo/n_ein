package tui

// =============================================================================
// [CHECK] PANTALLAS PARA COMPARAR
// La interfaz en TypeScript (session/src) tiene que pintar lo mismo que esta.
// tests/session/parity.ts escribe guiones de teclas, eventos y tamaños, este
// test los ejecuta y vuelca cada pantalla, y allí se comparan celda a celda.
// Sin N_EIN_PARITY no hace nada.
// =============================================================================

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/brand"
	"n_ein/internal/difftext"
	"n_ein/internal/engine"
	"n_ein/internal/workdoc"
)

type parityEvent struct {
	Type, Text, Model, Thinking, Job, Stop, Error, ID, Name, Output, Level, Key string
	Block, Attempt, Max, Before, After                                          int
	Delay                                                                       float64
	Steering, FollowUp                                                          []string
	Blocks                                                                      []engine.Block
	Args, Details                                                               map[string]any
	Failed, Ran, Success, Aborted                                               bool
	Question                                                                    struct {
		ID, Method, Title, Message, Placeholder, Prefill string
		Options                                          []string
		Timeout                                          float64
	}
}

func (e parityEvent) event(t *testing.T) engine.Event {
	switch e.Type {
	case "user":
		return engine.UserMessage{Text: e.Text}
	case "route":
		return engine.Route{Model: e.Model, Thinking: e.Thinking, Class: e.Job}
	case "queue":
		return engine.Queue{Steering: e.Steering, FollowUp: e.FollowUp}
	case "text":
		return engine.TextDelta{Block: e.Block, Text: e.Text}
	case "thinking":
		return engine.ThinkingDelta{Block: e.Block, Text: e.Text}
	case "message":
		return engine.MessageDone{Blocks: e.Blocks, Stop: e.Stop, Error: e.Error}
	case "toolStart":
		return engine.ToolStarted{ID: e.ID, Name: e.Name, Args: e.Args}
	case "toolEnd":
		return engine.ToolFinished{ID: e.ID, Name: e.Name, Output: e.Output, Details: e.Details, Failed: e.Failed, Ran: e.Ran}
	case "question":
		q := e.Question
		return engine.Question{ID: q.ID, Method: engine.Method(q.Method), Title: q.Title, Message: q.Message, Options: q.Options,
			Placeholder: q.Placeholder, Prefill: q.Prefill, Timeout: time.Duration(q.Timeout) * time.Millisecond}
	case "notice":
		return engine.Notice{Level: e.Level, Text: e.Text}
	case "status":
		return engine.Status{Key: e.Key, Text: e.Text}
	case "retrying":
		return engine.Retrying{Attempt: e.Attempt, Max: e.Max, Delay: time.Duration(e.Delay) * time.Millisecond, Error: e.Error}
	case "retried":
		return engine.Retried{Success: e.Success, Error: e.Error}
	case "compacting":
		return engine.Compacting{}
	case "compacted":
		return engine.Compacted{Aborted: e.Aborted, Error: e.Error, Before: e.Before, After: e.After}
	case "settled":
		return engine.Settled{Aborted: e.Aborted}
	case "exited":
		return engine.Exited{Err: fmt.Errorf("%s", e.Error)}
	}
	t.Fatalf("evento desconocido: %q", e.Type)
	return nil
}

type paritySurvey struct {
	Doc               bool
	Objective, Branch string
	Tasks             []struct{ State, Text string }
	Changes           []struct {
		Path           string
		Added, Removed int
	}
	Stats engine.Stats
}

func (s paritySurvey) survey() survey {
	states := map[string]int{"open": workdoc.Open, "done": workdoc.Done, "waiting": workdoc.Waiting, "dropped": workdoc.Dropped}
	out := survey{doc: s.Doc, objective: s.Objective, branch: s.Branch, stats: s.Stats}
	for _, task := range s.Tasks {
		out.tasks = append(out.tasks, workdoc.Task{State: states[task.State], Text: task.Text})
	}
	for _, c := range s.Changes {
		out.changes = append(out.changes, change{path: c.Path, added: c.Added, removed: c.Removed})
	}
	return out
}

type parityScript struct {
	Name, Lang, Motion, Settings   string
	Color, Resumed, Models, Reopen bool
	Survey                         paritySurvey
	History                        []parityEvent
	Commands                       []engine.Command
	Files                          []string
	Patch                          string
	Sessions                       []struct {
		ID, Path, Last string
		When           int64
	}
	Steps []struct {
		Resize []int
		Key    string
		Text   string
		Paste  string
		Wait   int
		Event  *parityEvent
		Survey *paritySurvey
		Mouse  string
		At     []int
		Wheel  int
		Focus  *bool
		Queue  []string
	}
}

// parityKey traduce el nombre de una tecla a lo que entrega Bubble Tea.
func parityKey(name string) tea.KeyPressMsg {
	var key tea.KeyPressMsg
	parts := strings.Split(name, "+")
	for _, mod := range parts[:len(parts)-1] {
		key.Mod |= map[string]tea.KeyMod{"ctrl": tea.ModCtrl, "alt": tea.ModAlt, "shift": tea.ModShift}[mod]
	}
	base := parts[len(parts)-1]
	named := map[string]rune{
		"enter": tea.KeyEnter, "esc": tea.KeyEscape, "tab": tea.KeyTab, "backspace": tea.KeyBackspace, "delete": tea.KeyDelete,
		"up": tea.KeyUp, "down": tea.KeyDown, "left": tea.KeyLeft, "right": tea.KeyRight, "home": tea.KeyHome, "end": tea.KeyEnd,
		"pgup": tea.KeyPgUp, "pgdown": tea.KeyPgDown, "f1": tea.KeyF1,
	}
	if code, ok := named[base]; ok {
		key.Code = code
		return key
	}
	key.Code = []rune(base)[0]
	if key.Mod == 0 {
		key.Text = base
	}
	return key
}

type parityFrame struct {
	Screen, Title string
	Cursor        []int
	Log           []string
	Quit          bool
}

func TestParityScreens(t *testing.T) {
	input, output, found := strings.Cut(os.Getenv("N_EIN_PARITY"), ":")
	if !found {
		t.Skip("lo lanza tests/session/parity.ts")
	}
	data, err := os.ReadFile(input)
	if err != nil {
		t.Fatal(err)
	}
	var scripts []parityScript
	if err := json.Unmarshal(data, &scripts); err != nil {
		t.Fatal(err)
	}
	out := make([][]parityFrame, 0, len(scripts))
	for _, script := range scripts {
		out = append(out, playParity(t, script))
	}
	written, err := json.Marshal(out)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(output, written, 0o644); err != nil {
		t.Fatal(err)
	}
}

func playParity(t *testing.T, script parityScript) []parityFrame {
	t.Helper()
	h := open(t, 80, 24)
	if script.Models {
		h = modelling(t, 80, 24)
		if script.Settings != "" {
			h.keep(script.Settings)
		}
	}
	var log []string
	data := script.Survey.survey()
	motion, _ := ParseMotion(script.Motion)
	options := h.model.options
	options.Lang, options.Motion, options.Resumed = script.Lang, motion, script.Resumed
	options.Sessions = func() []SessionInfo {
		var list []SessionInfo
		for _, s := range script.Sessions {
			list = append(list, SessionInfo{ID: s.ID, Path: s.Path, Last: s.Last, When: time.UnixMilli(s.When).UTC()})
		}
		return list
	}
	if script.Reopen {
		options.Reopen = func() (engine.Engine, error) { return h.engine, nil }
	}
	h.model = New(h.engine, options, brand.Painter{Color: script.Color})
	h.model.now = func() time.Time { return h.now }
	h.model.tick = time.Millisecond
	h.model.inspect = func() survey {
		// El modelo que se fija en el panel es el que cuenta después la medida.
		if script.Models {
			data.stats.Model, data.stats.Thinking = h.engine.stats.Model, h.engine.stats.Thinking
		}
		return data
	}
	h.model.files = func() []string { return script.Files }
	h.model.diff = func(string) []difftext.Row { return difftext.Parse(script.Patch) }
	h.model.copy = func(text string) tea.Cmd { log = append(log, "copia "+text); return nil }
	h.model.notify = func(text string) tea.Cmd { log = append(log, "avisa "+text); return nil }
	h.engine.commands = script.Commands
	for _, event := range script.History {
		h.engine.history = append(h.engine.history, event.event(t))
	}
	h.run(h.model.loadCommands())
	h.run(h.model.loadHistory())
	h.send(surveyMsg{h.model.inspect()})

	var frames []parityFrame
	prompts, steered, answers := 0, 0, map[string]bool{}
	for _, step := range script.Steps {
		if h.quit {
			break
		}
		if !script.Models {
			h.engine.stats = data.stats
		}
		switch {
		case step.Resize != nil:
			h.send(tea.WindowSizeMsg{Width: step.Resize[0], Height: step.Resize[1]})
		case step.Key != "":
			h.send(parityKey(step.Key))
		case step.Text != "":
			h.typeText(step.Text)
		case step.Paste != "":
			h.send(tea.PasteMsg{Content: step.Paste})
		case step.Wait != 0:
			h.now = h.now.Add(time.Duration(step.Wait) * time.Millisecond)
			h.send(tickMsg(h.now))
		case step.Event != nil:
			h.send(eventMsg{step.Event.event(t)})
			if step.Event.Type == "exited" {
				h.send(closedMsg{})
			}
		case step.Survey != nil:
			data = step.Survey.survey()
			h.send(surveyMsg{data})
		case step.Mouse != "":
			mouse := tea.Mouse{X: step.At[0], Y: step.At[1], Button: tea.MouseLeft}
			h.send(map[string]tea.Msg{"press": tea.MouseClickMsg(mouse), "drag": tea.MouseMotionMsg(mouse), "release": tea.MouseReleaseMsg(mouse)}[step.Mouse])
		case step.Wheel != 0:
			button := tea.MouseWheelDown
			if step.Wheel < 0 {
				button = tea.MouseWheelUp
			}
			h.send(tea.MouseWheelMsg{X: step.At[0], Y: step.At[1], Button: button})
		case step.Focus != nil && *step.Focus:
			h.send(tea.FocusMsg{})
		case step.Focus != nil:
			h.send(tea.BlurMsg{})
		case step.Queue != nil:
			h.engine.queue = step.Queue
		}
		for ; prompts < len(h.engine.prompts); prompts++ {
			log = append(log, "encargo "+h.engine.prompts[prompts])
		}
		for ; steered < len(h.engine.steered); steered++ {
			log = append(log, "cola "+h.engine.steered[steered])
		}
		var fresh []string
		for id, answer := range h.engine.answers {
			if !answers[id] {
				answers[id] = true
				said := map[engine.Answer]string{engine.Cancel(): "nada", engine.Confirm(true): "sí", engine.Confirm(false): "no"}[answer]
				if said == "" {
					said = strings.TrimSuffix(strings.TrimPrefix(fmt.Sprintf("%v", answer), "{3 "), "}")
				}
				fresh = append(fresh, "responde "+id+" "+said)
			}
		}
		slices.Sort(fresh)
		log = append(log, fresh...)
		frame := parityFrame{Screen: h.model.screen(), Title: h.model.title(), Log: log, Quit: h.quit}
		if cursor := h.model.View().Cursor; cursor != nil {
			frame.Cursor = []int{cursor.X, cursor.Y}
		}
		frames = append(frames, frame)
		log = nil
	}
	if path := os.Getenv("N_EIN_MODELS_FILE"); script.Models && filepath.IsAbs(path) {
		if saved, err := os.ReadFile(path); err == nil && len(frames) > 0 {
			frames[len(frames)-1].Log = append(frames[len(frames)-1].Log, "ajustes "+string(saved))
		}
	}
	return frames
}
