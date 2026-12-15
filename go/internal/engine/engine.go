// Package engine es el motor de una sesión de n_ein visto desde su interfaz.
package engine

// =============================================================================
// [CORE] MOTOR DE LA SESIÓN
// La interfaz pinta y recoge teclas; el motor lleva el bucle, las sesiones, los
// modelos y las herramientas. Entre ambos solo cruzan órdenes hacia dentro y
// eventos hacia fuera. Hoy el motor es Pi por RPC (pi.go); la interfaz no
// conoce su protocolo, así que otro motor serviría sin rehacerla.
// =============================================================================

import (
	"errors"
	"time"
)

// Engine es una sesión abierta.
//
// Events se lee hasta que se cierra: su último evento es Exited. Las órdenes pueden esperar a
// Pi (Abort responde cuando la sesión queda quieta; un comando de extensión, cuando termina),
// así que se llaman fuera del bucle que pinta. Todo el texto de los eventos llega ya limpio de
// secuencias de control.
type Engine interface {
	Events() <-chan Event
	// Prompt envía un encargo. Un error significa que Pi no lo aceptó; lo que falle después
	// llega por los eventos.
	Prompt(text string) (Disposition, error)
	// Steer envía un encargo con un turno en marcha: Pi lo guarda y lo entrega cuando el modelo
	// termina sus herramientas, antes de volver a preguntarle. Un comando de extensión se
	// ejecuta en el momento.
	Steer(text string) (Disposition, error)
	// Unqueue retira lo que esperaba en la cola y lo devuelve, para devolverlo al editor.
	Unqueue() ([]string, error)
	// Abort interrumpe el turno. Las preguntas abiertas, y las que lleguen mientras Pi se
	// detiene, se dan por rechazadas.
	Abort() error
	// Answer contesta una pregunta abierta.
	Answer(question string, answer Answer) error
	// Commands lista lo que se puede invocar con `/nombre` en un encargo.
	Commands() ([]Command, error)
	// NewSession empieza una conversación nueva. Devuelve falso si una extensión lo impidió.
	NewSession() (bool, error)
	// SwitchSession pasa a la conversación guardada en ese fichero, sin reiniciar el motor.
	// Devuelve falso si una extensión lo impidió.
	SwitchSession(path string) (bool, error)
	// Compact pide a Pi que resuma la conversación; el resultado llega como Compacted.
	Compact() error
	// Stats mide la sesión: el modelo elegido y cuánto contexto lleva usado.
	Stats() (Stats, error)
	// History devuelve la conversación ya guardada, como los eventos que la habrían contado:
	// es lo que se pinta al reanudar una sesión.
	History() ([]Event, error)
	// Models lista los modelos entre los que se puede elegir, y SetModel fija uno.
	Models() ([]ModelInfo, error)
	SetModel(model ModelInfo) error
	// ThinkingLevels lista los niveles de razonamiento del modelo elegido, y SetThinking fija uno.
	ThinkingLevels() ([]string, error)
	SetThinking(level string) error
	// Close cierra la sesión y espera a que no quede ningún proceso del motor.
	Close() error
}

// ErrClosed es el error de una orden enviada a un motor que ya terminó.
var ErrClosed = errors.New("el motor está cerrado")

// Disposition dice qué hizo Pi con un encargo aceptado.
type Disposition string

const (
	// Started abre un turno: acabará con Settled.
	Started Disposition = "started"
	// Queued lo deja en cola del turno en marcha.
	Queued Disposition = "queued"
	// Handled lo consumió un comando de extensión: no hay turno que esperar.
	Handled Disposition = "handled"
)

// Command es algo invocable con `/Name`. Source es «extension», «prompt» o «skill».
type Command struct {
	Name        string
	Description string
	Source      string
}

// Stats es el estado medible de la sesión. Model es `proveedor/id`; con `nein/auto`, el modelo
// que de verdad responde llega en el evento Route. ContextPercent es negativo cuando Pi aún no
// lo sabe, como justo después de compactar. Output son los tokens que el modelo lleva escritos
// en toda la sesión.
type Stats struct {
	// Session es el id de la sesión abierta, el mismo que lleva su fichero.
	Session        string
	Model          string
	Thinking       string
	ContextPercent float64
	ContextTokens  int
	ContextWindow  int
	Output         int
}

// ModelInfo identifica un modelo: `Provider/ID`, con el nombre con el que se presenta. Context
// es su ventana en tokens y Levels, los niveles de razonamiento que admite, de menos a más.
type ModelInfo struct {
	Provider string
	ID       string
	Name     string
	Context  int
	Levels   []string
}

// Event es algo que el motor cuenta a la interfaz.
type Event interface{ event() }

// UserMessage es un mensaje del usuario que entra en la conversación: el encargo que abre el
// turno o uno de la cola en el momento en que Pi lo entrega. Text es lo que recibe el modelo,
// con las skills y plantillas ya expandidas.
type UserMessage struct {
	Text string
}

// Route dice qué modelo eligió el enrutador de n_ein para el encargo, con qué esfuerzo y por
// qué clase de trabajo lo tomó.
type Route struct {
	Model    string
	Thinking string
	Class    string
	Reason   string
}

// Queue es la cola entera cada vez que cambia: lo que espera a que el modelo termine sus
// herramientas (Steering) y lo que espera al final del turno (FollowUp).
type Queue struct {
	Steering []string
	FollowUp []string
}

// TextDelta añade texto de la respuesta al bloque Block del mensaje en curso.
type TextDelta struct {
	Block int
	Text  string
}

// ThinkingDelta añade razonamiento al bloque Block del mensaje en curso.
type ThinkingDelta struct {
	Block int
	Text  string
}

// Block es un bloque de texto o de razonamiento de un mensaje terminado.
type Block struct {
	Index    int
	Thinking bool
	Text     string
}

// MessageDone cierra un mensaje del asistente. Blocks es el contenido definitivo y sustituye a
// lo acumulado con los deltas: un proveedor puede no emitir ninguno. Stop es el motivo de
// parada de Pi («stop», «toolUse», «aborted», «error»…) y Error, su detalle cuando falla.
type MessageDone struct {
	Blocks []Block
	Stop   string
	Error  string
}

// ToolStarted anuncia una herramienta. Llega antes de que la guarda pregunte por ella.
type ToolStarted struct {
	ID   string
	Name string
	Args map[string]any
}

// ToolFinished cierra una herramienta. Ran es falso cuando no llegó a ejecutarse, por ejemplo
// porque la guarda la detuvo. Details son los datos propios de cada herramienta (el diff de
// una edición, las respuestas de una pregunta), tal como los deja Pi.
type ToolFinished struct {
	ID       string
	Name     string
	Output   string
	Details  map[string]any
	Failed   bool
	Ran      bool
	Duration time.Duration
}

// Method es la forma de una pregunta de una extensión.
type Method string

const (
	AskConfirm Method = "confirm"
	AskSelect  Method = "select"
	AskInput   Method = "input"
	AskEditor  Method = "editor"
)

// Question es una pregunta de una extensión: la sesión espera hasta que se conteste con Answer.
// Con Timeout distinto de cero, Pi la da por cancelada al pasar ese tiempo.
type Question struct {
	ID          string
	Method      Method
	Title       string
	Message     string
	Options     []string
	Placeholder string
	Prefill     string
	Timeout     time.Duration
}

// Notice es un aviso de una extensión. Level es «info», «warning» o «error».
type Notice struct {
	Level string
	Text  string
}

// Status es una entrada de la barra de estado de una extensión; con Text vacío se retira.
type Status struct {
	Key  string
	Text string
}

// Retrying avisa de que el proveedor falló con un error transitorio y Pi volverá a intentarlo
// tras Delay.
type Retrying struct {
	Attempt int
	Max     int
	Delay   time.Duration
	Error   string
}

// Retried cierra los reintentos: con Success falso, Error es el fallo definitivo.
type Retried struct {
	Success bool
	Error   string
}

// Compacting avisa de que Pi resume la conversación para liberar contexto. Reason es
// «manual», «threshold» u «overflow».
type Compacting struct {
	Reason string
}

// Compacted cierra una compactación. Si no se canceló (Aborted) ni falló (Error), Before y
// After son los tokens de contexto antes y después.
type Compacted struct {
	Reason  string
	Aborted bool
	Error   string
	Before  int
	After   int
}

// Settled cierra un turno: Pi no seguirá solo.
type Settled struct {
	Aborted bool
}

// Exited es el último evento: el motor terminó. Err es nil cuando lo cerró Close; si no,
// lleva la causa que Pi dejó en su salida de errores.
type Exited struct {
	Err error
}

func (UserMessage) event()   {}
func (Queue) event()         {}
func (Route) event()         {}
func (TextDelta) event()     {}
func (ThinkingDelta) event() {}
func (MessageDone) event()   {}
func (ToolStarted) event()   {}
func (ToolFinished) event()  {}
func (Question) event()      {}
func (Notice) event()        {}
func (Status) event()        {}
func (Retrying) event()      {}
func (Retried) event()       {}
func (Compacting) event()    {}
func (Compacted) event()     {}
func (Settled) event()       {}
func (Exited) event()        {}

// Answer es la respuesta a una Question. Su valor cero cancela: es lo seguro.
type Answer struct {
	kind  answerKind
	value string
}

type answerKind int

const (
	cancelled answerKind = iota
	confirmed
	declined
	valued
)

// Cancel cierra la pregunta sin contestarla: para una confirmación equivale a «no».
func Cancel() Answer { return Answer{} }

// Confirm contesta una confirmación.
func Confirm(yes bool) Answer {
	if yes {
		return Answer{kind: confirmed}
	}
	return Answer{kind: declined}
}

// Value contesta una selección, una entrada o un editor.
func Value(text string) Answer { return Answer{kind: valued, value: text} }
