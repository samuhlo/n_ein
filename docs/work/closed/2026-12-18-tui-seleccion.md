# Copiar con el ratón y carril desplegable en `nein tui`

Estado: cerrado · Rama: feat/tui-seleccion · Tests: `go test ./internal/tui` y `./scripts/check.sh`
Autorización: implementación de los tres pedidos, cadena #52 a #55 puesta al día con main y una quinta PR encima (Samu, 18 de diciembre, por el selector: «Selección propia» y «Cadena al día y quinta PR»). Sin fusionar ni publicar versión.
Objetivo: que se pueda copiar texto de la sesión propia arrastrando con el ratón, y que las tareas del carril se desplieguen enteras y el carril se desplace por su cuenta.
Siguiente: que Samu lo pruebe por SSH dentro de Herdr y decida la fusión de la cadena.

## Pedidos

- **P1** · «no puedo copiar nada de nuestra tui propia» → la interfaz pide el ratón (rueda y clic) y Herdr deja entonces de seleccionar. Entrada: `MouseClickMsg`, `MouseMotionMsg` y `MouseReleaseMsg` en `Update`; consumidores: `click` (recibos y ficheros, que pasa a actuar al soltar sin arrastre), `screen` (marca lo elegido), `yank` (copia y lo dice). Prueba: arrastrar sobre dos líneas de la conversación copia ese texto tal como se ve, sin el carril ni el margen; un clic sin arrastre sigue abriendo un recibo; con `N_EIN_TUI_COPY=file` va al fichero.
- **P2** · «hacer un desplegable, a la version reducida que hay ahora para ver todas al hacer click o con una combinacion de teclas» → las tareas de `// 001 ENCARGO`. Entrada: clic en el bloque de tareas y `alt+t`; consumidores: `railRows`, ayuda, lista de acciones, guía. Prueba: plegado, una línea por tarea con «y N más»; desplegado, todas con su título entero en varias líneas; el clic y la tecla alternan.
- **P3** · «que ese latera se pueda hacer scroll independiente de los otros ( por ejemplo, si al expandir las tareas son muchas, no que sea un estandar que tenga que hacer scroll para ver las cosas )» → la rueda con el puntero sobre el carril lo desplaza a él y no a la conversación. Entrada: `MouseWheelMsg` con su columna. Prueba: con el carril más alto que la pantalla, la rueda sobre él enseña lo de abajo y la conversación no se mueve; sobre la conversación, al revés; si el carril cabe entero, la rueda sigue moviendo la conversación.

Lo que comparte código y debe seguir igual: clic en un recibo y en un fichero del carril, rueda en la conversación, en cambios y en modelos, ventana de ficheros que sigue al elegido, y el carril plegado tal como estaba cuando todo cabe.

## Decisiones

- **Selección propia, no soltar el ratón.** Elegida por Samu. Soltar el ratón a Herdr arrastraría el carril en una selección de varias líneas y dejaría sin rueda ni clic.
- **Se copia lo que se ve.** Líneas visuales, con los saltos del ancho de la conversación, como una selección de terminal. La barra de un bloque de código (`│ `) no se copia: lo que se quiere es el código. Para el texto original sigue `tab y`.
- **El clic actúa al soltar.** Pulsar empieza una posible selección; soltar en la misma celda es un clic.
- **`alt+t`** para las tareas: libre en el editor y junto a `alt+k` y `alt+p`.
- **El carril solo se queda la rueda si no cabe.** Si cabe entero, no hay nada que desplazar y la rueda sigue siendo de la conversación.
- **Plegadas, siempre se ve la tarea en curso.** En una terminal baja quedaba solo «… 5 más»; ahora que el carril se desplaza, la tarea en curso tiene su fila aunque empuje la sesión fuera de la pantalla.
- **La ayuda sigue cabiendo en 40 filas.** Con las teclas nuevas se pasaba: cuatro pares de filas van juntos (`/ · @`, `ctrl+t · ctrl+o`, y los comandos de sesión).
- Fuera: seleccionar texto del carril, del pie o de una pregunta; doble clic para una palabra; teclas para desplazar el carril.

## Tareas

- [x] T0 · Cadena al día — main (0.12.0-alpha.1) fusionado en las cuatro ramas (`4d97deb`, `cb16225`, `986851e`, `f3924b4`) y subido; `./scripts/check.sh`: «checks locales: OK» sobre `f3924b4`. `alt+p` pasa a `sessionKey`, el aviso del borrador dice `ctrl+p` y la ayuda recoge las teclas de la 0.12.
- [x] T1 · Copiar arrastrando — `go test ./internal/tui -run 'Dragging|AClickWithout|Selecting'`: varias líneas y un tramo de una, hacia delante y hacia atrás, marca en vídeo inverso mientras se arrastra (se va al soltar, `4d9db38`), clic sin arrastre intacto, nunca el carril, con la conversación desplazada y arrastrando por encima, en una vista, en una sesión caída y al fichero.
- [x] T2 · Carril con rueda propia — `go test ./internal/tui -run 'TheRailScrolls|TheWheelOverARail'`: con el carril más alto que la pantalla la rueda sobre él enseña lo de abajo sin mover la conversación, con `↓ N más` y `↑ N más` en sus bordes; sobre la conversación la rueda es suya; si el carril cabe, la rueda sobre él mueve la conversación.
- [x] T3 · Tareas desplegables — `go test ./internal/tui -run 'TasksUnfold|UnfoldingTasks|ClickingTheTasks'`: plegadas con `… 4 más · alt+t`, desplegadas las dieciséis con el título en dos líneas y `alt+t pliega` al final del carril, la tecla deja a la vista la tarea en curso, el clic alterna sin mover el carril y el de un fichero sigue abriendo su diff; sin tareas, con el carril oculto y en 90 columnas. En vivo en tmux a 130×22 con `nein tui --demo`: `alt+t`, rueda sobre el carril y arrastre con eventos de ratón reales.
- [x] T4 · Cierre — `./scripts/check.sh`: «checks locales: OK» sobre `724bd3d`, el último commit de código; decisión en `docs/01-decisiones.md`, carril y selección en `docs/02-diseno.md`, uso en `docs/guia.md`, teclas en la ayuda y en la lista de acciones.

## Registro

- 18 de diciembre, petición: «Me he dado cuenta, que no puedo copiar nada de nuestra tui propia. Luego en la parte del encargo, en las tareas / tramos, tambien veo que se podria mejorar, que nos se si se puede en la terminal, hacer un desplegable, a la version reducida que hay ahora para ver todas al hacer click o con una combinacion de teclas. Tambien que ese latera se pueda hacer scroll independiente de los otros ( por ejemplo, si al expandir las tareas son muchas, no que sea un estandar que tenga que hacer scroll para ver las cosas ).»
- Resultado: arrastrar copia, las tareas se despliegan con `alt+t` o un clic y el carril se desplaza con la rueda. Comprobación final: `./scripts/check.sh`, «checks locales: OK» sobre `724bd3d`.
- Commits: T0 `4d97deb`, `cb16225`, `986851e` y `f3924b4` (uno por rama de la cadena); T1 `b13a329`; T2 `3740d01`; T3 `724bd3d`; T4, el que cierra este documento.
- La 0.12.0-alpha.1 llegó a main con la cadena abierta y también tocó la interfaz. `tab` no choca: con una pregunta abierta la pliega, sin ella lleva el foco a los bloques. Sí cambió de sitio lo ya enviado, de `↑` a `ctrl+p`, y el aviso del primer `ctrl+c` lo decía mal.
- Pendiente: nadie lo ha probado por SSH dentro de Herdr, que es donde falló; en vivo solo se ha visto en un tmux local. Si Herdr no deja pasar el portapapeles de un panel, queda `N_EIN_TUI_COPY=file`. `nein tui --demo` no lee esa variable: solo la sesión real.
