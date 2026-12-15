# Pulido de `nein tui`: lectura, movimiento, terminal y navegación

Estado: activo · Rama: feat/tui-navegacion · Tests: ./scripts/check.sh (bun + go test)
Autorización: plan acordado por rondas de selección el 15 de diciembre y «Registrar y empezar»: rama del tramo 1, este documento y construir base y lectura con un commit por tarea. Tramo 2 y siguientes, el 15 de diciembre tras ver el resumen del tramo 1: «Venga, continua, que me fio»; la rama de cada tramo se apila sobre la anterior mientras no se haya fusionado. Push, PR, merge, versión e instalación personal quedan fuera hasta que se pidan.
Objetivo: `nein tui` se lee mejor, se mueve con motivo, usa lo que la terminal ya ofrece y se navega sin salir de ella, sin perder el estilo de n_ein ni añadir dependencias. Se entrega en cuatro tramos, cada uno con su rama y su PR.
Siguiente: T22, cierre: comprobación completa tras la revisión.

Referencias: contrato visual en `docs/02-diseno.md`, sección «Estilo»; decisión de la interfaz propia en `docs/01-decisiones.md` (11 de diciembre); Gentle Shell `main` del 15 de diciembre (`lib/animation-policy.ts`, `odd/tasks/animation-modes.md`, `skills/tui-design/references/terminal-craft.md`, `docs/render-cache-performance.md`), leído como fuente, sin adoptar su código.

## Pedidos

- P1 «que se podria mejorar para un uso mas fluido y mas bonito, sin perder el estilo» → la conversación y el carril de `nein tui` (tramo 1). Sonda, en pantallas exactas por ancho y sin color: el encargo va en una banda y el turno cierra con `✓ 42 s · 6 herramientas · ctx 38%`; al cerrar el turno una racha de tres o más recibos queda en una fila (`✓ 5 herramientas   2 lee · 2 edita · 1 ejecuta  · 14 s`) con los fallidos a la vista y `enter` la despliega; un bloque de código dice su lenguaje (`┌─ go`); el pie enseña solo las teclas del contexto; al desplazarse se ve la posición; la sesión vacía enseña la marca. Sigue valiendo: `NO_COLOR` legible, ningún ancho de 40 a 200 se desborda, `ctrl+o` y `ctrl+t` como hoy.
- P2 «animacioens que no cuesten mucho en rendimiento, que lo hagan mas vistoso» → tramo 2. Sonda: una demo en terminal, sin inferencia, que Samu mira por SSH y en Herdr antes de integrar; un test cuenta las celdas que cambian por fotograma (40 como mucho, 12 fotogramas por segundo) y que con el movimiento apagado no queda más reloj que el del tiempo.
- P3 «que cosas podrian mejorar su funcionamiento y mejorar la experiencia» → la base (tramo 1), la terminal (tramo 3) y la navegación (tramo 4). Sondas: un trozo de texto que llega a una respuesta de 20 KB cuesta menos de 1 ms de componer (hoy 4 ms); copiar con `y` emite OSC 52 con el bloque elegido; el título de la pestaña dice el estado; sin foco, el fin de un turno o una pregunta envía OSC 9; el segundo `ctrl+c` sale y el primero no; `/sesiones` cambia de sesión con Pi real sin reiniciarlo; `?` enseña las teclas; la paleta, la búsqueda y el salto entre turnos responden con un motor falso.
- P4 «mirar el repo de Gentleman Shell, que tiene muchas cosas que podriamos adoptar, sin pasarnos» → de allí salen tres cosas y ninguna más: los niveles de movimiento, medir el pintado antes de animar y el clic en lo que se puede abrir.
- P5 «hagamos un plan elaborado para mejorar nein» → este documento.

Costuras de test, las que ya tiene la interfaz: pintura pura por ancho (`screen`, `block`), `Update` con el motor falso y el reloj a mano, y el motor contra Pi real y contra la transcripción grabada. Lo que no cubren, el aspecto en una terminal real, se acepta mirando por SSH y en Herdr.

## Decisiones

- Movimiento «con motivo» (elegido frente a «más vistoso» y «contrato actual»): se anima lo que cambia de estado y el trabajo en curso; todo dura menos de medio segundo salvo el indicador de trabajo. Sustituye a «una sola aparición animada y nada de animaciones en bucle» del contrato, que se reescribe en el tramo 2.
- Presupuesto de movimiento: 40 celdas por fotograma y 12 fotogramas por segundo. Motivo: componer un fotograma cuesta 0,22 ms con 260 líneas y 0,57 ms con 13 000 (medido el 15 de diciembre), así que por SSH lo que cuenta son los bytes, unos 25 por celda.
- Tres niveles de movimiento, completo, calmado y apagado, guardados con las preferencias de la interfaz; completo por defecto, también por SSH. Calmado quita el brillo y hace instantáneas las transiciones; apagado deja solo el contador de segundos. Motivo: Gentle Shell los añadió porque un pulso de 80 ms degradaba las terminales remotas, y el de `nein tui` es de 80 ms.
- Descartado: desplazamiento suave, fundidos de pantalla y degradados. Repintan la pantalla entera.
- El encargo va en una banda del tono de las palas (elegida frente a «regla con hora» y «solo contraste»). Es un fondo, y el contrato dice «sin fondos de tarjeta»: se registra como excepción, igual que las palas del Panel.
- El indicador de trabajo conserva su línea: pala, modo de actividad con brillo, tiempo y tokens del turno (elegido frente a llevarlo a la marca de la cabecera). El modo de actividad se deduce en Go con la tabla de `activity-core.ts` y un fichero de casos común; Pi no lo entrega por RPC.
- Las rachas de recibos se pliegan al cerrar el turno, no en vivo (elegido frente a plegar también en vivo y a no plegar). Una racha son tres o más recibos seguidos sin fallo; el fallido queda fuera y a la vista.
- Los tokens del turno salen de `get_session_stats` por diferencia entre medidas. Sin canal de dominio nuevo.
- El acento sigue a lo vivo: la marca de la entrada lo cede mientras ein trabaja. Los `//` de los títulos y los tonos de la respuesta no se tocan: los primeros son la regla 4 del contrato y los segundos, la decisión del 14 de diciembre de leer la salida como en Pi. El análisis inicial los contaba como exceso de acento; era un error suyo.
- El bloque de código dice su lenguaje y no lleva fondo. Motivo: la banda quedó, por elección posterior, como marca del encargo; un fondo en el código la haría menos reconocible al desplazarse.
- Aviso sin foco: título de pestaña y notificación OSC 9, sin campana (elegido frente a añadir campana y a solo el título).
- Salir pide dos `ctrl+c`: el primero vacía el borrador, que queda en el historial, o avisa durante dos segundos; `/salir` y `ctrl+d` con el editor vacío salen a la primera.
- Copiar: el foco de `tab` recorre respuestas, bloques de código y recibos, y `y` copia el elegido por OSC 52. Motivo: por SSH es el único portapapeles.
- Selector de sesiones: listar y reanudar con `switch_session`; sin árbol ni bifurcación.
- `?` solo con el editor vacío; la paleta en `alt+k`, como en Pi.
- Preguntas, modelos y cambios pasan a una interfaz común de capa antes de añadir ayuda, paleta y sesiones. Motivo: hoy son 44 comprobaciones repartidas por teclas, pie y pantalla.
- Sin dependencias nuevas: todo sale de Bubble Tea 2.0.10 y del RPC público de Pi.
- Cuatro tramos, cada uno con su rama y su PR, en este orden: base y lectura, movimiento, terminal, navegación. Este documento viaja en la rama de cada tramo y su cabecera dice cuál es.
- Fuera: temas, imágenes pegadas, sonido, efectos al pasar el ratón, bifurcar sesiones y hacer de `nein tui` la entrada por defecto.
- Sin comprobar: que OSC 52 y OSC 9 crucen Herdr por SSH. Se prueba con la demo del tramo 2, antes del tramo 3; si no cruzan, copiar cae a un fichero temporal y el aviso se queda en el título.

## Tareas

Tramo 1 · base y lectura (`feat/tui-lectura`)

- [x] T1 · Medida del pintado — `go test ./internal/tui -run '^$' -bench .`: fotograma 0,25 ms (260 y 2 600 líneas) y 0,58 ms (13 000); trozo que llega 0,60 ms con 2 KB y 4,1 ms con 20 KB; tecla 0,32 ms.
- [x] T2 · Markdown incremental — `go test ./internal/tui -run Streamed` (misma pantalla letra a letra en respuesta y razonamiento, otro ancho y texto definitivo distinto) y `-bench Stream`: un trozo sobre 20 KB pasa de 3,5 ms a 0,26 ms.
- [x] T3 · Turno con ancla y cierre — `go test ./internal/tui -run 'ATurn|OnlyAFinished|ThePrompt'`: pantalla exacta del turno con su cierre, contexto al llegar la medida, segundo turno que cuenta lo suyo, sin cierre al interrumpir, fallar o rechazarse, y banda con texto claro que sin color queda en la barra.
- [x] T4 · Rachas de recibos — `go test ./internal/tui -run 'Run|Fold|Resumed'`: conversación exacta en marcha y cerrada, dos recibos o un texto en medio no pliegan, el razonamiento oculto no parte la racha, `enter` abre y `←` pliega con el foco, sesión reanudada plegada; fotograma sin subir (0,23 ms con 100 turnos).
- [x] T5 · Un acento y código legible — `go test ./internal/tui -run 'Markdown|CodeBlock|Meters|PromptMark'`: `┌─ go` abre el bloque (sin lenguaje, ninguna línea de más; también mientras llega), medidores gris, amarillo desde 75 y rojo desde 90, y la marca de la entrada cede el amarillo con ein trabajando.
- [x] T6 · Pie y posición — `go test ./internal/tui -run 'RailRule|WithoutTheRail|FootKeys'`: tramo `┃` al final, al principio y a medio camino en la regla del carril, en la última columna sin carril y ausente en cambios o si todo cabe; las teclas ceden enteras a 64, 60, 50 y 40 columnas. Dejar el pie en tres o cuatro teclas espera a la ayuda de T19: sin `?` no hay dónde ver las demás.
- [x] T7 · Sesión vacía — `go test ./internal/tui -run 'EmptySession|WelcomeYields|FlashTheWelcome'`: pantalla exacta con la marca asentada y cuatro teclas, se va con el primer encargo y vuelve con `/nuevo`, cede en 72×16, 72×11 y 42×24, no asoma al reanudar ni con una pregunta abierta. El estado del proyecto no se repite: ya está en el carril o en su línea plegada.
- [x] T8 · Capas — `go test ./internal/tui` sin tocar un solo test: teclas, pegado, rueda, pie, cuerpo y título de preguntas, modelos y cambios pasan por `layer` y `view`; las comprobaciones repartidas por la sesión bajan de 44 a 9, que son estado propio de cada capa. Fotograma igual (0,22 ms).
- [x] T9 · Cierre del tramo 1 — `./scripts/check.sh`: «checks locales: OK» sobre `8f5aafc`, el último commit de código; sesión en vivo en tmux a 124×36 contra Pi 1.10.0 con el proveedor determinista (sesión vacía, dos turnos con banda y cierre, contexto medido, salida sin procesos); decisiones en `docs/01-decisiones.md`, excepción de la banda y capas en `docs/02-diseno.md`, uso en `docs/guia.md`.

Tramo 2 · movimiento (`feat/tui-movimiento`)

- [x] T10 · Contrato y niveles — `go test ./internal/tui -run 'Motion|Clock'` y `./cmd/n-ein -run 'Motion|HideThinking'`: `/movimiento` da la vuelta, va a un nivel nombrado, rechaza uno desconocido y guarda sin pisar la otra preferencia; el reloj late a 80, 480 y 960 ms y no late en reposo; apagado, la pala se queda en `_`. Regla reescrita en `docs/02-diseno.md`. Los avisos pasajeros entran aquí porque el comando los necesita.
- [x] T11 · Demo en terminal — `go test ./internal/tui -run Demo -race` (un turno entero con el modelo real de la interfaz hasta asentarse con sus cinco herramientas plegadas, y la interrupción a medio guion) y `./cmd/n-ein -run TUI` (`--demo` pide terminal y no admite más argumentos). `nein tui --demo`; al salir sondea OSC 52 y OSC 9.
- [x] T12 · Apertura y trabajo — `go test ./internal/tui -run 'Activity|WorkingLine|Shimmer|TokenCounts|BrandSettles'`, `./internal/engine -run StatsCount` y `bun run tests/activity.ts`: los 49 casos comunes dan lo mismo en Go y en TypeScript; la línea dice thinking, writing o el modo de la herramienta; el brillo ocupa tres celdas, avanza y descansa; `↓ 1,2k` por diferencia entre medidas; la marca vacía, a medias y asentada a los 2,2 s, sin reloj después.
- [x] T13 · Lo que se asienta — `go test ./internal/tui -run 'Settles|Resumed|Rhythm|ReadingAbove|RailEases|ToastFades'`: recibo `▸ ▪ ✓` con sus tonos y sin girar al reanudar; ráfaga de 320 letras enseñada entera en menos de un segundo con `▍`, sin mover a quien lee arriba; medidor de 38 a 78 pasando por el medio y tarea que gira; título `// NNN` que se asienta; aviso que pasa por tenue y regla antes de irse. En calma, todo de golpe. La apertura de un panel no crece: mover la conversación repintaría la pantalla, así que solo gira su número.
- [x] T14 · Cierre del tramo 2 — `go test ./internal/tui -run 'CellBudget|MeasuredException|MotionOffOnly' -v` (peor fotograma: pensando 4 celdas, recibo 21, carril 27, pregunta 3, aviso 19; apertura 90; apagado, 2); `./scripts/check.sh`: «checks locales: OK» sobre `2fbdf02`; `nein tui --demo` en vivo en tmux a 124×36: marca a medias y asentada, turno entero con actividad, pregunta contestada, racha plegada y sonda al salir con código 0.

Tramo 3 · terminal (`feat/tui-terminal`)

- [x] T15 · Título y aviso — `go test ./internal/tui -run 'WindowTitle|WithoutFocus'`: título en reposo, trabajando con su actividad y preguntando; con el foco no se avisa; sin él, la pregunta y el fin del turno se notifican, queda `✓` hasta volver y `N_EIN_TUI_NOTIFY=0` calla el aviso sin quitar la marca.
- [x] T16 · Copiar — `go test ./internal/tui -run 'Copied|Copying|CodeBlocksAre|ReceiptOutputUnfolds|CtrlOUnfolds'`: `tab` va a lo último, `y` copia la respuesta tal cual o la salida del recibo y lo dice, `c` solo el código o avisa de que no hay, `N_EIN_TUI_COPY=file` escribe un fichero 0600 y dice dónde; el foco recorre respuestas y recibos. `c` copia todos los bloques de la respuesta seguidos: elegir uno pediría numerarlos.
- [x] T17 · Clic y salida — `go test ./internal/tui -run 'Clicking|Leaving|QuitCommand|Quitting|QuitCloses'`: el clic abre la racha, enseña y guarda la salida de un recibo y abre o cambia el diff del fichero del carril, sin efecto en el encargo, con otro botón o con una pregunta abierta; el primer `ctrl+c` guarda el borrador o avisa, el aviso caduca a los dos segundos y el segundo sale; `/salir` y `ctrl+d` salen a la primera.
- [x] T18 · Cierre del tramo 3 — `./scripts/check.sh`: «checks locales: OK» sobre `c281a6a`; decisiones en `docs/01-decisiones.md` y uso en `docs/guia.md`. Dentro de Herdr por SSH no se ha probado: no hay forma de hacerlo desde aquí y queda para Samu, con la sonda de `nein tui --demo`.

Tramo 4 · navegación (`feat/tui-navegacion`)

- [x] T19 · Ayuda y paleta — `go test ./internal/tui -run 'QuestionMark|HelpScrolls|Palette|FootKeys'`: `?` con la entrada vacía abre la ayuda y con algo escrito es una letra, se desplaza en 16 filas; `alt+k` lista, filtra, ejecuta una acción propia y la de una tecla, prepara un comando de Pi sin enviarlo y dice cuando nada coincide; el pie queda en `enter envía · tab bloques · ? ayuda · ctrl+c salir`.
- [x] T20 · Sesiones — `go test ./internal/engine -run 'SwitchSession|SwitchesBetween'` (Pi 1.10.0 real: dos sesiones, cambio a la primera con su historia, el turno siguiente se guarda en ella; y el rechazo de una extensión con el Pi falso), `./internal/tui -run Sessions` (lista con la abierta marcada, filtro, cambio que repinta la conversación y mide el carril, sin cambio trabajando, impedido o sobre la abierta) y `./cmd/n-ein -run SessionsUse` (solo las de Pi).
- [x] T21 · Buscar y saltar — `go test ./internal/tui -run 'Jumping|Searching'`: `ctrl+↑` deja arriba cada encargo hasta el primero y `ctrl+↓` vuelve hasta el final; `ctrl+f` marca la coincidencia más reciente sin distinguir mayúsculas, cuenta, recorre con `enter` y `↑`, cierra con `esc` sin mover la lectura, dice cuando no hay ninguna y vuelve a buscar al borrar.
- [ ] T22 · Cierre — revisión, documentación y `./scripts/check.sh`. Pedidos: P3. Blocked by: T19, T20, T21.

## Registro

- Petición original, 15 de diciembre: «Estamos integrando la tui propia de Go. Quiero que hagas un analisis como experto en diseño grafico, y me digas que se podria mejorar para un uso mas fluido y mas bonito, sin perder el estilo. Propongas animacioens que no cuesten mucho en rendimiento, que lo hagan mas vistoso. Y como arquitecto y ingeniero de software, que cosas podrian mejorar su funcionamiento y mejorar la experiencia. Puedes basarte en OpenCode, en Claude Code y Pi. Tambien mirar el repo de Gentleman Shell, que tiene muchas cosas que podriamos adoptar, sin pasarnos. Hazme unas cuantas rondas de intent si no ves claro algo, y hagamos un plan elaborado para mejorar nein.»
- 15 de diciembre, tras tres rondas de selección: «Registrar y empezar (Recomendado)».
- 15 de diciembre, tramo 1 construido. Dos cosas del análisis inicial no se hicieron como se anunciaron y quedan dichas en Decisiones: el «único acento» se quedó en que la marca de la entrada cede el amarillo, y el bloque de código no lleva fondo. El pie de tres o cuatro teclas pasó a T19, con la ayuda. La sesión vacía enseña teclas en vez del estado del proyecto, que ya está en el carril.
- Sin mirar todavía: el aspecto con color real por SSH y dentro de Herdr (la sesión en vivo fue en un tmux local de 256 colores).
- 15 de diciembre: «Venga, continua, que me fio». La demo deja de ser una puerta: se construye como banco de pruebas y Samu la mira cuando quiera; lo que no le convenza se corrige después.
- Sin mirar todavía del tramo 2: las animaciones con color real por SSH y en Herdr, y si la sonda de la demo llega (portapapeles y notificación). De eso depende que el tramo 3 copie por OSC 52 o caiga a un fichero.
