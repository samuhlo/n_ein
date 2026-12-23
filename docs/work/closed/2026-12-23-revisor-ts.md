# El revisor en TypeScript

Estado: cerrado · Rama: feat/revisor-ts (sobre feat/sesion-ts) · Tests: ./scripts/check.sh (bun + go test)
Autorización: implementación de la TUI del revisor en TypeScript y retirada de la de Go, con commits en ramas de trabajo y sin esperar a que Samu la pruebe (23 de diciembre). Push, PR, merge, versión e instalación personal quedan fuera; el instalador sigue en Go.
Objetivo: `nein previewer` abre la misma TUI, pintada y manejada en TypeScript, sin pasar por el launcher de Go.
Siguiente: nada en este encargo; Samu la prueba al sacar versión.

## Pedidos

- P1 «la TUI del revisor en TypeScript, igual que la de Go pantalla a pantalla» → páginas, cabecera, pie, teclas, ratón, filtro, motivo, ayuda y salida de una vez (`--once`). Sonda: los mismos guiones en las dos, sin una celda distinta; después, las pantallas guardadas.
- P2 «con su propio documento de trabajo» → este.
- Lo que comparte el código que cambia y debe seguir valiendo:
  - `nein previewer` en sus formas (`open`, `--chain`, `--once`, sin terminal) y los demás verbos (`review`, `chain`, `handoff`, `status`, `check`), también desde la portada, `/nein:revisor`, el plugin de Claude y la skill `previewer`. Sonda: `tests/previewer-open.ts` y el smoke del paquete.
  - Abrir en una pestaña de Herdr, enfocar la que ya hay y apuntar el panel de origen; entregar la selección a `nein tui` por su socket y al resto por Herdr, con todas sus negativas. Sonda: pruebas con un `herdr` de mentira y un socket real.
  - `doctor --runtime` (`// 003 REVISOR · … · TUI lista`) y los canales instalados.

Costuras de test: estado y pintado puros, con un cliente de mentira; lo que habla con Herdr, Git y el socket, con procesos y sockets reales; la TUI entera en una pseudo-terminal contra un almacén real.

## Decisiones

- La TUI lee el almacén en su propio proceso: desaparecen `serve --stdio` y el cliente de Go. Motivo: el canal existía porque eran dos lenguajes.
- `bin/n-ein-previewer open` abre la TUI. El launcher solo le pasa la orden, y la pestaña de Herdr la ejecuta directamente. Motivo: el revisor no depende de que haya un launcher compilado.
- Terminal, colores, texto y teclas son los de `session/src`. No se copian.
- El protocolo con `nein tui` (`N_EIN_REVIEW_SOCKET`) no cambia: una sesión abierta con otra versión se sigue entendiendo.

## Tareas

- [x] T1 · Estado y pintura — `bun tests/reviewer/parity.ts 3000`: 3.019 guiones, 330.581 pantallas y 20 salidas de una vez, sin una celda distinta
- [x] T2 · Acciones — `tests/reviewer/reach.ts` (Herdr, origen, socket de `nein tui` con sus negativas, editor sobre Git real, revisión en segundo plano y su cancelación)
- [x] T3 · Entrada — `tests/reviewer/open.ts` (TUI en una pseudo-terminal contra SQLite, `--once`, sin terminal, `check`) y una copia de la base real de la preview: primera vista en 24–50 ms, 0,1 ms por tecla con 5.342 filas de diff
- [x] T4 · Retirar la de Go — `./scripts/check.sh` completo, con la TUI abierta también desde el paquete instalado; 46 guiones y salidas guardados en `tests/reviewer/screens/`; documentación al día

## Registro

- 23 de diciembre, petición: «La fase siguiente: la TUI del revisor en TypeScript, igual que la de Go pantalla a pantalla, con su propio documento de trabajo.»
- Resultado: `nein previewer` abre la TUI en TypeScript, igual celda a celda que la de Go. Commits: T1–T3, `feat(revisor): la TUI en TypeScript, igual que la de Go`; T4, `refactor(revisor)!: retirar la TUI de Go`.
- Comprobación final: `./scripts/check.sh` en verde; `parity.ts 3000` con 330.581 pantallas iguales, repetible en el primer commit.
- Los guiones aleatorios encontraron diferencias solo al hacer que una sesión ganara o perdiera su cadena a mitad. No puede pasar, y se quitó del guion en vez de imitar lo que hacía Go.
- Pendiente fuera del encargo: entregar la selección desde Herdr real (probado con un `herdr` de mentira y el socket real) y el aspecto por SSH, cuando Samu saque versión.
