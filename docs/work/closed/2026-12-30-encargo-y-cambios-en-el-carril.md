# El encargo y los cambios, siempre a la vista

Estado: cerrado · Rama: feat/encargo-que-permanece · Tests: `./scripts/check.sh`
Autorización: investigar y proponer una solución («investiga esto, y busca una solucion que sea vistosa y buena», 30 dic). Después, por el selector: «Por pasos», «Solo cuando empieza otro» y «Sí, en la conversación nueva», que autoriza construirlo. Después, «Subirla y abrir la PR ya», sin revisión. Fusionar y publicar esperan a que lo pida.
Objetivo: que el encargo no desaparezca del panel y que los cambios se lean de un vistazo
Siguiente: fusionar la PR cuando Samu lo pida. De los cambios pendientes eligió T5, en su propia rama.

## Pedidos

- P1. «Porque se borro de aqui el encargo y cambios ?? Es algo, que siempre se esta borrando, y me acaba por molestar» → `chooseWorkDoc` en `work-core.ts`, que usan el carril, el TODO, el banner, el launcher y la barra de Claude; y `changesOf` en `session/src/project.ts` → sonda: cambiar de rama, cerrar el encargo y fusionarlo sin que el panel se quede vacío.
- P2. «que aparezcan en cambios mil cambios pequeños ( igual seria mejor tener cambios globales y cambios mas pequeños dentro de esos, para que sea mas facil su lectura )» → carril y vista de cambios → sonda: una rama de 50 ficheros se lee en menos de diez líneas y cada grupo se abre.
- P3. «me gustaria repasar los cambios pendientes, y mirar si me pongo con ellos» → [plan](../2026-12-30-mejoras-tras-gentle-shell.md), T5 a T8.

## Lo averiguado

- El 30 de diciembre el encargo estuvo vacío 150 minutos de 500: 130 porque la rama no tenía ningún documento abierto y 20 porque lo había, pero nombraba otra rama.
- Desaparece en cuatro casos: al cerrarlo (pasa a `closed/`, justo cuando apetece ver qué se hizo), al cambiar a una rama que nadie nombra con otro abierto, al ponerlo en espera, y cuando el encargo es pequeño y el flujo no le hace documento.
- Los cambios se vacían tras cada commit en la 0.14; en la 0.15 aguantan los commits, pero se vacían al fusionar la rama o volver a `main`.
- De los 99 ficheros de la PR #72, 56 eran pruebas y documentación; de los 53 de la #75, 33.

## Decisiones

- **El encargo solo desaparece cuando empieza otro.** Al terminar se queda con su ✓, y aguanta los cambios de rama y la fusión. Si lo pedido es pequeño y no tiene documento, se ve la petición del usuario.
- **Los cambios van por pasos** (`01-por-pasos.html`): lo que está sin guardar, arriba y abierto; debajo, cada commit con su título en palabras, sin `feat(…):`, el más reciente primero. Se abre y enseña sus ficheros, con pruebas y documentación en una sola línea. Tras fusionar siguen ahí, con «ya en main».
- Descartados: por zonas (dice dónde, no qué se hizo) y todo junto (depende de que cada commit nombre su tarea).
- **Enseñar no es continuar.** Las vistas usan `chooseShownDoc`; escribir, relevar y `nein_work` siguen con `chooseWorkDoc`, para no tocar un encargo cerrado.
- **Cuándo empieza otro:** cuando la rama tiene otro abierto, o cuando, ya terminado, Samu pide algo y ein edita un fichero fuera de `docs/work/`. Una pregunta o una publicación no lo quitan.
- **`alt+c` cambia de función:** abría «toda la rama o solo lo que está sin commit»; ahora abre y pliega los pasos, porque lo que está sin guardar ya va aparte. El diff de un fichero pasa a ser el de su paso, no el acumulado de la rama.
- **En la principal, y en una rama sin commits propios, se ve lo último que entró**, hasta que la rama abre su encargo: «desaparece cuando empieza otro», también aquí.
- **Sin comandos ni ajustes nuevos.**

## Tareas

- [x] T1 · Elegir cómo se agrupan los cambios — «Por pasos», por el selector.
- [x] T2 · El encargo no desaparece — repositorio real que cambia de rama, cierra y fusiona sin vaciarse (`tests/session/project.ts`), guion «encargo terminado» y `./scripts/check.sh`
- [x] T3 · Los cambios, por pasos — commits, fusión y rama siguiente en un repositorio real (`tests/session/project.ts`), guiones «cambios de la rama» y «pasos uno a uno», y `./scripts/check.sh`

## Registro

- 30 dic. Petición: «Voy reiniciar esta conversacion, y asi ponerme con el 0.15 y me gustaria repasar los cambios pendientes, y mirar si me pongo con ellos. Porque se borro de aqui el encargo y cambios ?? Es algo, que siempre se esta borrando, y me acaba por molestar. Tambien que aparezcan en cambios mil cambios pequeños ( igual seria mejor tener cambios globales y cambios mas pequeños dentro de esos, para que sea mas facil su lectura ) investiga esto, y busca una solucion que sea vistosa y buena».
- Resultado: T2 en `29a421f` y T3 en `e2e0fa5`, con `./scripts/check.sh` en verde.
