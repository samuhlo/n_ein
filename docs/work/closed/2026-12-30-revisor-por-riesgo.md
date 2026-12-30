# Revisor por riesgo

Estado: cerrado · Rama: feat/revisor-por-riesgo · Tests: `./scripts/check.sh`
Autorización: «Sí, constrúyelo» (30 dic), con el alcance de abajo. Sin fusionar, publicar ni tocar la instalación personal.
Objetivo: que un encargo de riesgo alto reciba siempre una revisión independiente de p_reviewer, sin que Samu tenga que pedirla ni esperarla, y que decidir los hallazgos siga siendo suyo.
Siguiente: ninguno.

## Pedidos

Vienen de comparar n_ein con gentle-shell 5.6.1. Samu eligió por el selector «Se lanza solo y tú decides los hallazgos» y «Revisor por riesgo (A1 + A2 + B2 + B5)».

- P1. «Riesgo declarado y disparo: línea `Riesgo:` al cerrar, y p_reviewer en segundo plano si toca la lista. Vale para Pi, `nein tui` y Claude, y la revisión sigue aunque cierres la sesión.» → `flow.md`, skills `previewer` y `review`, `cli.ts` → sonda: con un encargo de riesgo, Pi de verdad cierra con la línea y lanza la revisión; el proceso sobrevive a quien lo lanzó; otra petición de la misma rama no duplica.
- P2. «Tests antes del modelo: suite en base y head dentro del mismo aislamiento. Si el proyecto no declara su comando, la revisión sigue como hoy y lo dice.» → motor, almacén, instrucciones del revisor, TUI y CLI → sonda: suite verde, rota solo en el head, rota en las dos, sin comando y sin aislamiento.
- P3. «Estado en el carril: procesos y revisión en marcha, con el número de hallazgos al terminar.» → extensión de Pi, carril y resumen plegado de `nein tui`, launcher → sonda: pantallas guardadas y extensión con un `status` de mentira.
- P4. «Revisiones huérfanas: las que no tienen proceso vivo pasan a "interrumpida" y se pueden repetir.» → almacén, TUI, launcher, cadenas → sonda: matar una revisión real y releer; la huérfana del 23 de diciembre, sobre una copia del almacén.

Costuras de prueba: `ReviewStore`, `review()` con agente falso, la CLI como proceso, la extensión con un Pi falso y las pantallas guardadas.

## Decisiones

- **Disparo por instrucción, no por gancho.** El flujo ya decide el riesgo con el encargo delante; una regla sobre rutas de archivos marcaría de más. Se comprueba con una ejecución real.
- **En riesgo alto p_reviewer sustituye a la skill `review`,** que queda para cuando no se puede lanzar (sin commits propios) o cuando Samu la pide.
- **La revisión automática no abre pestañas:** robaría el foco minutos después. Avisa en el carril y por Herdr, y se abre con `nein previewer`.
- **Una revisión por rama a la vez,** también si se pide a mano. `stop` la para.
- **Quién revisa se guarda con pid e identidad del proceso,** como el lease de las cadenas: un pid reutilizado no cuenta como vivo ni se mata.
- **La suite corre en copias aparte** (ensuciaría la que el motor exige intacta para las sondas) y la base solo si el head falla.
- **Fuera:** corregir sin selección, revisión incremental, avisos al hacer commit, `Añadidos:`, `/ajustes` y el estado en la barra de Claude Code.

## Tareas

- [x] T1 · Revisiones huérfanas y parada — `previewer-store`, `previewer-background` (matar y parar de verdad) y la huérfana del 23 dic sobre una copia del almacén. `9eaf8fb`.
- [x] T2 · Riesgo declarado y disparo — `previewer-background` (sobrevive a su grupo de procesos) y `skills`; el disparo por un agente real, en T5. `39a03b7`.
- [x] T3 · Tests antes del modelo — `previewer-suite` con repositorios reales y pantallas nuevas del revisor. `67fe95a`.
- [x] T4 · Estado en el carril — `reviewer-status`, pantallas nuevas de la sesión y dos lugares nuevos del launcher. `61e0337`.
- [x] T5 · Aceptación — tres encargos con Pi real (riesgo: lanzó; ninguno: ofreció; «no gastes»: no lanzó), dos revisiones reales en segundo plano y `check.sh` en verde en `791e088`. `791e088` `37ea51b`.
- [x] T6 · Entorno limpio para la suite — `previewer-suite`: siete variables ajenas no llegan; `PATH`, `HOME` y `CI`, sí. `2bb39ed`.
- [x] T7 · `stop` solo para a su revisor — `previewer-background`: con el pid de otro proceso y sin `ps`, se niega y el otro sigue vivo. `fbca148`.
- [x] T8 · La revisión en segundo plano fija sus commits — `previewer-background`: la rama avanza justo tras la orden y se revisa lo pedido. `f880b5f`.
- [x] T9 · Suite que no existe en la base — `previewer-suite`: comando o script ausentes en la base dan «sin poder compararla». `cf1db46`.
- [x] T10 · El contador aguanta un fallo suelto — `reviewer-status`: sigue preguntando, avisa al acabar y se rinde a la cuarta seguida. `fd4de74`.
- [x] T11 · La suite de n_ein dentro del aislamiento — `check.sh` completo en `sandbox-exec` con el entorno limpio: pasa, 60 s. `5a8dd12`.
- [x] T12 · Revisa otra familia de modelo — `previewer-author`, `previewer-engine` y dos revisiones reales con Astra. `76a7f7b` `ed66a03`.
- [x] T13 · Sondas con entorno limpio — `previewer-private`: ni las sondas ni el bash del revisor reciben claves. `c38d822`.
- [x] T14 · Carpetas de credenciales cerradas a la lectura — `previewer-private` con `sandbox-exec` real: trece sitios cerrados, siete necesarios abiertos, y el llavero. `c38d822`.
- [x] T15 · Ningún encargo de riesgo sin revisar — `previewer-background`: el segundo espera turno, el tercero lo sustituye con los dos riesgos y `stop` vacía la cola. `7ad7232`.
- [x] T16 · Salida de `review` sin controles de terminal — `previewer-background`: controles de terminal en `Tests:` y en un hallazgo no salen. `8bcec21`.
- [x] T17 · Una clase pedida vuelve a la tabla — `router`: tras `[sol high]`, `[riesgo]` vuelve al modelo de la tabla. `5b5472a`.
- [x] T18 · Reanudar una cadena tras `--again` no la repite — `previewer-chains`: sin autor conocido se conserva el de antes, y reanudar no llama al modelo. `1ddfb17`.
- [x] T19 · Parar una revisión para también las pruebas de n_ein — `previewer-suite`: `scripts/suite.ts` cierra lo suyo, y quien ignora la petición se corta al segundo. `ba792f7`.
- [x] T20 · El aviso es de la revisión que se seguía — `reviewer-status` y la sonda de Astra con dos ramas. `7ad7232`.
- [x] T21 · Las pruebas no dependen de quién las ejecuta — `previewer-engine` y otras cinco pasan con el modelo de una sesión de Opus en el entorno. `809fc9b`.
- [x] T22 · Script ausente en la base con `Tests: npm test` — `previewer-suite`: `npm test` y `npm run X` sin su script en la base dan «sin poder compararla». `ba792f7`.

## Registro

- Petición (30 dic): «Quiero que le hagas un analisis completo a su forma de trabajar, hagas comparacion con nein y me propongas los cambios que si marcarian diferencia sin perder la propia esencia de nein.» Después, por el selector: el riesgo alto se revisa solo y Samu decide los hallazgos, empezar por el revisor, construirlo, corregir «Los cinco» y que la suite pase en el aislamiento.
- Resultado: un encargo de riesgo alto lanza p_reviewer en segundo plano, con la suite del proyecto ya pasada y su estado a la vista. Tres encargos con Pi real hicieron lo pedido: riesgo, lanzó; ninguno, ofreció; «no gastes», no lanzó.
- Su propia revisión (Sol 6.2 alto, 9,7 min sobre `791e088`) encontró cinco fallos reproducidos, corregidos de T6 a T10. No se ha repetido después.
- 30 dic. Samu pide que revise siempre otra familia y Opus 5.6 medium por defecto (T12, [decisión](../../decisiones/2026-12-30-otro-modelo-revisa.md)). La revisión de Astra sobre `ed66a03` da por corregidos los cinco anteriores y encuentra diez más. Samu: «Los diez» y «Bloquear las carpetas de credenciales».
- Las diez sondas de Astra, sin cambios, pasan sobre el código corregido (T13 a T22). No se ha lanzado otra revisión completa después.
- Comprobación final: `./scripts/check.sh` en verde en `809fc9b`, fuera del aislamiento y dentro, con las credenciales cerradas.
- Pendiente: probar el disparo desde Claude Code, y el bloqueo de credenciales en Linux (`bwrap`), escrito pero sin ejecutar aquí. Quedan fuera la revisión incremental, los avisos al hacer commit, `Añadidos:`, `/ajustes` y los cambios de toda la rama.
