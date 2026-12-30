# Revisor por riesgo

Estado: activo · Rama: feat/revisor-por-riesgo · Tests: `./scripts/check.sh`
Autorización: «Sí, constrúyelo» (30 dic), con el alcance de abajo. Sin fusionar, publicar ni tocar la instalación personal.
Objetivo: que un encargo de riesgo alto reciba siempre una revisión independiente de p_reviewer, sin que Samu tenga que pedirla ni esperarla, y que decidir los hallazgos siga siendo suyo.
Siguiente: T6.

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

- [x] T1 · Revisiones huérfanas y parada — `previewer-store`, `previewer-background` (matar y parar de verdad) y la huérfana del 23 dic sobre una copia del almacén.
- [x] T2 · Riesgo declarado y disparo — `previewer-background` (sobrevive a su grupo de procesos) y `skills`; el disparo por un agente real, en T5.
- [x] T3 · Tests antes del modelo — `previewer-suite` con repositorios reales y pantallas nuevas del revisor.
- [x] T4 · Estado en el carril — `reviewer-status`, pantallas nuevas de la sesión y dos lugares nuevos del launcher.
- [x] T5 · Aceptación — tres encargos con Pi real (riesgo: lanzó; ninguno: ofreció; «no gastes»: no lanzó), dos revisiones reales en segundo plano y `check.sh` en verde en `791e088`.
- [x] T6 · Entorno limpio para la suite — `previewer-suite`: siete variables ajenas no llegan; `PATH`, `HOME` y `CI`, sí.
- [x] T7 · `stop` solo para a su revisor — `previewer-background`: con el pid de otro proceso y sin `ps`, se niega y el otro sigue vivo.
- [x] T8 · La revisión en segundo plano fija sus commits — `previewer-background`: la rama avanza justo tras la orden y se revisa lo pedido.
- [x] T9 · Suite que no existe en la base — `previewer-suite`: comando o script ausentes en la base dan «sin poder compararla».
- [x] T10 · El contador aguanta un fallo suelto — `reviewer-status`: sigue preguntando, avisa al acabar y se rinde a la cuarta seguida.
- [ ] T11 · La suite de n_ein dentro del aislamiento — sin `ps`, sus comprobaciones se saltan y lo dicen. Blocked by: none.

## Registro

- 30 dic. Petición inicial: «Ha hecho bastantes avences. Quiero que le hagas un analisis completo a su forma de trabajar, hagas comparacion con nein y me propongas los cambios que si marcarian diferencia sin perder la propia esencia de nein.» Después, por el selector: lanzarse solo con decisión de Samu, empezar por el revisor por riesgo, y construirlo.
- El modelo de la sesión estaba elegido a mano y se conserva.
- 30 dic. Revisión independiente de `791e088` (Sol 6.2 alto, 9,7 min): cinco hallazgos con sonda reproducida, sin valorar. La suite sale «falla, y en la base también»: `check.sh` no pasa entero dentro del aislamiento de macOS, que no deja ejecutar `ps`; fuera pasa.
- El disparo desde Claude Code no se ha ejecutado: recibe el mismo `flow.md`, pero la aceptación se hizo con Pi.
- 30 dic. Samu, por el selector: corregir «Los cinco» hallazgos y que la suite pase dentro del aislamiento, «Sí, en esta rama» (T6 a T11).
