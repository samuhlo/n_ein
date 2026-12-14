# Lectura de la salida en `nein tui` y decisiones siempre por selector

Estado: cerrado · Rama: fix/salida-y-decisiones · Tests: ./scripts/check.sh (bun + go test)
Autorización: implementación pedida el 14 de diciembre («Ve reperando eso de momento», y después «Tambien, no pinta bien las tablas… Y sigue sin sacar las preguntas de intent»), con commits en esta rama. Publicar no se ha pedido todavía.
Objetivo: en `nein tui` la respuesta y lo que hacen las herramientas se leen con color como en Pi, el razonamiento se puede ocultar, las tablas se pintan alineadas, y el agente pregunta por el selector cualquier decisión que le quede pendiente, también al final de una investigación.
Siguiente: nada dentro de este encargo. Publicarlo está por decidir.

## Pedidos

- P1 «ocultar y ver el pensamiento» → `go/internal/tui` (tecla `ctrl+t`, como Pi) y el launcher, que guarda la preferencia. Sonda: `ctrl+t` deja cada bloque de razonamiento en una línea apagada y otra vez lo devuelve; al abrir otra sesión se conserva.
- P2 «Los outputs vienen todos en color plano, pi ya los sacaba mucho mejor con sus colores» → `markdown.go` (títulos, código en línea, viñetas, enlaces, citas y bloques de código con resaltado, con los colores del tema `ein` de Pi) y la salida desplegada de los recibos en `render.go` (diff de una edición en verde y rojo, fichero leído o escrito con resaltado). Sonda: con color, un título y un `código` salen en amarillo, un bloque ```go tiene palabras clave, cadenas y comentarios distintos, y el recibo de una edición desplegado enseña su diff coloreado. Sin color (NO_COLOR) todo sigue leyéndose igual que antes.
- P3 «no pinta bien las tablas cuando las saca» → tablas de markdown en `markdown.go`. Sonda: una tabla sale con columnas alineadas y cabecera distinguida; si no cabe en el ancho, las celdas se parten en líneas sin desbordar.
- P4 «sigue sin sacar las preguntas de intent, por ejemplo en la ultima sesion me quedan cosas por decidir, y no las pregunto con un sistema de preguntas» → `pi-package/flow.md`, la skill `intent` y la descripción de `nein_ask`. En su sesión de `homelab` (alpha.3, modelo de Claude por el puente) el agente investigó y cerró con «Lo que necesito que decidas» en texto. Sonda: con el modelo real, una petición de investigar y proponer que deja decisiones abiertas termina con el selector, no con una lista en texto; también con un modelo de Claude por el puente.

Costuras de test: `go test ./internal/tui` (render con y sin color), `bun run tests/skills.ts` y `tests/ask.ts` (texto que obedece el agente) y sondas en vivo en `nein tui`.

## Decisiones

- Los colores son los del tema `ein` de Pi (`pi-package/themes/ein.json`), duplicados en `go/internal/brand` como ya lo están el verde y el rojo del diff.
- Resaltado de código propio y pequeño (comentarios, cadenas, números, palabras clave por familia de lenguaje), sin dependencia nueva: sigue la decisión del 11 de diciembre de pintar el markdown a mano. Un bloque sin lenguaje no se resalta.
- `ctrl+t` y `ctrl+o` son las teclas de Pi para lo mismo (razonamiento y salida de las herramientas). `ctrl+o` despliega todos los recibos a la vez; no lo pidió con esas palabras, pero es la forma de ver «lo que hizo» que ya conocía de Pi.
- La preferencia de ocultar el razonamiento se guarda en `~/.n_ein/<canal>/tui.json`.
- Las decisiones pendientes van por el selector en cualquier momento, no solo antes de construir: es una regla general de `flow.md`, y la descripción de la herramienta lo repite porque viaja en cada turno.

## Tareas

- [x] T1 · Decisiones siempre por selector — `bun run tests/skills.ts` (rojo antes) y `tests/ask.ts` (la descripción sigue cabiendo). Con `gpt-6.2-sol` real en `nein tui`: «no sé cómo quiero enterarme… ¿Podrías mirar cómo está hecho y decirme cómo lo montarías? No toques nada todavía» investigó, propuso y terminó en el selector con la recomendada marcada. Con Claude por el puente no se pudo probar: el login de Claude del canal de desarrollo ha caducado.
- [x] T2 · Color en la respuesta — `go test ./internal/tui`: títulos, código en línea, viñetas, enlaces, citas y reglas con los tonos del tema; bloques ```go, python, bash, sql y json resaltados (comentarios, cadenas, números, palabras clave, tipos), ```diff en verde y rojo, un bloque sin lenguaje sin tocar, y sin color el texto de siempre.
- [x] T3 · Tablas — `go test ./internal/tui -run MarkdownTables`: columnas alineadas con cabecera en negrita y regla, celdas que se parten a 44 columnas con regla entre filas, formato dentro de las celdas, tabla rodeada de texto, tabla a medio llegar y demasiadas columnas.
- [x] T4 · Salida de las herramientas — `go test ./internal/tui -run "Unfolded|CtrlO"`: diff de una edición, fichero leído y escrito con resaltado, búsqueda con su ubicación, lo demás en el tono de siempre, sin color con su signo, salida larga cortada, y `ctrl+o` que despliega y pliega todos respetando el abierto a mano.
- [x] T5 · Razonamiento — `go test ./internal/tui -run CtrlT` y `./cmd/n-ein -run HideThinking`: cada bloque en una línea pegada a los recibos, también el que llega estando oculto, y la preferencia guardada por canal.
- [x] T6 · Prueba en vivo, fotos y cierre — un turno real con `gpt-6.2-sol` en `nein tui`: tabla alineada con celdas partidas, bloque de Go resaltado, `ctrl+o` con el fichero leído resaltado y `ctrl+t` con el razonamiento en una línea. Fotos en https://claude.ai/code/artifact/125a06e3-7ff5-4aa6-a813-54068e087801 (primera sección). `./scripts/check.sh` sobre `9defa37`: «checks locales: OK».

## Registro

- Peticiones del 14 de diciembre: «Cosas con el uso que ya habian quedado mejor en Pi : ocultar y ver el pensamiento. Los outputs vienen todos en color plano, pi ya los sacaba mucho mejor con sus colores y mas faciles de leer gracias a esto. Ve reperando eso de momento» y «Tambien, no pinta bien las tablas cuando las saca. Y sigue sin sacar las preguntas de intent, por ejemplo en la ultima sesion me quedan cosas por decidir, y no las pregunto con un sistema de preguntas .»
- Resultado: los cuatro pedidos hechos. Commits: T1 `7a53d11`, T2 y T3 `42c1d01`, T4 y T5 `9defa37`.
- Comprobación final: `./scripts/check.sh` sobre `9defa37`, «checks locales: OK».
- Sin probar: las decisiones por selector con un modelo de Claude por el puente, que es la combinación que falló en la sesión de Samu; el login de Claude del canal de desarrollo ha caducado.
- Pendiente fuera del encargo: la regla de riesgo del enrutador lee «sesiones» y «tabla» como autenticación y base de datos («sesiones del gimnasio», «en una tabla»), y manda esas peticiones a la clase de riesgo. Publicar esta rama está por decidir.
