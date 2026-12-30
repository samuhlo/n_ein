# Mejoras tras comparar con gentle-shell

Estado: en espera · Rama: feat/avisos-al-commit · Tests: `./scripts/check.sh`
Autorización: el plan y su orden (30 dic). En T1, por el selector del 30 de diciembre: subir la rama y abrir la PR sin fusionar, probar el disparo desde Claude Code y lanzar otra revisión completa. Tras esa revisión, corregir sus diez hallazgos y cerrar con sondas y CI, sin otra revisión. Después, por el mismo medio: fusionar la PR #72 (hecho), subir T2 (PR #73) y construir T3. Construir las demás tareas, fusionar, publicar y actualizar la instalación esperan a que Samu lo pida.
Objetivo: llevar a n_ein lo que marca diferencia de gentle-shell 5.6.1 sin perder su esencia: un agente, un modelo por encargo y Samu decidiendo.
Siguiente: que Samu use la 0.15.0-alpha.2, que ya lleva T5. T6 a T8, solo si las pide, explicando antes en dos frases qué gana.

## Pedidos

«Quiero que le hagas un analisis completo a su forma de trabajar, hagas comparacion con nein y me propongas los cambios que si marcarian diferencia sin perder la propia esencia de nein. Quiero que los clasifiques en cambios que realmente mejoren el codigo y resultados, y cambios de calidad de vida.»

La primera parte, el revisor por riesgo (A1, A2, B2 y B5), está hecha en esta rama: [encargo cerrado](closed/2026-12-30-revisor-por-riesgo.md) y decisiones del 30 de diciembre sobre el [riesgo](../decisiones/2026-12-30-revisor-por-riesgo.md) y [quién revisa](../decisiones/2026-12-30-otro-modelo-revisa.md). Lo que queda, con su sonda:

- P1. Entregar la rama → PR a `main`, 23 commits y 95 archivos, sin subir → sonda: CI en verde en Linux, con `tests/previewer-private.ts` ejecutado con `bwrap` y no saltado (`[PEND]`); y un encargo de riesgo cerrado desde `nein claude` que lanza la revisión con Astra.
- P2 (B3). Cambios de toda la rama en el carril, alternando con «sin commit» → `session/src/project.ts` (`changesOf` y `diffOf` comparan con `HEAD`), carril y vista de cambios → sonda: tras un commit, lo hecho sigue a la vista. Samu lo echó en falta el 30 de diciembre: «no veo cambios ni encargos en nein».
- P3 (A3). Segunda revisión incremental → motor de `previewer`; las cadenas ya tienen parte de la mecánica → sonda: revisar tras un arreglo mira solo lo nuevo y los hallazgos abiertos, y tarda menos que las dos completas de esta rama (9,7 y 15,2 min).
- P4 (A4). Avisos al hacer commit → extensión de Pi → sonda: tras un commit dice las líneas acumuladas de la rama, y un commit con marcas de conflicto se rechaza nombrando `ruta:línea`. Motivo: 12 de las 24 fusiones entre el 3 y el 30 de diciembre pasan de 400 líneas, sin docs ni lockfiles.
- P5 (A5). Línea `Añadidos:` al cerrar, con lo que nadie pidió y su motivo → `flow.md`, paso 8 → sonda: encargos reales con Pi, uno con añadidos y otro sin ellos. gentle-shell tampoco lo ha medido.
- P6 (B1). Panel `/ajustes`: movimiento, razonamiento, carril, ratón, avisos, Moshi, umbral de contexto y tecla de la paleta → `nein tui` y Pi → sonda: cambiar cada ajuste sin variables de entorno y que se conserve. La variable, si está, manda y se ve.
- P7 (B4). Panel `/uso`: consumo por modelo y proyecto, y hallazgos válidos del revisor → sesiones guardadas y `previewer.db` → sonda: cuadra con una sesión contada a mano; un coste desconocido no sale como cero.
- P8 (A6). Dos revisores de familias distintas, solo como experimento → `evals/previewer/` → sonda: banco frente a uno solo, con fallos encontrados, falsas alarmas, tiempo y coste. En Prelo, dos pasadas sumaron 22 grupos de fallos y compartieron 8; en el banco del 21 de octubre, otra familia apenas aportó.

## Decisiones

- **Orden elegido por Samu:** primero cerrar la rama. El resto va en el orden propuesto y se confirma al empezar cada uno.
- **Cada tarea, desde T2, en su propia rama desde `main`.**
- **T3: una rama ya revisada se revisa desde la última revisión terminada, y entera solo si se pide** (elegido por Samu). De 38 hallazgos nuevos en 11 segundas revisiones, 32 citan código cambiado desde la anterior; los otros 6 son lo que se deja de ver. «Qué cambia» enseña lo nuevo primero y el resto detrás.
- **Mejorar sin complicar** (Samu, 30 dic): «no quiero complicarlo mas de lo necesario, pero si que quiero ir adaptando nuevas formas de trabajo para que no se quede atras, y saque el codigo de maxima calidad». Antes de cada tarea se le explica en palabras normales qué gana y qué tendría que aprender.
- **Fuera:** el motor RDD y sus lentes, un refutador de hallazgos, escritores y exploradores delegados, delegación total, Engram, cambio automático de modelo, voz, torre, app de escritorio, intercom y música. Los motivos están en la [decisión](../decisiones/2026-12-30-revisor-por-riesgo.md).

## Tareas

- [x] T1 · Cerrar la rama del revisor — PR #72 fusionada en `7a488da`; CI de `main` en verde en Linux, con `bwrap`, y en macOS; disparo desde Claude Code con un encargo real.
  Hallazgos de Astra sobre `919e7f2`, elegidos por Samu («Los diez»):
- [x] H1 · Buscar no enseña lo que no se puede abrir — `previewer-private` y la sonda de Astra.
- [x] H2 · La suite no escribe en `~/.bun/bin` ni `~/go/bin` — `previewer-private` y una escritura real en `~/.bun/bin`, rechazada.
- [x] H3 · En Linux no se ven los procesos del usuario — `previewer-private` en macOS (también pasaba ahí) y en Ubuntu 24.04.
- [x] H4 · Una revisión antigua no tapa a la más reciente — `previewer-background` y la sonda de Astra.
- [x] H5 · Las carpetas propias de Pi y Claude también se cierran — `previewer-private` y la sonda de Astra.
- [x] H6 · Dos peticiones simultáneas del mismo commit pagan una revisión — `previewer-background` y la sonda de Astra.
- [x] H7 · Un `stop` rechazado conserva la cola — `previewer-background` y la sonda de Astra.
- [x] H8 · Parar espera a que muera todo el grupo — `previewer-suite` y la sonda de Astra; cubre también la salida de Pi.
- [x] H9 · `bun run ./archivo.ts` vale como suite — `previewer-suite` y la sonda de Astra; también programas de `node_modules/.bin`.
- [x] H10 · Los avisos de la suite salen sin controles de terminal — `previewer-suite` y la sonda de Astra.
- [x] T2 · Cambios de toda la rama en el carril — `tests/session/project.ts` (tras un commit, lo hecho sigue a la vista), pantallas nuevas y la rama del revisor en un clon: sus 99 ficheros cuadran con Git. `alt+c` alterna.
- [x] T3 · Segunda revisión incremental — `tests/previewer-followup.ts` y dos medidas con Astra: 13,6 y 9,5 min frente a 14,2 de la entera.
- [x] T4 · Avisos al hacer commit — `tests/commits.ts`, con repositorios y Pi reales; un solo aviso al pasar de 777 líneas, y `/limite` lo cambia o lo apaga.
- [x] T5 · Línea `Añadidos:` al cerrar — `tests/skills.ts` y dos encargos reales con Pi y Opus 5.6 medium: uno cerrado dijo `ninguno`; otro con margen nombró sus tres arreglos y el motivo.
- [ ] T6 · Panel `/ajustes` — P6. Blocked by: T1.
- [ ] T7 · Panel `/uso` — P7. Blocked by: T1.
- [ ] T8 · Dos revisores, como experimento — P8. Blocked by: T3.

## Registro

- 30 dic. Samu, antes de `/clear`: «No habiamso hecho un plan de cosas por hacer???». Por el selector: dejarlo como encargo abierto y empezar por cerrar la rama.
- Tras corregir los diez hallazgos de Astra, Samu pide otra revisión completa antes de fusionar (30 dic).
- Hasta que la instalación se actualice, sus revisiones usan el modelo de la clase `riesgo`, que con el perfil `opus 5.6 medium` es Opus medium y no Astra.
- El almacén de desarrollo (`~/.n_ein/dev/previewer`) ya está en el esquema 10: `main` no lo abre hasta fusionar. Hay copias en `backups/`.
- T1, 30 dic. La CI no instalaba `bwrap`, Ubuntu 24.04 lo bloquea a usuarios normales y `suite.ts` esconde el `[PEND]`: habría salido en verde sin probarlo. Ahora lo instala, lo permite y falla si falta (`N_EIN_REQUIRE_SANDBOX=1`). En un contenedor Ubuntu 24.04 (arm64, `bwrap` con setuid) `previewer-private`, `previewer-suite` y `previewer-engine` pasan. En la CI de la PR #72 (x86_64), sobre `919e7f2`, también.
- T1, 30 dic. Disparo desde `nein claude`, un encargo que convierte datos guardados y no menciona la revisión: cerró con `Riesgo: datos — …` y lanzó a Astra en segundo plano, que siguió con Claude cerrado. Una sola ejecución.
- T1, 30 dic. Revisión de Astra sobre `919e7f2` (14 min): nueve de los diez arreglos anteriores se mantienen y salen diez hallazgos, uno de ellos el que vuelve (H5). Corregidos los diez, las ocho sondas que traía pasan; H2 y H3 venían sin sonda y se confirmaron aparte. `check.sh` en verde fuera y dentro del aislamiento, y las seis pruebas del revisor en Ubuntu 24.04. Sin otra revisión completa, por decisión de Samu.
- T3, 30 dic. Medida con Astra: la última revisión de la rama del revisor (`919e7f2`), repetida solo con lo nuevo desde `ed66a03`. 13,6 min frente a 14,2 entera; 3,33 $ frente a 4,92 $ (estimados). Vuelve a encontrar ocho de los diez hallazgos y añade tres. El tiempo se va en pensar (9,8 de 11,9 min, frente a 9,4 de 12,3), no en leer: lo nuevo eran 33 ficheros con diez fallos reales. Un solo caso.
- Los tres que añade siguen vivos en `main` y su sonda los reproduce en `01b125d`: `read` y `write` de Pi con una dirección `file://` se saltan la guarda del revisor (leer y escribir fuera de la copia; ya pasaba antes); `~/.config/git/credentials` se puede leer; y el script de ejemplo de npm cuenta como una base rota.
- Los tres vivos en `main` se corrigen en la PR #74, por elección de Samu.
- T5, 30 dic. Samu la elige por el selector. La línea sale siempre, también con `ninguno`: si faltara, no se sabría si no hay añadidos o si se olvidó. Una ejecución por caso; no mide si con ella se añade menos.
- T3, segunda medida: los diez arreglos (`919e7f2` a `834e5a0`, 18 ficheros, 265 líneas), que nadie había revisado. 9,5 min y 2,35 $, frente a 14,2 min y 4,92 $ de la entera anterior. Diez hallazgos: dos ya están en la PR #74 y ocho siguen vivos, siete reproducidos.
- La PR #74 creció con los ocho hallazgos de la segunda medida y los siete de su propia revisión (10,6 min, 2,47 $): [encargo cerrado](closed/2026-12-30-guarda-del-revisor.md). Samu: fusionarla con la CI en verde y poner #75 al día, sin otra revisión completa.
- Al poner T3 al día, pedir la rama entera se decide en la misma operación que el turno: si alguien la pidió, la que empiece lo es.
- 30 dic. Samu, sobre T4: «Pondria el limite ajustable con alguna opcion, y mas alto en 777». Y sobre las explicaciones: «todo suena a chino. Un humano no lo entiende».
- Fusionadas #73 (`304697c`) y #75, y la CI de `main` en verde en macOS sobre `9875eb4`.
- T1 a T4 publicadas en la 0.15.0-alpha.1 (PR #72 a #77).
