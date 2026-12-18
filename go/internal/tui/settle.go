package tui

// =============================================================================
// [UI] LO QUE SE ASIENTA
// Las transiciones de la sesión: un recibo que termina, el texto que llega a
// ráfagas, el medidor y la tarea del carril, el título de una pregunta y un
// aviso que se va. Todas duran menos de medio segundo, tocan pocas celdas y
// solo existen con todo el movimiento: en calma cada cosa aparece ya asentada.
// =============================================================================

import (
	"time"
	"unicode/utf8"

	"n_ein/internal/brand"
	"n_ein/internal/workdoc"
)

const (
	// stepFor es lo que dura un paso de una transición: un fotograma del reloj.
	stepFor = 80 * time.Millisecond
	// settleFor es lo que tarda una marca en girar a su visto: tres pasos.
	settleFor = 3 * stepFor
	// spinFor es lo que gira el número del título de una pregunta al abrirse.
	spinFor = 4 * stepFor
	// easeFor es lo que tarda el medidor de contexto en llegar a su valor.
	easeFor = 400 * time.Millisecond
	// fadeFor es el final de un aviso pasajero, cuando se apaga; fadeLimit, el ancho hasta el
	// que se apaga en vez de irse sin más: apagarlo repinta todas sus celdas.
	fadeFor   = 400 * time.Millisecond
	fadeLimit = 40
	// revealLeast es lo menos que avanza por fotograma el texto que llega.
	revealLeast = 6
)

// animate pide el reloj durante lo que dura una transición.
func (m *Model) animate(lasts time.Duration) {
	if m.motion != MotionFull {
		return
	}
	if end := m.now().Add(lasts); end.After(m.until) {
		m.until = end
	}
}

// settleStep dice en qué paso va lo que empezó a asentarse en since: 0, 1 o 2, o -1 si ya
// terminó o si no hay movimiento.
func (m *Model) settleStep(since time.Time) int {
	if m.motion != MotionFull || since.IsZero() {
		return -1
	}
	elapsed := m.now().Sub(since)
	if elapsed < 0 || elapsed >= settleFor {
		return -1
	}
	return int(elapsed / stepFor)
}

// settling pinta la marca de algo que se asienta: `▸` en acento, `▪` y la marca final, las dos
// últimas en el tono de lo vivo. final se devuelve tal cual cuando ya no hay nada girando.
func (m *Model) settling(since time.Time, glyph, final string) string {
	switch m.settleStep(since) {
	case 0:
		return m.p.Fg(brand.Yellow, "▸")
	case 1:
		return m.p.Fg(brand.Concrete, "▪")
	case 2:
		return m.p.Fg(brand.Concrete, glyph)
	}
	return final
}

// spin es el número de un título mientras gira al abrirse: tres cifras cualesquiera que se
// asientan en number.
func (m *Model) spin(since time.Time, number int) int {
	if m.motion != MotionFull || since.IsZero() {
		return number
	}
	elapsed := m.now().Sub(since)
	if elapsed < 0 || elapsed >= spinFor {
		return number
	}
	return 100 + (int(elapsed/stepFor)*397+211)%900
}

// pacing dice si la entrada es texto del mensaje que sigue llegando y se enseña a ritmo.
func (m *Model) pacing(e *entry) bool {
	return m.motion == MotionFull && m.working() && (e.kind == textEntry || e.kind == thinkingEntry) && e.message == m.message
}

// advance enseña un poco más del texto que llegó a ráfagas: un tercio de lo que falta cada
// fotograma, así que alcanza al proveedor en menos de un segundo sin saltos.
func (m *Model) advance() {
	if m.motion != MotionFull || !m.working() {
		return
	}
	for index := len(m.entries) - 1; index >= 0 && index >= m.turnAt; index-- {
		e := &m.entries[index]
		if !m.pacing(e) || e.seen >= len(e.text) {
			continue
		}
		e.seen = min(len(e.text), e.seen+max(revealLeast, (len(e.text)-e.seen)/3))
		// El corte no parte una letra.
		for e.seen < len(e.text) && !utf8.RuneStart(e.text[e.seen]) {
			e.seen++
		}
		e.rev++
	}
}

// contextShown es el contexto que enseña el medidor: va desde donde estaba hasta su valor nuevo,
// frenando al llegar.
func (m *Model) contextShown() float64 {
	to := m.rail.stats.ContextPercent
	if m.motion != MotionFull || m.meterAt.IsZero() || to < 0 {
		return to
	}
	progress := float64(m.now().Sub(m.meterAt)) / float64(easeFor)
	if progress < 0 || progress >= 1 {
		return to
	}
	return m.meterFrom + (to-m.meterFrom)*(1-(1-progress)*(1-progress))
}

// taskKey es por lo que se reconoce una tarea entre dos medidas del carril: su id o, si no
// tiene, su título. El resto de la línea cambia al cerrarla.
func taskKey(task workdoc.Task) string {
	key, title := workdoc.Parts(task.Text)
	if key != "" {
		return key
	}
	return title
}

// easeRail apunta lo que cambia en el carril entre la medida anterior y la nueva: de dónde
// parte el medidor y qué tarea se acaba de cerrar.
func (m *Model) easeRail(old survey) {
	if m.motion != MotionFull {
		return
	}
	from, to := old.stats.ContextPercent, m.rail.stats.ContextPercent
	if from >= 0 && to >= 0 && int(from+0.5) != int(to+0.5) {
		m.meterFrom, m.meterAt = from, m.now()
		m.animate(easeFor)
	}
	current, working := workdoc.Current(old.tasks)
	if !working {
		return
	}
	for _, task := range m.rail.tasks {
		if task.State == workdoc.Done && taskKey(task) == taskKey(current) {
			m.flipped, m.flippedAt = taskKey(task), m.now()
			m.animate(settleFor)
		}
	}
}
