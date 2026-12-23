package main

// =============================================================================
// [CHECK] LO QUE ENSEÑA EL LAUNCHER, PARA COMPARAR
// tests/launcher/parity.ts prepara proyectos y guiones; este test los lee con
// el launcher de Go y vuelca datos y pantallas, y allí se comparan con el de
// TypeScript. Sin N_EIN_PARITY no hace nada.
// =============================================================================

import (
	"bytes"
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"n_ein/internal/brand"
)

type parityRow struct{ Label, Value, Source, Action string }
type parityItem struct{ Label, Note, Key, Action string }
type parityView struct {
	Title string
	Rows  []parityRow
}
type parityHome struct {
	Name, Branch, Changes, Channel, Version string
	Runtimes                                map[string]string
}
type parityState struct {
	Views []parityView
	Menu  []parityItem
	Home  parityHome
}

func dumpState(state appState) parityState {
	out := parityState{Home: parityHome{state.home.name, state.home.branch, state.home.changes, state.home.channel, state.home.version, state.home.runtimes}}
	for index, view := range state.views {
		rows := []parityRow{}
		// La portada se elige por su menú: sus filas son las mismas.
		if index != homeView {
			for _, r := range view.rows {
				rows = append(rows, parityRow{r.label, r.value, r.source, r.action})
			}
		}
		out.Views = append(out.Views, parityView{view.title, rows})
	}
	for _, item := range state.menu {
		out.Menu = append(out.Menu, parityItem{item.label, item.note, item.key, item.action})
	}
	return out
}

func (s parityState) state() appState {
	out := appState{home: homeContext{name: s.Home.Name, branch: s.Home.Branch, changes: s.Home.Changes, channel: s.Home.Channel, version: s.Home.Version, runtimes: s.Home.Runtimes}}
	for _, item := range s.Menu {
		out.menu = append(out.menu, menuItem{item.Label, item.Note, item.Key, item.Action})
	}
	for index, view := range s.Views {
		p := panel{number: index, title: view.Title}
		for _, r := range view.Rows {
			p.rows = append(p.rows, row{r.Label, r.Value, r.Source, r.Action})
		}
		if index == homeView {
			for _, item := range s.Menu {
				p.rows = append(p.rows, row{item.Label, item.Note, item.Key, item.Action})
			}
		}
		out.views = append(out.views, p)
	}
	return out
}

type parityFound struct {
	Version     string
	Runtimes    map[string]string
	Pending     map[string]pendingRuntime
	Maintenance bool
	Versions    []string
}

type parityStep struct {
	Resize []int
	Key    string
	Text   string
	Wait   int
	// Found llega solo y Checked al pedirlo; Checked null es que GitHub no contestó.
	Found   *parityFound
	Checked json.RawMessage
}

type parityScript struct {
	Name  string
	Color bool
	Intro bool
	View  int
	State parityState
	Steps []parityStep
}

type parityFrame struct {
	Screen, Launch string
	Notes          []string
	Quit, Checking bool
}

func (f parityFound) found() updateFound {
	return updateFound{version: f.Version, runtimes: f.Runtimes, pending: f.Pending, maintenance: f.Maintenance, versions: f.Versions}
}

func playParity(script parityScript) []parityFrame {
	now := time.Date(2026, 12, 11, 9, 0, 0, 0, time.UTC)
	m := newUIModel(script.State.state(), script.View, script.Intro)
	m.started, m.now = now, now
	noticed := false
	var frames []parityFrame
	for _, step := range script.Steps {
		quit, checking := false, false
		send := func(message tea.Msg) {
			next, cmd := m.Update(message)
			m = next.(uiModel)
			if cmd == nil {
				return
			}
			if m.launch != "" {
				quit = true
				return
			}
			if key, ok := message.(tea.KeyPressMsg); ok {
				if value := key.String(); !m.focus && (value == "q" || value == "esc" || value == "ctrl+c") {
					quit = true
				} else {
					checking = true
				}
			}
		}
		switch {
		case step.Resize != nil:
			send(tea.WindowSizeMsg{Width: step.Resize[0], Height: step.Resize[1]})
		case step.Key != "":
			send(parityKey(step.Key))
		case step.Text != "":
			for _, r := range step.Text {
				send(tea.KeyPressMsg{Code: r, Text: string(r)})
			}
		case step.Wait != 0:
			now = now.Add(time.Duration(step.Wait) * time.Millisecond)
			send(introTick(now))
		case step.Found != nil:
			send(step.Found.found())
		case step.Checked != nil:
			if bytes.Equal(step.Checked, []byte(`"nada"`)) {
				send(updateChecked{})
				break
			}
			var found parityFound
			_ = json.Unmarshal(step.Checked, &found)
			send(updateChecked{found: found.found(), reached: true})
		}
		// El modelo mira el reloj de verdad al ver el aviso por primera vez: aquí manda el del guion.
		if !noticed && !m.noticeAt.IsZero() {
			noticed = true
			m.noticeAt, m.now = now, now
		}
		p := brand.Painter{Color: script.Color}
		elapsed := brand.IntroSeconds
		if m.intro {
			elapsed = m.now.Sub(m.started).Seconds()
		}
		frame := screen{width: m.width, height: m.height, elapsed: elapsed, update: m.update, brings: m.brings, maintenance: m.maintenance, blinkOff: !blink(m.now.Sub(m.noticeAt).Seconds())}
		frames = append(frames, parityFrame{Screen: render(m.state, m.view, m.row, m.filter, m.focus, p, frame), Launch: m.launch, Notes: m.notes, Quit: quit, Checking: checking})
		if quit {
			break
		}
	}
	return frames
}

func parityKey(name string) tea.KeyPressMsg {
	if code, ok := map[string]rune{"enter": tea.KeyEnter, "esc": tea.KeyEscape, "tab": tea.KeyTab, "backspace": tea.KeyBackspace, "up": tea.KeyUp, "down": tea.KeyDown}[name]; ok {
		return tea.KeyPressMsg{Code: code}
	}
	switch name {
	case "shift+tab":
		return tea.KeyPressMsg{Code: tea.KeyTab, Mod: tea.ModShift}
	case "ctrl+c":
		return tea.KeyPressMsg{Code: 'c', Mod: tea.ModCtrl}
	}
	return tea.KeyPressMsg{Code: []rune(name)[0], Text: name}
}

func TestParityScreens(t *testing.T) {
	input, output, found := strings.Cut(os.Getenv("N_EIN_PARITY"), ":")
	if !found {
		t.Skip("lo lanza tests/launcher/parity.ts")
	}
	data, err := os.ReadFile(input)
	if err != nil {
		t.Fatal(err)
	}
	var given struct {
		Places []struct {
			Root, Project string
			Env           map[string]string
		}
		Scripts []parityScript
		Notes   []struct{ Version, Text string }
	}
	if err := json.Unmarshal(data, &given); err != nil {
		t.Fatal(err)
	}
	var out struct {
		States  []parityState
		Scripts [][]parityFrame
		Notes   string
	}
	for _, place := range given.Places {
		t.Run("sitio", func(t *testing.T) {
			for name, value := range place.Env {
				t.Setenv(name, value)
			}
			out.States = append(out.States, dumpState(loadState(place.Root, place.Project)))
		})
	}
	for _, script := range given.Scripts {
		out.Scripts = append(out.Scripts, playParity(script))
	}
	var notes bytes.Buffer
	var versions []string
	texts := map[string]string{}
	for _, note := range given.Notes {
		versions = append(versions, note.Version)
		texts[note.Version] = note.Text
	}
	printNotes(&notes, brand.Painter{Color: true}, versions, func(version string) string { return texts[version] })
	out.Notes = notes.String()
	written, err := json.Marshal(out)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(output, written, 0o644); err != nil {
		t.Fatal(err)
	}
}
