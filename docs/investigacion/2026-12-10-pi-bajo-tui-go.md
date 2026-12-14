# Pi como motor bajo una TUI propia en Go

Fecha: 10 de diciembre de 2026. Pregunta: ¿puede n_ein tener su propia interfaz en Go y Bubble Tea usando Pi sin interfaz como motor, como primera aproximación a un harness propio?

Estado: investigación de solo lectura. No decide nada ni autoriza construir.

## Respuesta corta

Sí. Pi publica un modo RPC pensado para esto, el paquete de n_ein arranca en ese modo sin cambios y Gentle Shell ya mantiene una app nativa sobre el mismo mecanismo. El trabajo no está en el motor sino en la interfaz: todo lo que hoy pinta Pi (chat, editor, markdown, diffs, paneles) habría que pintarlo en Go.

## Hechos comprobados

### El protocolo

Fuente: documentación de Pi 1.8.0 instalada en `~/.n_ein/runtimes/pi/1.8.0/global/node_modules/@earendil-works/pi-coding-agent/docs/` (`rpc.md`, `rpc-commands.md`, `rpc-extension-ui.md`, `json.md`). `rpc.md`, `rpc-commands.md` y `rpc-extension-ui.md` son idénticos en 1.7.0, la versión que fija `runtime.json`.

- `pi --mode rpc` es un proceso de larga vida que recibe comandos JSONL por stdin y emite respuestas y eventos por stdout. Pi lo recomienda para «other languages, isolated processes, IDEs, or custom clients» (`rpc.md`).
- Comandos disponibles: `prompt`, `steer`, `follow_up`, `abort`, `clear_queue`, `new_session`, `switch_session`, `fork`, `clone`, `get_state`, `get_messages`, `get_entries`, `get_tree`, `set_model`, `get_available_models`, `set_thinking_level`, `compact`, `bash`, `get_session_stats`, `get_commands` y otros (`rpc-commands.md`).
- Eventos: texto y razonamiento por deltas, llamadas a herramientas con argumentos y resultado, colas, compactación y reintentos. `agent_settled` marca que Pi ya no seguirá solo (`json.md`).
- Los comandos de extensión se ejecutan enviando `/nombre` con `prompt`; la respuesta trae `disposition: "handled"` y no inicia turno (`rpc-commands.md`, sección `prompt`).
- Las extensiones conservan en RPC `select`, `confirm`, `input`, `editor`, `notify`, `setStatus`, `setWidget` (solo líneas de texto), `setTitle` y `setEditorText`: llegan al cliente como `extension_ui_request` (`rpc-extension-ui.md`).
- No funcionan en RPC: `custom()` devuelve `undefined`; `setHeader`, `setFooter`, `setWorkingMessage`, `setEditorComponent` y los proveedores de autocompletado no hacen nada; `getEditorText()` devuelve `""` (`rpc-extension-ui.md`, «Limitations»).
- Los comandos integrados de la TUI (`/settings`, `/hotkeys` y similares) no existen por RPC (`rpc-commands.md`, nota de `get_commands`).

### Estabilidad

Fuente: `CHANGELOG.md` del mismo paquete.

- El último cambio incompatible del formato de eventos fue 0.84.0 (6 de agosto de 2026): `message_update` pasó a enviar solo deltas. Desde 1.0.0 (1 de octubre) las entradas sobre RPC son correcciones.
- Pi retiró en 1.2.0 (12 de octubre) su pila experimental de servidor y cliente, que nunca se publicó. El modo RPC por stdio es la interfaz vigente para otros lenguajes.
- Ritmo de versiones: de 1.0.0 a 1.8.0 en nueve semanas. Licencia MIT.

### Sonda con el paquete de n_ein

`bin/n-ein-dev --mode rpc --no-session` con Pi 1.7.0, enviando `get_state`, `get_commands` y `get_available_models`. Sin inferencia. Resultado observado:

- Salida 0, stderr vacío, primer registro a 2,06 s (incluye la preparación de CodeGraph y de ajustes que hace el lanzador).
- Modelo `nein/auto`, thinking `medium`.
- 14 comandos de extensión y 23 skills visibles.
- 28 modelos: 10 de `openai-codex`, 17 de `claude-bridge` y `nein/auto`. Las dos suscripciones llegan sin trabajo adicional.
- Llegaron dos `extension_ui_request` al arrancar: el widget `n-ein-todo` (vacío) y el estado `nein-branch`, este con códigos de color ANSI dentro del texto.

La sonda era un script temporal fuera del repositorio; no se conserva. El lanzador ya deja pasar `--mode rpc` (`bin/n-ein-dev`, función `interactive_run`).

### Qué usa hoy n_ein que no cruza por RPC

Fuente: búsqueda en `pi-package/extensions`.

| Extensión | Lo que no cruza | Qué implica |
|---|---|---|
| `tools-view.ts` | `renderCall` y `renderResult` con componentes de `pi-tui` | Los recibos de herramientas se pintan en Go a partir de `tool_execution_*` |
| `banner.ts` | `setHeader` | El banner pasa a ser de la TUI en Go |
| `todo.ts`, `team.ts` | `setWidget` con componente, y `ctx.mode !== "tui"` como condición | El TODO se pinta en Go |
| `models.ts`, `actions.ts` | `custom()` para sus paneles | Paneles nuevos en Go |
| `context-panel.ts`, `actions.ts` | `getEditorText()` | El borrador vive en el cliente |
| `activity.ts` | `setWorkingMessage` | El modo de actividad necesita otro canal |

Cruzan sin cambios: `guard.ts` (`confirm`), `ask.ts` (`select` e `input`), `usage.ts`, `branch.ts` y `jobs.ts` (`setStatus`), `workspace.ts` (`select` e `input`), el enrutador `nein/auto` y las herramientas registradas.

n_ein ya tiene un cliente RPC de Pi en TypeScript para el experimento de equipo (`pi-package/agents/rpc.ts`), con un host en Go que posee el proceso.

### Cómo lo hace Gentle Shell

Fuente: `Gentleman-Programming/gentle-shell`, rama `main` el 10 de diciembre de 2026: `README.md`, `docs/desktop-rpc.md`, `docs/readme-reference.md`. La copia local en `docs/sources/gentle-shell` es del 28 de septiembre y no contiene nada de esto.

- Tiene una app nativa en Rust con GPUI, `gentle-shell-gpui`, creada el 6 de noviembre de 2026 (unos 12,7 MB de Rust).
- Esa app arranca `pi --mode rpc` con `GENTLE_SHELL_INTERACTIVE_HOST=1` y, según su documento, lo hace «without changing or patching `pi-coding-agent`», usando solo los mecanismos públicos.
- Para los datos propios que Pi no expone (permisos, trabajos, subagentes, cambios, cuota) define un canal de dominio sobre el RPC de Pi: la petición viaja como `prompt` con `/gentle:desktop {json}` y la respuesta vuelve como `setWidget` con una línea JSON. Comprueban que ese tráfico no entra en la conversación (`get_messages` queda vacío).
- El coste visible de ese canal: 34 métodos, 11 eventos, un documento de 2.301 líneas y 21 ficheros de test.
- El inicio de sesión de proveedores queda fuera del canal: la app usa un ayudante propio con el `ModelRuntime` de Pi.

## Supuestos sin comprobar

- Que el canal de dominio de Gentle funcione igual con el paquete de n_ein. La documentación de Pi lo respalda, pero no se ha sondeado aquí.
- Que un turno completo con herramientas, cancelación y compactación se comporte por RPC como en la TUI con las extensiones de n_ein. La sonda no envió ningún `prompt`.
- El inicio de sesión de las suscripciones sin la TUI de Pi. Hoy lo resuelven `nein-setup` y la propia TUI; una interfaz en Go necesita su vía o seguir delegando en ellas.
- El tiempo de arranque de Pi aislado del lanzador.

## Trabajo que no existe y habría que escribir en Go

Editor de entrada con historial, `@fichero` y comandos; render de markdown en streaming; diffs; recibos de herramientas; selector de modelo y de sesión; árbol de sesiones; colas de mensajes; imágenes pegadas; temas. Es lo que hoy aporta `pi-tui`.

## Recomendación

Primer paso acotado: una TUI en Go que arranque `n-ein-dev --mode rpc`, muestre un turno con sus herramientas y atienda `confirm`, `select` e `input`. Sirve para medir el coste real de la interfaz antes de decidir nada más, y no cambia las extensiones.

Del ejemplo de Gentle se toma el mecanismo del canal de dominio y se evita su tamaño: empezar sin canal propio, leyendo desde Go lo que ya está en disco (documento de trabajo, rama), y añadir un método solo cuando un panel lo necesite.

## Abierto para decidir

1. Si la TUI en Go sustituye a la de Pi como entrada principal o convive con ella. Convivir duplica cada superficie visual.
2. Qué paneles entran en la primera versión.
3. Si el objetivo a largo plazo es sustituir también el motor. La TUI en Go se conservaría si un motor propio hablase el mismo protocolo de comandos y eventos, de modo que el protocolo de Pi serviría de costura. Lo que esta vía no adelanta es el bucle, las sesiones ni los proveedores.
