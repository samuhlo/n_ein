package tui

// =============================================================================
// [UI] RACHAS DE RECIBOS
// Un turno con muchas herramientas dejaba una fila por recibo para siempre. Al
// cerrarse el turno, tres o más recibos seguidos que salieron bien quedan en
// una fila que dice cuántos fueron y de qué clase; el que falló sigue a la
// vista. La racha se abre y se pliega con el foco en los recibos.
// =============================================================================

import (
	"fmt"
	"strings"

	"github.com/charmbracelet/x/ansi"

	"n_ein/internal/brand"
)

// runSize es lo menos que tiene que medir una racha para plegarse.
const runSize = 3

// settledUntil es la primera entrada del turno en marcha: lo anterior ya no cambia.
//
// Esta y las dos siguientes se llaman por cada entrada en cada fotograma: reciben el modelo por
// puntero para no copiarlo entero cada vez.
func (m *Model) settledUntil() int {
	if m.working() {
		return min(m.turnAt, len(m.entries))
	}
	return len(m.entries)
}

// runAt mide la racha que empieza en start: dónde acaba y cuántos recibos tiene. El razonamiento
// oculto y los bloques vacíos que queden entre recibos van dentro; cualquier otra cosa, un recibo
// fallido o uno con su salida abierta la cortan.
func (m *Model) runAt(start, limit int) (end, count int) {
	end = start
	for index := start; index < limit; index++ {
		switch e := &m.entries[index]; {
		case e.kind == toolEntry && e.done && !e.open && !bad(e):
			end, count = index+1, count+1
		case e.kind == thinkingEntry && (m.hideThinking || strings.TrimSpace(e.text) == ""):
		case e.kind == textEntry && strings.TrimSpace(e.text) == "":
		default:
			return end, count
		}
	}
	return end, count
}

// walk recorre las entradas como se ven. De una racha plegada visita solo su primer recibo, con
// dónde acaba y cuántos tiene; lo demás llega con count a cero.
func (m *Model) walk(visit func(index, end, count int)) {
	limit, spread := m.settledUntil(), 0
	for index := 0; index < len(m.entries); index++ {
		e := &m.entries[index]
		if e.kind != toolEntry || m.unfolded || index < spread || index >= limit {
			visit(index, index+1, 0)
			continue
		}
		end, count := m.runAt(index, limit)
		switch {
		case count < runSize:
			visit(index, index+1, 0)
		case e.spread:
			// Abierta, sus recibos se ven uno a uno hasta el final de la racha.
			spread = end
			visit(index, index+1, 0)
		default:
			visit(index, end, count)
			index = end - 1
		}
	}
}

// foldLine es la fila de una racha plegada: «✓ 5 herramientas   2 lee · 2 edita · 1 ejecuta  · 14 s».
func (m Model) foldLine(start, end, count, width int) string {
	p := m.p
	var verbs []string
	counts := map[string]int{}
	seconds := 0.0
	for _, e := range m.entries[start:end] {
		if e.kind != toolEntry {
			continue
		}
		verb, _ := m.receipt(e.tool, e.args)
		if counts[verb] == 0 {
			verbs = append(verbs, verb)
		}
		counts[verb]++
		seconds += e.lasted.Seconds()
	}
	for index, verb := range verbs {
		verbs[index] = fmt.Sprintf("%d %s", counts[verb], verb)
	}
	head := m.w.tools(count)
	meta := ""
	// De una sesión reanudada no se sabe cuánto tardó cada herramienta.
	if seconds >= 1 {
		meta = "  · " + m.w.seconds(int(seconds+0.5))
	}
	room := max(0, width-2-ansi.StringWidth(head)-3-ansi.StringWidth(meta))
	return p.Fg(brand.Added, "✓") + " " + p.Fg(brand.Muted, head) + "   " +
		p.Fg(brand.Faint, ansi.Truncate(strings.Join(verbs, " · "), room, "…")) + p.Fg(brand.Faint, meta)
}

// spreadRun abre la racha plegada que empieza en index; dice si lo era.
func (m *Model) spreadRun(index int) bool {
	if m.unfolded || m.entries[index].kind != toolEntry || m.entries[index].spread {
		return false
	}
	if _, count := m.runAt(index, m.settledUntil()); count < runSize {
		return false
	}
	// Solo se abre desde su primer recibo: los demás no se ven mientras está plegada.
	m.entries[index].spread = true
	m.entries[index].rev++
	return true
}

// foldRun pliega la racha abierta a la que pertenece index y devuelve su primer recibo.
func (m *Model) foldRun(index int) (int, bool) {
	for head := index; head >= 0; head-- {
		e := &m.entries[head]
		if e.kind != toolEntry || !e.spread {
			continue
		}
		if end, _ := m.runAt(head, m.settledUntil()); index < end {
			e.spread = false
			e.rev++
			return head, true
		}
		return 0, false
	}
	return 0, false
}
