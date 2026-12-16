# El revisor se deja recorrer, usa el mejor modelo y busca vulnerabilidades

Estado: cerrado · Rama: feat/revisor-seguridad · Tests: ./scripts/check.sh (bun + go test)
Autorización: implementación pedida el 16 de diciembre («Necesito que le heches un ojo a como esta, y ademas, que siempre revise los cambios con el mejor modelo si pido una revision»), con commits en esta rama. Las cuatro decisiones de abajo las eligió Samu por el selector, incluido el banco con revisiones reales (gasta cuota). Publicar, fusionar y hacer push no se han pedido.
Objetivo: la TUI de p_reviewer se recorre con la rueda y las teclas hasta el final de cada vista; cada revisión usa el modelo de la clase `riesgo` y dice con cuál revisó; el revisor busca vulnerabilidades y fallos típicos de código y los enseña como seguridad, con un banco que lo demuestra.
Siguiente: nada dentro de este encargo. Instalarlo en la preview personal, fusionarlo y publicarlo están por decidir.

## Pedidos

- P1 «me abre en otra pantalla de herdr, pero no me deja hacer scroll ni moverme por el» → `go/internal/reviewer` (`model.go`, `render.go`, `words.go`, `run.go`) y la guía. Observado en su pestaña `revisor · miolo/feat/editar-tareas`: el hallazgo 03 queda cortado por abajo, la rueda no hace nada y `j` no baja. Sonda: con la revisión de miolo en una pestaña de Herdr, la rueda desplaza, `j` sobre el último hallazgo lo enseña entero y sigue hasta «pendiente», y una vista sin hallazgos también se desplaza.
- P2 «que siempre revise los cambios con el mejor modelo si pido una revision» → `previewer/src/engine.ts` (`REVIEWER`), `runner.ts`, `chains.ts` (la huella de la cadena lleva el modelo), la cabecera de la TUI y la salida de `review`. Sonda: una revisión real queda guardada con el modelo de `riesgo` de `models.json` y lo nombra; sin puente de Claude, revisa con Sol 6.2 y dice por qué.
- P3 «Esto deberia ser una especie de coderabit […] si no detecta fallos de seguridad, fallos tipicos de codigo y cagadas que puedan crear vulnerabilidades no sirve de nada» → `previewer/agent/reviewer.md`, `finding.ts` y `report.ts` (clase de hallazgo), `view-model.ts`, `handoff.ts`, la TUI de Go (`words.go`, `render.go`, `view.go`) y el banco `evals/previewer`. Sonda: el banco de seguridad, con revisiones reales, encuentra las vulnerabilidades sembradas y no avisa en el caso limpio.

Costuras de test: `go test ./internal/reviewer` (teclas, rueda y pantalla pintada del modelo), `bun run tests/previewer-*.ts` (motor con un agente falso, contrato de la vista, traspaso) y el banco con modelo real para la detección.

## Decisiones

- **Modelo: el de la clase `riesgo`** de la tabla de modelos (hoy `claude-bridge/claude-fable-5-2` alto). Sustituye la decisión del 21 de octubre (Sol 6.1 fijo) y la nota del 11 de diciembre que lo conservaba. Elegida frente a Fable 5.2 fijo y a Sol 6.2 con esfuerzo máximo.
- **Sin el modelo elegido, revisa con Sol 6.2 y lo dice.** «Sin él» es que falte el puente o el Claude gestionado, o que el modelo falle antes de completar su primer mensaje (sin sesión, sin cuota, petición rechazada); la revisión nombra el modelo usado y el motivo. Un fallo con la revisión ya empezada sigue siendo una revisión fallida. Un modelo pedido a mano (el banco) no se sustituye. Elegida frente a fallar sin revisar.
- **Vulnerabilidades: las de la rama y las del código que toca.** Las que ya estaban en las funciones y archivos tocados se reportan marcadas como anteriores a la rama. Elegida frente a «solo lo que introduce la rama». La regla de no culpar a la rama de fallos heredados sigue valiendo para lo que no es seguridad.
- **Evidencia: banco pequeño con revisiones reales** (inyección, permiso que falta, ruta que se escapa, secreto en un log, XSS y un caso limpio) con el modelo elegido.
- El ratón sigue la decisión de `nein tui` del 14 de diciembre: la interfaz pide rueda y clic, seleccionar texto pide `mayús`, y `N_EIN_TUI_MOUSE=0` lo devuelve a la terminal.
- Fuera de alcance: la skill `review` de la conversación, el corpus `t8-15-v1` y sus umbrales, y publicar una versión.

## Tareas

- [x] T1 · Desplazamiento de la TUI — `go test ./internal/reviewer` (rojo antes: 8 casos de `scroll_test.go`) y en vivo en una pestaña de Herdr con una copia de la revisión de miolo: `j j` enseña entero el hallazgo 03 que salía cortado, la rueda (eventos SGR enviados al panel) sube y baja, y el pie dice «↓ 4 líneas más».
- [x] T2 · Modelo de `riesgo` en el revisor — `bun run tests/previewer-engine.ts` y `previewer-store.ts` (rojo antes), `go test ./internal/reviewer`, y tres revisiones reales desde el checkout: Fable 5.2 por el puente encontró y reprodujo el fallo sembrado (48 s, guardada con `claude-bridge/claude-fable-5-2`); con el Claude del canal dev sin sesión revisó Sol 6.2 y lo dijo; y un `touch` desde el bash del revisor por el puente no pudo escribir en el hogar ni en el repositorio original, sí en la copia.
- [x] T3 · Pasada de seguridad — `bun run tests/previewer-engine.ts`, `-store`, `-view` y `-handoff` (rojo antes) y `go test ./internal/reviewer -run Security`: la marca llega del informe al almacén, la vista, el traspaso y la tarjeta de la TUI, con «ya estaba antes de la rama» y el filtro por «seguridad». Que el revisor las encuentre de verdad lo mide T4.
- [x] T4 · Banco de seguridad — `bun evals/previewer/security/validate.ts` (lo sembrado se explota, lo limpio aguanta) y doce revisiones reales con juez: Fable 5.2 por el puente 7/7 encontradas y reproducidas, 23/23 avisos válidos, 0 alarmas de seguridad en el caso limpio; Sol 6.2 7/7, 5 reproducidas, 2 avisos de seguridad en el caso limpio. Informe en `evals/results/2026-12-16-revisor-seguridad.md`.
- [x] T5 · Decisiones, guía y revisión del encargo — `./scripts/check.sh` completo en verde sobre el código final, y la revisión del cambio encontró y corrigió dos cosas: `k` hacía rebotar la página en una terminal muy baja (lo cubre un recorrido de todas las vistas a cuatro alturas) y una revisión por el puente decía haber costado 0,00 $. Sonda final en Herdr con una copia de la base de datos real: migró de 6 a 7 con su copia de seguridad, la cabecera nombra el modelo y la rueda y `j` recorren la revisión de miolo.

Commits: T1 `528619d` y `1726aac` · T2 `d6739ed` y `1da2573` · T3 `2755228` · T4 `d5e1328` y `6a0e2c4` · T5, el de este cierre.

## Registro

- 16 de diciembre · Petición original: «Estoy teniendo un problema con el revisor ( el previewer ) el cual me abre en otra pantalla de herdr, pero no me deja hacer scroll ni moverme por el. Necesito que le heches un ojo a como esta, y ademas, que siempre revise los cambios con el mejor modelo si pido una revision. Esto deberia ser una especie de coderabit por decirlo de alguna forma, si no detecta fallos de seguridad, fallos tipicos de codigo y cagadas que puedan crear vulnerabilidades no sirve de nada.»
- 16 de diciembre · Respuestas del selector: «El de tu clase «riesgo»», «Revisa con Sol 6.2 y lo dice», «Las de la rama y las del código que toca», «Banco pequeño con revisiones reales».
- Resultado: los tres pedidos hechos y comprobados. Las decisiones duraderas están en `docs/01-decisiones.md` («El revisor usa el mejor modelo y se deja recorrer») y la medición en `evals/results/2026-12-16-revisor-seguridad.md`.
- Comprobación final: `./scripts/check.sh` en verde; doce revisiones reales del banco y tres de T2.
- Queda pendiente, fuera del encargo:
  - La instalación personal de Samu sigue con el revisor anterior hasta instalar o publicar esta rama. Su base de datos está en el esquema 6; al abrirla el revisor nuevo pasa al 7 con copia de seguridad, y el binario anterior ya no la lee.
  - Cada revisión por el puente deja la transcripción de Claude Code de su copia desechable en `~/.n_ein/<canal>/claude/projects/`. No se limpia.
  - Las salvaguardas de Claude pueden rechazar un mensaje con vocabulario de ataque. En el primero revisa el respaldo; a mitad, la revisión falla. No ocurrió en el banco.
  - El corpus `t8-15-v1` no se ha repetido con el modelo nuevo.
  - La rama sale de `main`; `feat/tui-navegacion` sigue sin fusionar y no toca el revisor.
