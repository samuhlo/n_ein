# p_reviewer acordado el 20 de octubre

Samu propuso convertir su proyecto `lang-pr-review` (Python y LangGraph, hecho para aprender) en una herramienta de n_ein que, al terminar un trabajo, dé un enlace para revisarlo e interactúe con el agente. Decidió dejar `lang-pr-review` intacto como referencia y crear dentro de n_ein una herramienta nueva con personalidad propia: **p_reviewer**, invocada con `nein previewer`. Acuerdo cerrado con `intent` y confirmado; implementarlo requiere autorización aparte.

- Solo revisa trabajo de n_ein, sobre la rama local con SHA fijados; las PR de otras personas quedan fuera de alcance.
- Samu está en medio: valora cada hallazgo y solo lo que selecciona vuelve a n_ein, que lo recoge desde la conversación («aplica la revisión»). La web no escribe en el repositorio. Una segunda revisión indica qué quedó resuelto.
- El motor es el agente de n_ein sin interfaz, con CodeGraph. Puede ejecutar tests y sondas en un worktree aparte, sin commits. Un banco compara un revisor de la misma familia de modelo que el autor con otro de otra familia.
- Voz docente y lenguaje que entendería un niño, con recorrido guiado. Ayuda a Samu a explicar después qué se hizo.
- n_ein propone «¿Abro el revisor?» en una línea; nunca se lanza solo. La skill `review` no cambia. *Desde el [30 de diciembre](2026-12-30-revisor-por-riesgo.md), un encargo de riesgo alto lo lanza sin pedirlo.*
- TypeScript con Bun y `bun:sqlite`, sin LangGraph: el ritmo lo marca Samu y n_ein ya aporta el bucle de agente.
- Dos tramos: revisor completo con banco mínimo y después afinado hasta umbrales de detección y falsas alarmas.

Detalle, criterios y tareas en `WORK.md`.
