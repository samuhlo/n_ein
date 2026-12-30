# El encargo y los cambios, siempre a la vista

Estado: activo · Rama: docs/publicacion-0.15.0-alpha.1 · Tests: `./scripts/check.sh`
Autorización: investigar y proponer una solución («investiga esto, y busca una solucion que sea vistosa y buena», 30 dic). Construirla espera a que Samu elija y lo pida.
Objetivo: que el encargo no desaparezca del panel y que los cambios se lean de un vistazo
Siguiente: que Samu elija entre los tres bocetos de `docs/design/carril-encargo-y-cambios/`.

## Pedidos

- P1. «Porque se borro de aqui el encargo y cambios ?? Es algo, que siempre se esta borrando, y me acaba por molestar» → `chooseWorkDoc` en `work-core.ts`, que usan el carril, el TODO, el banner, el launcher y la barra de Claude; y `changesOf` en `session/src/project.ts` → sonda: cambiar de rama, cerrar el encargo y fusionarlo sin que el panel se quede vacío.
- P2. «que aparezcan en cambios mil cambios pequeños ( igual seria mejor tener cambios globales y cambios mas pequeños dentro de esos, para que sea mas facil su lectura )» → carril y vista de cambios → sonda: una rama de 50 ficheros se lee en menos de diez líneas y cada grupo se abre.
- P3. «me gustaria repasar los cambios pendientes, y mirar si me pongo con ellos» → [plan](2026-12-30-mejoras-tras-gentle-shell.md), T5 a T8.

## Lo averiguado

- El 30 de diciembre el encargo estuvo vacío 150 minutos de 500: 130 porque la rama no tenía ningún documento abierto y 20 porque lo había, pero nombraba otra rama.
- Desaparece en cuatro casos: al cerrarlo (pasa a `closed/`, justo cuando apetece ver qué se hizo), al cambiar a una rama que nadie nombra con otro abierto, al ponerlo en espera, y cuando el encargo es pequeño y el flujo no le hace documento.
- Los cambios se vacían tras cada commit en la 0.14; en la 0.15 aguantan los commits, pero se vacían al fusionar la rama o volver a `main`.
- De los 99 ficheros de la PR #72, 56 eran pruebas y documentación; de los 53 de la #75, 33.

## Decisiones

- **Propuesta, sin confirmar.** El panel conserva el último encargo de la sesión, terminado o no, hasta que empieza otro; sin documento, enseña lo último que se pidió. Los cambios van en grupos con título, y pruebas y documentación en una línea.

## Tareas

- [ ] T1 · Elegir cómo se agrupan los cambios. Blocked by: none. — espera: Samu
- [ ] T2 · El encargo no desaparece. Blocked by: T1.
- [ ] T3 · Los cambios, agrupados. Blocked by: T1.

## Registro

- 30 dic. Petición: «Voy reiniciar esta conversacion, y asi ponerme con el 0.15 y me gustaria repasar los cambios pendientes, y mirar si me pongo con ellos. Porque se borro de aqui el encargo y cambios ?? Es algo, que siempre se esta borrando, y me acaba por molestar. Tambien que aparezcan en cambios mil cambios pequeños ( igual seria mejor tener cambios globales y cambios mas pequeños dentro de esos, para que sea mas facil su lectura ) investiga esto, y busca una solucion que sea vistosa y buena».
