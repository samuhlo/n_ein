package tui

// =============================================================================
// [UI] MOVIMIENTO
// Se anima lo que cambia de estado y el trabajo en curso, nunca por adorno. Por
// SSH lo que cuesta no es componer el fotograma sino las celdas que cambian,
// así que hay tres niveles y un único reloj que late según el nivel. Cada
// animación es una función del tiempo: no guarda fotogramas, se pregunta en
// qué punto va.
// =============================================================================

import (
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
)

// Motion es cuánto se mueve la interfaz.
//
// El valor cero es MotionCalm: la interfaz tal como era antes de tener movimiento. Quien abre
// la sesión pide el nivel guardado, MotionFull si no hay ninguno.
type Motion int

const (
	// MotionCalm deja la pala girando despacio y hace instantáneo todo lo demás.
	MotionCalm Motion = iota
	// MotionFull anima las transiciones y el trabajo en curso.
	MotionFull
	// MotionOff no mueve nada: solo corre el contador de segundos.
	MotionOff
)

var motionNames = map[Motion]string{MotionFull: "full", MotionCalm: "calm", MotionOff: "off"}

// String es el nombre con el que se guarda el nivel.
func (level Motion) String() string { return motionNames[level] }

// ParseMotion lee un nivel guardado.
func ParseMotion(name string) (Motion, bool) {
	for level, known := range motionNames {
		if known == name {
			return level, true
		}
	}
	return MotionCalm, false
}

const (
	// toastFor es lo que dura a la vista un aviso pasajero.
	toastFor = 4 * time.Second
	// toastLimit acota su ancho: comparte fila con lo que ein hace.
	toastLimit = 60
)

// toast es un aviso pasajero: confirma algo que el usuario acaba de hacer y se va solo, sin
// quedarse en la conversación.
type toast struct {
	level, text string
	at          time.Time
}

// say deja un aviso pasajero; el anterior, si seguía a la vista, cede el sitio.
func (m *Model) say(level, text string) {
	m.toast = toast{level: level, text: text, at: m.now()}
}

// toastLine pinta el aviso pasajero mientras dura, o nada.
func (m Model) toastLine() string {
	if m.toast.text == "" || m.now().Sub(m.toast.at) >= toastFor {
		return ""
	}
	glyph, color := "·", brand.Muted
	if m.toast.level == "warning" {
		glyph, color = "?", brand.Yellow
	}
	return m.p.Fg(color, glyph+" "+ansi.Truncate(m.toast.text, toastLimit-2, "…"))
}

// pace es cada cuánto late el reloj: doce veces por segundo con todo el movimiento, dos en calma
// y una, para el contador de segundos, con él apagado.
func (m Model) pace() time.Duration {
	switch m.motion {
	case MotionFull:
		return m.tick
	case MotionOff:
		return 12 * m.tick
	}
	return 6 * m.tick
}

// setMotion cambia el nivel: al nombrado o, sin nombre, al siguiente de la vuelta. Lo dice y lo guarda.
func (m Model) setMotion(name string) (Model, tea.Cmd) {
	next, known := MotionCalm, false
	switch name = strings.ToLower(name); name {
	case "":
		next, known = map[Motion]Motion{MotionFull: MotionCalm, MotionCalm: MotionOff, MotionOff: MotionFull}[m.motion], true
	default:
		for level, word := range m.w.motionLevels {
			if name == word || name == level.String() {
				next, known = level, true
			}
		}
	}
	if !known {
		m.say("warning", m.w.motionUnknown)
		return m, nil
	}
	m.motion = next
	m.say("info", m.w.motionSet(m.w.motionLevels[next]))
	if save := m.options.SaveMotion; save != nil {
		return m, func() tea.Msg { save(next); return nil }
	}
	return m, nil
}
