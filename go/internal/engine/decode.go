package engine

// =============================================================================
// [DATA] REGISTROS DE PI
// Cada línea de la salida de Pi es un registro JSON: la respuesta a una orden,
// un evento de la sesión o una petición de una extensión. Se decodifica con
// tolerancia: lo que no se entiende se ignora y se cuenta, sin romper la
// sesión, porque Pi publica una versión por semana.
// =============================================================================

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"time"

	"n_ein/internal/termtext"
)

type response struct {
	ID      string          `json:"id"`
	Command string          `json:"command"`
	Success bool            `json:"success"`
	Error   string          `json:"error"`
	Data    json.RawMessage `json:"data"`
}

// decoded es lo que sale de un registro.
type decoded struct {
	response *response
	events   []Event
	// cancel es el id de una petición de interfaz que no se entiende.
	cancel string
	// skipped marca un registro que el motor no conoce.
	skipped bool
}

// quiet son los registros conocidos que todavía no pinta nadie.
var quiet = map[string]bool{
	"agent_start": true, "agent_end": true, "turn_start": true, "turn_end": true,
	"message_start": true, "tool_execution_update": true,
	"session_info_changed": true, "thinking_level_changed": true,
	"summarization_retry_scheduled": true, "summarization_retry_attempt_start": true,
	"summarization_retry_finished": true, "bash_execution_update": true,
}

var quietUpdates = map[string]bool{
	"start": true, "text_start": true, "text_end": true, "thinking_start": true, "thinking_end": true,
	"toolcall_start": true, "toolcall_delta": true, "toolcall_end": true, "done": true, "error": true,
}

var quietMethods = map[string]bool{"setWidget": true, "setTitle": true, "set_editor_text": true}

type content struct {
	Type     string `json:"type"`
	Text     string `json:"text"`
	Thinking string `json:"thinking"`
}

func decode(line []byte) decoded {
	var head struct {
		Type string `json:"type"`
	}
	if json.Unmarshal(line, &head) != nil {
		return decoded{skipped: true}
	}
	var result decoded
	var err error
	switch head.Type {
	case "response":
		result.response = &response{}
		err = json.Unmarshal(line, result.response)
	case "message_update":
		result, err = decodeUpdate(line)
	case "message_end":
		result, err = decodeMessage(line)
	case "tool_execution_start":
		var record struct {
			ID   string `json:"toolCallId"`
			Name string `json:"toolName"`
			Args any    `json:"args"`
		}
		err = json.Unmarshal(line, &record)
		args, _ := cleanValue(record.Args).(map[string]any)
		result.events = []Event{ToolStarted{ID: record.ID, Name: termtext.Clean(record.Name), Args: args}}
	case "tool_execution_end":
		var record struct {
			ID     string `json:"toolCallId"`
			Name   string `json:"toolName"`
			Result struct {
				Content []content `json:"content"`
				Details any       `json:"details"`
			} `json:"result"`
			Failed   bool     `json:"isError"`
			Duration *float64 `json:"durationMs"`
		}
		err = json.Unmarshal(line, &record)
		done := ToolFinished{ID: record.ID, Name: termtext.Clean(record.Name), Failed: record.Failed, Ran: record.Duration != nil}
		if record.Duration != nil {
			done.Duration = time.Duration(*record.Duration * float64(time.Millisecond))
		}
		var output strings.Builder
		for _, block := range record.Result.Content {
			output.WriteString(block.Text)
		}
		done.Output = termtext.Clean(output.String())
		done.Details, _ = cleanValue(record.Result.Details).(map[string]any)
		result.events = []Event{done}
	case "entry_appended":
		// El enrutador de n_ein guarda su elección como estado del modelo virtual de Pi.
		var record struct {
			Entry struct {
				Type string `json:"customType"`
				Data struct {
					State struct {
						Class  string `json:"clase"`
						Reason string `json:"motivo"`
						Route  struct {
							Model    string `json:"model"`
							Thinking string `json:"thinking"`
						} `json:"route"`
					} `json:"state"`
				} `json:"data"`
			} `json:"entry"`
		}
		if json.Unmarshal(line, &record) == nil && record.Entry.Type == "pi.virtual-model-state" && record.Entry.Data.State.Route.Model != "" {
			state := record.Entry.Data.State
			result.events = []Event{Route{
				Model: termtext.Clean(state.Route.Model), Thinking: termtext.Clean(state.Route.Thinking),
				Class: termtext.Clean(state.Class), Reason: termtext.Clean(state.Reason),
			}}
		}
	case "queue_update":
		var record struct {
			Steering []string `json:"steering"`
			FollowUp []string `json:"followUp"`
		}
		err = json.Unmarshal(line, &record)
		result.events = []Event{Queue{Steering: cleanList(record.Steering), FollowUp: cleanList(record.FollowUp)}}
	case "agent_settled":
		var record struct {
			Aborted bool `json:"aborted"`
		}
		err = json.Unmarshal(line, &record)
		result.events = []Event{Settled{Aborted: record.Aborted}}
	case "auto_retry_start":
		var record struct {
			Attempt int     `json:"attempt"`
			Max     int     `json:"maxAttempts"`
			Delay   float64 `json:"delayMs"`
			Error   string  `json:"errorMessage"`
		}
		err = json.Unmarshal(line, &record)
		result.events = []Event{Retrying{
			Attempt: record.Attempt, Max: record.Max,
			Delay: time.Duration(record.Delay * float64(time.Millisecond)), Error: termtext.Clean(record.Error),
		}}
	case "auto_retry_end":
		var record struct {
			Success bool   `json:"success"`
			Error   string `json:"finalError"`
		}
		err = json.Unmarshal(line, &record)
		result.events = []Event{Retried{Success: record.Success, Error: termtext.Clean(record.Error)}}
	case "compaction_start":
		var record struct {
			Reason string `json:"reason"`
		}
		err = json.Unmarshal(line, &record)
		result.events = []Event{Compacting{Reason: termtext.Clean(record.Reason)}}
	case "compaction_end":
		var record struct {
			Reason  string `json:"reason"`
			Aborted bool   `json:"aborted"`
			Error   string `json:"errorMessage"`
			Result  struct {
				Before int `json:"tokensBefore"`
				After  int `json:"estimatedTokensAfter"`
			} `json:"result"`
		}
		err = json.Unmarshal(line, &record)
		result.events = []Event{Compacted{
			Reason: termtext.Clean(record.Reason), Aborted: record.Aborted, Error: termtext.Clean(record.Error),
			Before: record.Result.Before, After: record.Result.After,
		}}
	case "extension_error":
		var record struct {
			Path  string `json:"extensionPath"`
			Error string `json:"error"`
		}
		err = json.Unmarshal(line, &record)
		result.events = []Event{Notice{Level: "error", Text: termtext.Clean(filepath.Base(record.Path) + ": " + record.Error)}}
	case "extension_ui_request":
		return decodeRequest(line)
	default:
		return decoded{skipped: !quiet[head.Type]}
	}
	if err != nil {
		return decoded{skipped: true}
	}
	return result
}

func decodeUpdate(line []byte) (decoded, error) {
	var record struct {
		Update struct {
			Type  string `json:"type"`
			Index int    `json:"contentIndex"`
			Delta string `json:"delta"`
		} `json:"assistantMessageEvent"`
	}
	if err := json.Unmarshal(line, &record); err != nil {
		return decoded{}, err
	}
	switch update := record.Update; update.Type {
	case "text_delta":
		return decoded{events: []Event{TextDelta{Block: update.Index, Text: termtext.Clean(update.Delta)}}}, nil
	case "thinking_delta":
		return decoded{events: []Event{ThinkingDelta{Block: update.Index, Text: termtext.Clean(update.Delta)}}}, nil
	default:
		return decoded{skipped: !quietUpdates[update.Type]}, nil
	}
}

// message es un mensaje de la conversación, tal como lo guarda y lo emite Pi.
type message struct {
	Role string `json:"role"`
	// El contenido de un mensaje del usuario puede ser una cadena: no se decodifica hasta saber el rol.
	Content  json.RawMessage `json:"content"`
	Stop     string          `json:"stopReason"`
	Error    string          `json:"errorMessage"`
	ToolCall string          `json:"toolCallId"`
	ToolName string          `json:"toolName"`
	Failed   bool            `json:"isError"`
	Duration *float64        `json:"durationMs"`
	Details  any             `json:"details"`
}

type block struct {
	Type      string `json:"type"`
	Text      string `json:"text"`
	Thinking  string `json:"thinking"`
	ID        string `json:"id"`
	Name      string `json:"name"`
	Arguments any    `json:"arguments"`
}

func (m message) blocks() ([]block, error) {
	if len(m.Content) == 0 {
		return nil, nil
	}
	if m.Content[0] == '"' {
		var whole string
		if err := json.Unmarshal(m.Content, &whole); err != nil {
			return nil, err
		}
		return []block{{Type: "text", Text: whole}}, nil
	}
	var blocks []block
	err := json.Unmarshal(m.Content, &blocks)
	return blocks, err
}

func joined(blocks []block) string {
	var text strings.Builder
	for _, b := range blocks {
		if b.Type == "text" {
			text.WriteString(b.Text)
		}
	}
	return text.String()
}

// events convierte un mensaje en lo que el motor cuenta de él. En directo, las herramientas
// llegan por sus propios registros; al leer una conversación guardada (replay) salen del
// mensaje: la llamada, del asistente, y su resultado, del mensaje que lo trae.
func (m message) events(replay bool) ([]Event, error) {
	blocks, err := m.blocks()
	if err != nil {
		return nil, err
	}
	switch m.Role {
	case "user":
		return []Event{UserMessage{Text: termtext.Clean(joined(blocks))}}, nil
	case "assistant":
		done := MessageDone{Stop: m.Stop, Error: termtext.Clean(m.Error)}
		var calls []Event
		for index, b := range blocks {
			switch b.Type {
			case "text":
				done.Blocks = append(done.Blocks, Block{Index: index, Text: termtext.Clean(b.Text)})
			case "thinking":
				done.Blocks = append(done.Blocks, Block{Index: index, Thinking: true, Text: termtext.Clean(b.Thinking)})
			case "toolCall":
				args, _ := cleanValue(b.Arguments).(map[string]any)
				calls = append(calls, ToolStarted{ID: b.ID, Name: termtext.Clean(b.Name), Args: args})
			}
		}
		if !replay {
			calls = nil
		}
		return append([]Event{done}, calls...), nil
	case "toolResult":
		if !replay {
			return nil, nil
		}
		result := ToolFinished{ID: m.ToolCall, Name: termtext.Clean(m.ToolName), Output: termtext.Clean(joined(blocks)), Failed: m.Failed, Ran: m.Duration != nil}
		if m.Duration != nil {
			result.Duration = time.Duration(*m.Duration * float64(time.Millisecond))
		}
		result.Details, _ = cleanValue(m.Details).(map[string]any)
		return []Event{result}, nil
	}
	return nil, nil
}

func decodeMessage(line []byte) (decoded, error) {
	var record struct {
		Message message `json:"message"`
	}
	if err := json.Unmarshal(line, &record); err != nil {
		return decoded{}, err
	}
	events, err := record.Message.events(false)
	return decoded{events: events}, err
}

func decodeRequest(line []byte) decoded {
	var record struct {
		ID          string   `json:"id"`
		Method      string   `json:"method"`
		Title       string   `json:"title"`
		Message     string   `json:"message"`
		Options     []string `json:"options"`
		Placeholder string   `json:"placeholder"`
		Prefill     string   `json:"prefill"`
		Timeout     float64  `json:"timeout"`
		Level       string   `json:"notifyType"`
		Key         string   `json:"statusKey"`
		Status      string   `json:"statusText"`
	}
	if err := json.Unmarshal(line, &record); err != nil {
		// BLINDAJE -> Una pregunta ilegible no puede quedarse esperando: si trae id, se cancela.
		var bare struct {
			ID string `json:"id"`
		}
		_ = json.Unmarshal(line, &bare)
		return decoded{skipped: true, cancel: bare.ID}
	}
	switch method := Method(record.Method); method {
	case AskConfirm, AskSelect, AskInput, AskEditor:
		question := Question{
			ID: record.ID, Method: method,
			Title: termtext.Clean(record.Title), Message: termtext.Clean(record.Message),
			Placeholder: termtext.Clean(record.Placeholder), Prefill: termtext.Clean(record.Prefill),
			Timeout: time.Duration(record.Timeout * float64(time.Millisecond)),
		}
		for _, option := range record.Options {
			question.Options = append(question.Options, termtext.Clean(option))
		}
		return decoded{events: []Event{question}}
	case "notify":
		level := record.Level
		if level != "warning" && level != "error" {
			level = "info"
		}
		return decoded{events: []Event{Notice{Level: level, Text: termtext.Clean(record.Message)}}}
	case "setStatus":
		return decoded{events: []Event{Status{Key: record.Key, Text: termtext.Clean(record.Status)}}}
	}
	if quietMethods[record.Method] {
		return decoded{}
	}
	// FAIL CLOSED -> Un método nuevo puede ser un diálogo que espera respuesta: cancelarlo es lo
	// seguro, y Pi ignora la respuesta si no esperaba ninguna.
	return decoded{skipped: true, cancel: record.ID}
}

func cleanList(values []string) []string {
	for index, value := range values {
		values[index] = termtext.Clean(value)
	}
	return values
}

// cleanValue limpia todas las cadenas de un valor JSON ya decodificado.
func cleanValue(value any) any {
	switch v := value.(type) {
	case string:
		return termtext.Clean(v)
	case map[string]any:
		for key, child := range v {
			v[key] = cleanValue(child)
		}
	case []any:
		for index, child := range v {
			v[index] = cleanValue(child)
		}
	}
	return value
}
