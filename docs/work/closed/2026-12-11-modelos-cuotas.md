# Modelos de nein/auto, cuotas de Codex y selector de modelos en `nein tui`

Estado: cerrado · Rama: feat/modelos-cuotas · Tests: ./scripts/check.sh (bun + go test)
Autorización: implementación pedida el 11 de diciembre («El nein/auto deberia tener otro modelo, ya salio hasta 6.2 sol, creo que lo mejoraria. Soluciona lo de las cuotas, crea un mejor selector de modelos si este no va bien.»), con commits en esta rama, apilada sobre `feat/tui-go`. Push, PR, merge, versión e instalación personal no se han pedido.
Objetivo: `nein/auto` enruta a GPT-6.2 Sol, la cuota de Codex vuelve a verse en Pi y en `nein tui`, y desde `nein tui` se elige el modelo de la sesión y el de cada clase de encargo.
Siguiente: nada dentro de este encargo. Push, PR, merge, versión e instalación no se han pedido.

## Pedidos

- P1 «El nein/auto deberia tener otro modelo, ya salio hasta 6.2 sol» → tabla de partida del enrutador (`pi-package/router.ts`, `runtime.json`), lo que la enseña (README, guía, panel del launcher, banner) y los humos del paquete. Sonda: `loadModels` del paquete da `openai-codex/gpt-6.2-sol` para ordinario, riesgo y abierto; un turno real con `nein/auto` responde con `gpt-6.2-sol`.
- P2 «Soluciona lo de las cuotas» → `pi-package/extensions/usage.ts` y `usage-core.ts`; consumidores: la línea de estado de Pi (`setStatus nein-usage`) y el carril de `nein tui`. Sonda: con el evento real `codex.rate_limits` la línea es `Codex 5h 9% · sem 1%`; en un turno real por WebSocket el carril de `nein tui` pinta la cuota. Las cabeceras de Claude y de Codex por SSE siguen leyéndose igual.
- P3 «crea un mejor selector de modelos si este no va bien» → `/modelo` de `nein tui`. Juicio: el actual solo cambia el modelo de la sesión con dos listas planas; la tabla de `nein/auto` no se puede tocar desde `nein tui` porque el panel `/nein:models` de Pi no cruza por RPC. Sonda: `/modelo` abre una tabla (sesión, principal, las cuatro clases y Claude) con modelo y esfuerzo; `enter` abre el catálogo filtrable con contexto y niveles válidos; guardar escribe `models.json` del canal con el mismo formato que `/nein:models` y aplica la fila de sesión al momento; `esc` no escribe nada.

Costuras de test: `tests/usage.ts` (lectura pura), `tests/models.ts` (valores del paquete y fichero compartido con Go), `go test ./internal/models` (leer y escribir ajustes), `./internal/engine` (catálogo con contexto y niveles) y `./internal/tui` (panel por teclas con motor falso y ajustes en un directorio temporal).

## Decisiones

- Cuota de Codex por el evento `codex.rate_limits` del flujo, que Pi entrega a las extensiones como `provider_stream_event`, además de las cabeceras. Motivo: comprobado el 11 de diciembre con un turno real: por WebSocket no hay `after_provider_response`, pero el evento llega con las dos ventanas. No se fija `"transport": "sse"`: perdería la conexión reutilizada.
- Solo cambian ordinario, riesgo y abierto. Mecánico sigue en `gpt-6-luna`: no hay Luna posterior en el catálogo. El revisor (`gpt-6.1-sol`, fijo y calibrado con sus evals) no se toca.
- `nein/auto` sigue declarando 272K de contexto aunque 6.2 Sol admite 500K. Motivo: Luna tiene 272K y por encima de 272K el precio de Sol se duplica.
- El cambio de modelo no trae eval propio: es el sucesor al mismo precio y lo pide Samu. Se dice así en las decisiones.
- Go escribe `models.json` directamente, con las mismas reglas que `pi-package/models.ts`, y un fichero de ejemplo compartido por los tests de los dos lados fija el formato. Motivo: el launcher ya lo lee en Go; guardar por un comando de Pi obligaría a tener el motor vivo y a esperar un aviso para saber si se guardó.
- El panel es una vista como la de cambios: ocupa el sitio de la conversación y nada se escribe hasta guardar. La fila «sesión» cambia el modelo de esta conversación sin guardarlo; «principal» se guarda y vale al abrir la siguiente.
- El esfuerzo solo recorre los niveles que el modelo admite, con la regla de Pi (`getSupportedThinkingLevels`).
- Fuera: tocar `~/.n_ein/preview/models.json` de la instalación de Samu (tiene sus propios ajustes, que mandan sobre el paquete), el panel `/nein:models` de Pi y el modelo del revisor.

## Tareas

- [x] T1 · Cuota de Codex por el flujo — `bun run tests/usage.ts` (evento real a ventanas, lo que no es lectura se ignora) y `tests/usage-pi.ts` (Pi real por RPC: un turno con cabeceras y otro con la cuota en el flujo dejan `Codex 5h 37%` y `Codex 5h 9% · sem 1%` en la línea de estado), los dos vistos en rojo antes.
- [x] T2 · `nein/auto` a GPT-6.2 Sol — `bun run tests/models.ts` (rojo antes: ordinario, riesgo y abierto del paquete son `gpt-6.2-sol`), `tests/router.ts` (la tabla de partida y `runtime.json` coinciden; un ajuste guardado sigue mandando), `tests/launcher.sh` y `go test ./cmd/...`. El turno real con `nein/auto` va en T6.
- [x] T3 · Ajustes de modelos en Go — `go test ./internal/models ./cmd/n-ein` y `bun run tests/models.ts`: Go lee el fichero de ejemplo que también lee Pi y escribe uno equivalente; conserva usos y claves que no conoce, no pisa un fichero inválido, no guarda una elección inválida y no crea el fichero para no decir nada. Seis mutaciones, cada una con su test en rojo.
- [x] T4 · Catálogo con contexto y niveles — `go test ./internal/engine`: contra Pi real y contra la transcripción grabada el enrutador da 272K y solo `medium`, y el modelo de prueba, de `off` a `high`; la regla de niveles, con ocho tablas del catálogo real.
- [x] T5 · Panel de modelos en `nein tui` — `go test ./internal/tui`: pantalla exacta de la tabla y del catálogo, guardar una clase (fichero del canal, sin tocar la sesión), fila de la sesión (modelo y esfuerzo al motor, sin escribir), descartar con aviso, volver al paquete conservando lo ajeno, esfuerzo de Claude, niveles según el modelo, id fuera del catálogo, fichero inválido al abrir y al guardar, modelo rechazado por Pi, `/nein:models` como alias, una pregunta de Pi por delante y de 40×12 a 200×50 sin desbordar. En vivo: catálogo real de 28 modelos.
- [x] T6 · Prueba en vivo, fotos, revisión y cierre — `nein tui` contra Pi 1.7.0 y la suscripción real, con los ajustes en un fichero de prueba: la clase guardada desde el panel la usó el enrutador (`mecanico → gpt-6.1-terra (low)`), `[riesgo]` fue a `gpt-6.2-sol (high)`, el carril pintó `codex 5h 12% · sem 2%` y un modelo puesto en la fila de la sesión respondió el turno siguiente. Dieciséis mutaciones del panel, cada una con su test en rojo. `./scripts/check.sh` sobre `48d1fd0`: «checks locales: OK».

## Registro

- Petición del 11 de diciembre: «El nein/auto deberia tener otro modelo, ya salio hasta 6.2 sol, creo que lo mejoraria. Soluciona lo de las cuotas, crea un mejor selector de modelos si este no va bien.»
- Resultado: los tres pedidos hechos. Commits: T1 `2b68069`, T2 `352caee`, T3 `9ac2331`, T4 `6e30c57`, T5 `c18e982` y `48d1fd0` (lo que enseñó la prueba en vivo).
- Comprobación final: `./scripts/check.sh` sobre `48d1fd0`, «checks locales: OK»; fotos en https://claude.ai/code/artifact/125a06e3-7ff5-4aa6-a813-54068e087801 (primera sección).
- Sorpresas: la cuota no necesitaba cambiar el transporte, Pi ya entrega el evento `codex.rate_limits` del flujo. A 80 columnas los modelos del puente de Claude perdían el proveedor; se estrechó la columna del origen.
- Pendiente fuera del encargo: `~/.n_ein/preview/models.json` de Samu fija las cuatro clases (`openai/gpt-6.1-sol`, `openai/gpt-6-luna`), así que su instalación no pasa sola a Sol 6.2; el panel no se ha mirado dentro de Herdr ni por su SSH; el revisor sigue en `gpt-6.1-sol`.
