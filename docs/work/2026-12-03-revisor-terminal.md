# p_reviewer en la terminal

Estado: activo · Rama: feat/revisor-terminal · Tests: ./scripts/check.sh (bun + go test)
Autorización: implementar el plan del 3 de diciembre («1 1 Si 2 recomendacion 3 recomendacion. Hazlo»): TUI en Go, apertura en Herdr, aplicar hacia el agente, retirar la web y las mejoras de la segunda fase, con commits en esta rama. Merge, push, PR, versión e instalación personal quedan fuera.
Objetivo: el revisor se usa desde la terminal, también por SSH: TUI en Go con la estética y las teclas del launcher, que se abre en una pestaña de Herdr y devuelve la selección al agente. La web desaparece.
Siguiente: T8.

## Pedidos

- P1 «montarlo con la misma estetica en Go, y que se abriera en terminal, con una navegacion como el launcher de nein (rollo neovim)» → `nein previewer`, Panel `r`, `n-ein-previewer open`. Sonda: en un proyecto con revisión, `nein previewer` abre la TUI con recorrido, hallazgos y diff; valorar, motivo y selección se guardan (`handoff` los lista) y nada de la web se pierde (ver P5).
- P2 «que me abriera en otra pestaña de Herdr si detecta que estoy ahi, o en una terminal nueva si no» + decisión 3 → final de `review` y `chain`, `open` (skill, `/nein:revisor` de Pi, `nein-revisor` de Claude). Sonda: sin TTY y con `HERDR_ENV=1`, crea una pestaña `revisor · repo/rama` con foco que ejecuta el launcher, o enfoca la que ya existe; sin Herdr imprime el comando; con TTY abre en el sitio. Real dentro de Herdr.
- P3 «mejoras ... rollo mejor comunicacion directa con nein» + decisión 2 → tecla `a`. Sonda: con el agente de origen libre y en el mismo repositorio, tras confirmar se envía «aplica la revisión» y se enfoca su pestaña; agente trabajando, otro repositorio, sin origen o sin selección: no se envía nada y se dice por qué; sin Herdr se muestra y copia la frase.
- P4 Decisión 1, retirar la web en la misma entrega → `previewer/web`, `server.ts`, `open.ts`, `check` de doctor, instalador, smoke, typecheck, banco de evals, docs. Sonda: `rg` no encuentra consumidores de la web; doctor informa del revisor sin «web compila»; tests del instalador y smoke en verde.
- P5 Imprescindibles del plan: igualar la web (cabecera, especificación, recorrido, hallazgos con su evidencia, valorar/motivo/seleccionar con sus reglas, pendientes/omisiones/apartados, cadena e histórico de solo lectura, capturas), diff de 4 MB con marcas y saltos (`ctrl+o` vuelve), actualización automática conservando posición y borrador, español/inglés, monocromo sin TTY. Sonda: tests de render y de vista con las aserciones que hoy cubren `previewer-web`, `previewer-chains` y `previewer-context`.
- P6 Segunda fase del plan → `o` abre `$EDITOR +línea` avisando si el archivo cambió, enlaces OSC 8 y copia OSC 52 (`y`), progreso de una revisión en curso, `R` vuelve a revisar con confirmación y aviso de Herdr al acabar. Sonda: tests de cada acción con dobles de proceso; real en Herdr.

Costuras de test: `buildView` y el despachador stdio en TS; en Go, render puro, `Update` con un cliente falso, el cliente stdio contra un proceso de prueba y el adaptador de Herdr con un `herdr` falso en `PATH`. Contrato TS↔Go: `tests/fixtures/previewer-view.json`, validado por tipos en TS y decodificado en Go sin campos desconocidos.

## Decisiones

- Go pinta y navega; TS sigue dueño del almacén, el esquema, la composición de la vista, el motor y el traspaso. Se hablan por JSON en líneas sobre la entrada/salida de `n-ein-previewer serve --stdio`: sin puerto, token ni servidor en segundo plano.
- La vista llega preparada (orden, números, marcas, anclas, diff partido, etiquetas de sonda y consumo): Go no duplica reglas.
- Abrir: con TTY, en el sitio; sin TTY (agente, comandos de Pi/Claude), pestaña de Herdr si `HERDR_ENV=1`, y si no, el comando para abrirlo. Nunca una ventana gráfica: por SSH saldría en el Mac mini.
- El origen (panel y pestaña del agente) lo guarda quien abre, por sesión, para que una pestaña reutilizada sepa a quién responder.
- El texto del modelo se limpia de secuencias de control antes de pintarse: es el equivalente al escape HTML de la web.
- Fuera: reescribir motor o almacén en Go, resaltado de sintaxis, diff lado a lado, ratón, teclas configurables, explorador de todas las sesiones, tmux/zellij, ventanas gráficas, `report-metadata`, animaciones nuevas.

## Tareas

- [x] T1 · Contrato de datos — `tests/previewer-view.ts` (rojo por módulo ausente, verde), cadenas y contexto con `buildView` y la muestra; proceso real por stdio; typecheck.
- [x] T2 · TUI mínima — `go test ./internal/reviewer` (contrato rojo→verde, cliente stdio con servidor falso, incluido el cuelgue ante una respuesta ilegible); en vivo en un panel de Herdr: valorar, motivo y selección aparecen en `handoff`.
- [x] T3 · Paridad con la web — `model_test.go` (evidencia y detalle plegado, especificación, recorrido y capturas, diff con marcas y plegados, cadena e histórico de solo lectura, filtro, actualización que conserva cursor e histórico, inglés); la limpieza de control falla si se desactiva; en vivo: `c` y `ctrl+o`. Mismo commit que T2.
- [x] T4 · Apertura — `open_test.go` (pestaña nueva con orden entrecomillada y origen, reutilizar la de la rama, comilla o fallo de Herdr → orden manual, fuera de Herdr) y `tests/previewer-open.ts` (rojo por módulo ausente, verde); real en Herdr: `open` sin terminal abrió «revisor · demo/feat/clip» con la TUI y una segunda petición la enfocó.
- [x] T5 · Aplicar hacia el agente — `apply_test.go` (envío y foco al agente libre del repositorio; ocupado, bloqueado, otra carpeta, sin agente, sin origen o panel cerrado no escriben; confirmación, cancelación, frase de cadena, sin Herdr o sin selección solo guían); real en Herdr con un sustituto inofensivo llamado `claude`: recibió «aplica la revisión» tras `s`, y con estado working se negó.
- [x] T6 · Retirar la web — sin `previewer/web`, `server.ts` ni `open.ts`; `doctor` dice «TUI lista»; instalador, smoke (canal stdio y `check` del paquete instalado), tipos, contexto y cadenas sin la web; `prelo/open.ts` imprime la orden de la TUI; decisión del 3 de diciembre, frontera y guía actualizadas. Tests de Go y del revisor en verde.
- [x] T7 · Segunda fase — `progress` en `tests/previewer-view.ts` (rojo→verde) y `actions_test.go` (progreso con tiempo y actividad, `y`, `o` con aviso si el archivo o la cita no son los revisados, `R` pregunta, lanza en segundo plano, avisa y relee; se niega con otra rama, cadena o revisión en curso; salir la cancela con SIGTERM); en vivo: progreso en la cabecera y `o` abrió `+2 text.ts`. OSC 52 no se pudo comprobar en el portapapeles del portátil.
- [ ] T8 · Cierre — suite completa, `review`, aceptación real en Herdr. Blocked by: T1–T7.

## Registro

- 3 dic · Petición: «Uso casi siempre ssh al macmini para trabajar de momento, basicamente porque lo tengo siempre encendido y me es mas comodo. Lo uso con herdr para que me sea mas comodo. El caso que tal y como tengo ahora mismo el previewr, por web, me esta siendo incomodo de usar. Estaba pensando en que tal seria montarlo con la misma estetica en Go, y que se abrira en terminal, con una navegacion como el launcher de nein ( rollo neovim ), que me abriera en otra pestaña de Herdr si detecta que estoy ahi, o en una terminal nueva si no. Ademas, que mejoras se le podria meter con Go y terminal ( rollo mejor comunicacion directa con nein ), investiga para hacer un buen subproducto. Hazme un plan, buscando los puntos fuertes y debiles, que deberia tener si o si y que cosas ves mas innecesarias para nein.»
- 3 dic · Respuesta al plan: «1 1 Si 2 recomendacion 3 recomendacion. Hazlo». Decisiones: retirar la web en la misma entrega; `a` envía tras confirmar con guardas; fuera de Herdr, en el sitio o el comando, sin ventanas gráficas.
- 3 dic · Revisión (Spec y Standards) antes de cerrar: `a` podía aplicar la selección de otra sesión si el repositorio había cambiado de rama (guarda nueva, `branch`); `nein previewer --chain X` y `--once` no entraban por la TUI; faltaba la pasada monocroma prometida (`--once`); el aviso de Herdr se lanzaba dentro de `Update`; caché de diffs sin tope; una palabra ausente en un idioma rompía la TUI (test de las dos tablas). Medido: diff de 100 000 filas, 96 ms en cargar y movimientos instantáneos.
- 3 dic · El smoke del paquete probaba sin querer la instalación preview del usuario: una sesión de n_ein exporta `N_EIN_ROOT` y el launcher lo antepone a su ubicación, así que la línea antigua «web compila» salía de `~/.n_ein/installations/preview`. El smoke ahora quita `N_EIN_ROOT`.
- 3 dic · `herdr agent prompt` exige que el agente sea el proceso en primer plano del panel: un `cat` anunciado con `report-agent` no vale. La prueba real usó un binario Go mínimo llamado `claude` (una copia de `/bin/cat` la mata macOS por su firma).
- 3 dic · Causa medida de la incomodidad: el servidor escucha en 127.0.0.1 con puerto aleatorio (`server.ts:193`) y solo acepta ese nombre (`server.ts:140`); por SSH hace falta un túnel que caduca con cada arranque. Herdr 0.8.0 comprobado en vivo: `tab create` devuelve `tab` y `root_pane`, `agent get` da `agent_status` y `cwd`, y las herramientas del agente heredan `HERDR_PANE_ID`.
