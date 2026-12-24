# Diseño de n_ein

## Recorrido ordinario

El flujo de n_ein vive en `pi-package/flow.md` y lo reciben Pi y Claude. Pasos: permiso de construir → recuperar decisiones y mirar el código → resolver incertidumbres → conservar petición, consumidores y aceptación → registrar un documento de trabajo si el encargo no se puede retomar desde el diff → construir y comprobar tarea a tarea → revisar el riesgo → cerrar contra la petición original. Cada tarea lleva comportamiento, tests, documentación y marca de avance en el mismo commit de una rama de trabajo. El mismo archivo define la forma del documento de trabajo, con títulos en castellano o en inglés según el idioma de los artefactos. Se inspira en el ODD de Gentle Shell, pero es propio: sin memoria Engram, sin límite de 400 líneas por entrega y sin cadenas de PR. Son comportamientos, no fases que generen cada una un archivo o agente.

**Un modelo por encargo.** Desde el 6 de octubre no hay roles delegados (`nein_scout`, `nein_worker`, `nein_reviewer`): el banco mostró que eran entre el 45 y el 63 % del coste sin mejorar el resultado. El principal es `nein/auto`, que elige un modelo para todo el encargo según su clase (mecánico, ordinario, riesgo, abierto) y lo mantiene; [rumbo](09-rumbo.md) y [resultados](../evals/results/2026-10-05-rumbo-resultados.md).

La selección explícita de una clase mediante un prefijo o `/nein:modo` se conserva durante ese encargo, incluidas llamadas auxiliares; la reasignación automática y `nein_escalate` no la sustituyen. Una petición explícita de otro encargo permite seleccionar otra clase. El selector físico manual de Pi sigue teniendo prioridad. `Otra cosa, …` y `Ahora otra cosa: …` también marcan un encargo nuevo; «otra cosa del mismo encargo» conserva la continuidad.

**Idioma de lo que lee el agente.** Persona, flujo, skills y las instrucciones de idioma y preferencias están en inglés: ocupan menos tokens (las skills en castellano medían un 13 % más) y las palabras guía (*tracer bullet*, *seam*, *red*, *frontier*) activan más de lo que el modelo ya sabe. El idioma de las respuestas y de los artefactos lo elige el usuario en el launcher.

El agente investiga, implementa y revisa en la propia sesión. El enrutador usa reglas sobre la petición, sin otra llamada a un clasificador; una petición que también cambia permisos o implementa lógica no se convierte en mecánica por mencionar documentación. «Otra cosa: …» o «Nuevo encargo: …» inicia otro trabajo sin arrastrar la clase anterior; otras formulaciones claras se resuelven con la herramienta de selección según el alcance. Al pasar de un diseño acordado a una implementación autorizada, se puede elegir la capacidad para ese trabajo. Si el diseño lo llevaba Opus por el puente de Claude (`claude-bridge`), ningún cambio de modelo ocurre a mitad de su ejecución: el puente espera los resultados de las herramientas que pidió y su consulta quedaría huérfana. Opus cierra su mensaje, y la obra arranca en un turno nuevo que n_ein pone en cola; un escalado espera a la próxima petición. Una corrección del encargo conserva su modelo; al cambiar el riesgo solo escala. La ruta física queda en el estado nativo de Pi para reanudarla, y el siguiente encargo lee la tabla guardada. `/nein:nuevo` permanece como atajo. Los límites de autorización, herramientas y entrega los aplica el runtime donde sea posible; no dependen solo de una frase.

## Intent: definir juntos el encargo

Capacidad central desde la primera versión, basada en [grill-me](sources/matt-skills/skills/productivity/grill-me/SKILL.md), [grilling](sources/matt-skills/skills/productivity/grilling/SKILL.md) y el [intent-channel de Ein](archive/ein-workspace/runtime/skills/local/intent-channel/SKILL.md). Su propósito es entender y concretar qué merece construirse antes de gastar en una solución equivocada. Se implementa inicialmente como skill/instrucción invocable del runtime, sin un motor de entrevistas nuevo. El nombre exacto del comando puede adaptarse al host; el usuario lo reconoce como `intent`.

La skill (`pi-package/skills/intent/SKILL.md`) sigue la redacción de `grilling`: sus palabras guía (*implacable*, *árbol de decisiones*, *frontera*, *rondas*). Desde el 14 de diciembre cada ronda es una selección: opciones concretas con la recomendada primero, por `nein_ask` en Pi y `AskUserQuestion` en Claude. El formato de texto de `grilling` (pregunta numerada y `▸ Recomiendo:`) queda para cuando no hay interfaz interactiva. Lo que n_ein añade va al final y en positivo: el permiso de implementar es aparte y el acuerdo se guarda en `WORK.md`.

### Cuándo se utiliza

| Situación | Comportamiento |
|---|---|
| Petición clara y pequeña | Trabajar con el alcance autorizado, sin activar entrevista. |
| Va a construir algo y queda abierta una decisión que cambia el resultado | Arrancar `intent` sin ofrecerlo antes, a la medida de la duda: una decisión es una pregunta; varias, una ronda. |
| Samu deja ver dudas sobre lo que quiere (un titubeo, alternativas sin elegir) | Lo mismo: preguntar con opciones antes de construir. |
| Al acabar una investigación o una propuesta quedan cosas por decidir | Preguntarlas en ese mismo turno por el selector, no listarlas en texto. |
| Samu pide `intent`, ayuda para pensar/diseñar o una sesión equivalente | Entrar en la conversación de definición, aunque el agente crea entender ya el encargo. |

No activarlo por una palabra clave, número de archivos o fase, ni convertirlo en preflight obligatorio: lo que lo arranca es una duda que cambia el resultado, del agente o de Samu. Hasta el 14 de diciembre el agente lo proponía y esperaba a que se aceptase; Samu pidió que saltase más («debería saltar más a la hora de montar cosas y antes de hacer algo, para aclarar cosas que no tenga tan seguras o si ve que tengo dudas yo»). Los hechos que el agente puede averiguar y las elecciones técnicas reversibles siguen sin preguntarse.

### Cómo se conversa

Modelar las decisiones y sus dependencias. En cada ronda, formular solo preguntas que puedan contestarse con lo ya conocido; usar opciones concretas con la recomendada primero, que Samu elige en un selector en vez de escribir la respuesta («debería hacerlas en formato de selección, no que tenga que ponerlas yo a mano»); siempre puede escribir otra. Elegir primero las decisiones que más cambian la siguiente entrega, normalmente hasta tres preguntas por ronda, con recomendación; esperar las respuestas antes de resolver sus dependientes. No exigir activar una skill cuando el usuario ya pidió esa ayuda. Si no hay ninguna idea de partida, comenzar con una pregunta llana, no un formulario. Una pregunta abierta se convierte en respuestas candidatas para que haya algo que elegir; en texto va solo lo que hace falta para elegir bien: los hechos averiguados y el compromiso entre opciones. En Pi el selector es [`nein_ask`](#interfaz), que en `nein tui` es un panel propio.

Los hechos los averigua el agente: reutiliza conversación y evidencia del proyecto, consulta directamente el código y las fuentes pertinentes. Una investigación pendiente solo demora las preguntas que dependen de ella. No obligar a usar Scout ni preguntar a Samu lo que el código ya contesta. Distinguir hechos verificados, propuestas y supuestos abiertos.

Las decisiones de producto, alcance y compromisos relevantes corresponden a Samu. El agente puede resolver detalles técnicos reversibles dentro de las convenciones y del encargo, explicándolos cuando ayuden a juzgar la propuesta. Conservar decisiones ya tomadas; reabrirlas solo ante un cambio o evidencia material, indicando el motivo.

### Correcciones al acuerdo

Una corrección conserva el encargo, lo ya aceptado y el trabajo válido. El agente identifica solo qué decisión y criterios cambian, actualiza la guía en ese lugar y pregunta únicamente por dependencias materiales que hayan quedado abiertas. Si ya se autorizó implementar y la corrección es clara y está dentro del alcance, continúa sin otra entrevista. La sesión siguiente recupera el acuerdo revisado y el estado real; no reconstruye la conversación de diseño desde cero.

### Cuándo se cierra y qué queda

La conversación está lista para cerrar cuando el siguiente trabajo tiene objetivo, alcance, decisiones relevantes y criterios de aceptación suficientes. No necesita agotar todas las decisiones futuras: dejar explícitas las incertidumbres aplazadas, separadas de lo fuera de alcance. Si una incógnita impide actuar correctamente en el siguiente tramo, resolverla antes de implementarlo.

Presentar una síntesis del acuerdo y confirmar una vez la comprensión compartida. Si el usuario ya ha confirmado esa síntesis, no preguntar otra vez por formalidad. **Confirmar el acuerdo no equivale a autorizar código**: una sesión pedida solo para pensar termina sin implementación; una autorización previa de implementación sigue vigente dentro de su alcance y no necesita renovarse por haber aclarado el encargo. Cambios materiales de alcance sí requieren resolver esa decisión.

Cuando el trabajo necesite seguimiento o Samu pida conservar el acuerdo, guardarlo al cierre en el documento de trabajo existente o en su único documento nuevo: objetivo, decisiones y motivos, hechos con referencias, límites, criterios observables y pendiente. No generar un `intent.md` separado, árbol OpenSpec o segunda lista de tareas. Para un acuerdo pequeño puede bastar la conversación. Abandonar la entrevista antes de confirmar no crea ni altera artefactos del proyecto, salvo petición explícita de guardar el borrador.

Ese acuerdo sirve al agente que implementa, y al siguiente agente si hay relevo. Se transmite el contexto pertinente sin repetir la entrevista ni expandirlo hasta convertirlo en una implementación línea por línea.

## Vision: dar forma a una idea

Acordado el 19 de octubre. `vision` (`pi-package/skills/vision/`) convierte una idea difusa, de proyecto nuevo o de feature, en un brief claro antes de empezar a desarrollar. Es una herramienta opcional y de invocación manual (`/skill:vision` en Pi, `/vision` en Claude), no un recorrido paralelo ni un paso obligatorio. El agente puede sugerirla en una línea cuando la idea es todavía vaga, pero solo la arranca el usuario. `intent` no cambia: sigue sirviendo para cerrar las decisiones de un encargo concreto.

Conversa en rondas con recomendación, como `intent`, y añade lo que `intent` no cubre:

- **Horizonte en tres anillos**: v1 (lo primero que se construye y sirve por sí solo), después (deseado, con nombre y aplazado) y nunca (fuera, con motivo). La ambición queda registrada sin inflar la v1.
- **Proyecto nuevo o feature**: en una feature los hechos salen del código (CodeGraph primero); en un proyecto nuevo, de las preferencias del usuario, de proyectos suyos parecidos y de la investigación, y se deciden además stack, alojamiento y datos.
- **Bocetos en HTML**: cuando una decisión es visual o estructural, wireframes y esquemas en grises en un único archivo autocontenido (sin red ni dependencias), abierto en el navegador. Se parte de `skeleton.html` para no regenerar la hoja de estilos y se itera con ediciones pequeñas, sin pegar el HTML en la conversación. Las reglas viven en `SKETCH.md`. Se eligió HTML frente a ASCII por legibilidad: cada boceto cuesta varias veces más al escribirlo, pero corregirlo con una edición cuesta parecido y el total de la sesión apenas cambia.

Al cerrar deja el brief (objetivo, horizonte, decisiones, forma, éxito y aplazado) en `docs/design/<tema>.md`, o donde el proyecto guarde su diseño, con los bocetos aceptados al lado en `docs/design/<tema>.html`. Son decisiones duraderas, por eso no viven en `WORK.md`, que se sustituye con cada encargo. Confirmar el brief no autoriza a construir; con «hazlo» entra el recorrido ordinario, `WORK.md` enlaza el brief y los bocetos sin copiarlos y `spec`/`tasks` parten de él sin repetir la entrevista. Para afinar el aspecto final sobre la página real sigue estando `prototype`.

## Delegación retirada del recorrido ordinario

Los tres apartados siguientes conservan criterios del diseño inicial como referencia. Desde el rumbo del 5 de octubre no hay runner de trabajadores ni roles instalados: las prácticas de alcance y evidencia se aplican al agente que trabaja y al destino de un relevo, sin delegación económica. La decisión actual y su banco viven en [rumbo](09-rumbo.md).


Comparar coste incremental desde el contexto actual. Delegar añade preparación, contexto del hijo, ejecución, comprobación, integración y rescates. Leer un segundo archivo o escribir el test de un arreglo no obliga a delegar.

Favorecer el barato cuando hay un resultado de tamaño útil, contexto localizable y comprobación clara. No prepararle una implementación línea por línea para justificar su existencia. Puede diagnosticar, probar hipótesis, editar y hacer mejoras locales necesarias. No amplía el objetivo ni publica por iniciativa propia.

El modelo capaz conserva la visión del encargo y resuelve decisiones difíciles. También puede implementar. Aumentar razonamiento o capacidad es una herramienta válida; evitar tanto el escalado automático por cualquier error como mantener al barato en un bucle improductivo.

## Encargo mínimo

Incluir:

- Resultado esperado y alcance autorizado.
- Contexto o referencias suficientes, sin volcar todos los archivos.
- Criterios observables y comprobaciones pertinentes.
- Fallos conocidos de la base: identificar el caso o síntoma concreto, el comando que lo reproduce y la revisión/entorno donde se observó. No eximir un comando completo: si la suite fallaba por X y ahora falla también por Y, Y se investiga. El trabajador reporta el fallo previo sin ampliar el alcance para arreglarlo. Si impide comprobar el comportamiento afectado, la verificación sigue incompleta. Idea adaptada de `## Known environmental failures` de Gentle Shell.
- Restricciones especiales solo cuando cambien el trabajo.

Cwd, identidad de ejecución y configuración efectiva deben proceder del runtime. Si el alcance no está claro, investigar o resolver esa decisión; no pedir al humano que invente listas técnicas de rutas cuando el agente puede derivarlas.

El retorno contiene resultado completo/parcial, cambios, comprobaciones observadas, discrepancias y pendiente. Su forma puede ser estructurada para el transporte, pero un defecto menor de prosa no invalida automáticamente el trabajo ni obliga a relanzarlo.

Antes de aceptar el resultado, el padre contrasta el encargo, el diff y la evidencia disponible. Si el runtime registró una comprobación pertinente sobre el código actual, no se repite solo para demostrar que ocurrió. Repetir o ampliar checks cuando falte evidencia fiable, haya cambiado el código o exista una laguna de cobertura. Añadir revisión semántica independiente según las consecuencias de un error y la incertidumbre del cambio. El precio o esfuerzo del modelo no activa por sí solo otro verificador; su fiabilidad observada informa la decisión.

## Trabajadores (experimento desactivado)

Tras la decisión del 7 de octubre, el recorrido ordinario no registra `nein_team` ni carga sus instrucciones. Solo `N_EIN_TEAM=1` habilita el experimento y añade `pi-package/agents/team.md` en Pi. La inspección y parada de asignaciones conservadas siguen disponibles; desactivarlo no borra estado ni abandona procesos. Los párrafos siguientes documentan esa capacidad experimental.

El corte experimental del 6 de octubre incorpora hasta dos trabajadores generalistas en Pi. El coordinador conserva la conversación, las decisiones, el documento de trabajo y la aceptación; puede programar y usa las clases de modelos existentes para cada encargo delegado. No hay roles permanentes ni delegación obligatoria para abaratar. La [evaluación](../evals/results/2026-10-06-paralelismo.md) no justifica todavía su activación automática en la preview personal.

Un escritor por worktree. Los árboles nuevos viven en `~/.n_ein/worktrees/<repositorio>/<id>`; `N_EIN_WORKTREE_ROOT` permite un destino aislado para pruebas. El registro técnico está en el directorio Git común, bajo `n_ein/team/`, y las sesiones de hijos en el hogar Pi. `WORK.md` o el documento configurado sigue siendo la única guía. Se preservan datos ante un fallo y no se borran automáticamente árboles con trabajo pendiente. La ubicación fuera de `.git` evita la incompatibilidad observada con Vite/Vitest y jsdom.

El 7 de octubre Samu autorizó probar la mejora de coordinación y contexto. El mismo mecanismo admite `mode=read`: lectura de los archivos actuales, sin bash, write, edit, instalación ni nuevas ramas. No exige WORK.md ni árbol limpio. Su bloqueo identifica la ejecución en un directorio propio fuera de Git, separado del bloqueo del escritor; el host conserva el cwd del proyecto. No regenera el índice compartido de CodeGraph, y confirma en archivos las premisas sensibles a cambios. El registro conserva sesión, modelo, resultado y consumo; `complete` significa investigación terminada, sin integración. Puede reanudarse para una pregunta relacionada. El modo omitido sigue siendo escritor, compatible con los registros anteriores.

Se reparte cuando hay unidades independientes sustanciales o una investigación que cargaría demasiado contexto del principal. Cada escritor prepara su propio cambio y recibe los hallazgos ya conocidos. El coordinador comprueba contratos y aceptación, reutiliza evidencia vigente y serializa comandos que regeneran recursos compartidos. Los resultados se entregan en cuanto termina un frente, incluso en print. La comunicación pasa por resultados y `steer`/`resume` del mismo equipo, dirigida a hallazgos, contratos y bloqueos relevantes; no hay conversación automática entre todos los agentes.

La extensión TypeScript habla el RPC público de Pi. El launcher (`--worker-host`) mantiene el bloqueo del árbol; cada bash supervisado conserva su propio pipe de vida y el descriptor heredado. Se distingue `agent_end`, quietud definitiva y salida del proceso. Cerrar o perder al padre detiene los procesos controlados. No es un sandbox ni una garantía sobre escritores externos o procesos que escapen deliberadamente de ese control.

La UI se actualiza con eventos locales. En TUI/RPC el principal recibe los resultados mientras puede continuar su trabajo; en print también puede avanzar y la frontera final espera y entrega los resultados antes de salir. El menú permite consultar y detener; la conversación usa el mismo mecanismo. Los resultados compactos apuntan al registro completo. La salida del trabajador deja una entrega lista para revisar; solo el coordinador integra y comprueba el conjunto antes de completar el documento.

Las sesiones y los cambios sin commit se conservan al interrumpir. Reanudar contrasta el estado con Git y la propiedad del árbol. El modelo físico se mantiene salvo cambio explícito de capacidad. Un fallo de presentación no veta trabajo; un registro ilegible no impide detener procesos propios. Los totales de evaluación incluyen principal, hijos e intentos; no se promete un límite de tokens que el runner no imponga.

El relevo coordina la parada por el bus de eventos de Pi: las extensiones se cargan sin compartir caché de módulos. Solo prepara la señal tras la parada y una frontera sin continuación pendiente, conservando una nueva indicación del usuario. Ambos sentidos llevan los frentes pendientes. El proyecto coordinador se mantiene aunque una herramienta de Claude cambie de directorio. Pruebas, fuentes y límites en [el plan](10-paralelismo.md) y [su resultado](../evals/results/2026-10-06-paralelismo.md).

## Skills

Catálogo (2 de octubre), escrito como propio de n_ein y sin citar a terceros (la procedencia está en `pi-package/NOTICE.md`). Las lanza el modelo cuando tocan: `intent`, `tdd`, `diagnose`, `review`, `design`, `glossary`, `research`, `prototype`, `pr`, `agent-docs`, `comments`, `logs` y `readme`. Desde el corte conversacional del 6 de octubre, el agente carga también `spec` y `tasks` cuando un encargo autorizado necesita guía y organización, sin confirmaciones rutinarias sobre seams o tamaño de tareas. `to-pi` se carga cuando el usuario pide explícitamente continuar con Pi, también en lenguaje normal. `retro`, `tell-again`, `vision` y `commit` son de invocación manual; `commit` (22 de octubre) agrupa en commits convencionales lo que se tocó fuera de un encargo, nunca en la rama por defecto y con push solo si se elige. El flujo la sugiere en una línea cuando ve cambios que no son del encargo, antes de empezar o al cerrar, o cuando se pide un commit fuera de un encargo; nunca la usa para el commit de cada tarea. Nombres cortos sin prefijo. Se quedaron fuera por ahora `teach` (cuatro formatos propios), `handoff` (lo cubre el relevo), las que dependen de un gestor de incidencias (`triage`, `wayfinder`, `setup-…`) y las de TypeScript o cursos. Licencia y procedencia en `pi-package/NOTICE.md`. `intent` sigue la activación explícita o propuesta aceptada descrita arriba. Instalar y activar son decisiones diferentes: solo el contenido relevante entra en contexto. Respetar la semántica de invocación del runtime real.

A ese conjunto se incorporan las prácticas propias de Ein `comment-style` y `logging-style` cuando se escribe o revisa código/logs. Las usa el agente que implementa o revisa, tanto en Pi como en Claude. Su alcance y adaptación se definen en [Comentarios de código y logs](#comentarios-de-código-y-logs).

La biblioteca de Matt es fuente de adaptación. Reutilizar su enfoque de interfaces pequeñas, tests de comportamiento, cortes verticales, glosario y decisiones duraderas. Modificar requisitos incompatibles con la experiencia deseada: entrevistas por defecto, aprobación de cada punto de test o dos revisores en todos los cambios. El commit por tarea sí se adopta, en una rama de trabajo y sin push ni PR sin pedirlo (decisión del 2 de octubre). El gestor de incidencias se sustituye por `WORK.md`.

Integración con n_ein: `review` es una pasada en línea, primero la especificación con sondas por petición y después las normas; en los textos que obedece el agente (prompts, skills, instrucciones) la sonda es comparar frase a frase con la base y buscar el matiz perdido o la regla que se vuelve absoluta, porque esas regresiones escapan a tests y lectores; `research` y `design` leen en la propia sesión; `diagnose` usa CodeGraph para localizar una vez existe el bucle rojo; `spec` y `tasks` escriben en `WORK.md`; `tdd` y `diagnose` consultan `GLOSSARY.md` solo si existe. En `tdd`, «confirma los seams con el usuario» pasa a «el agente declara dónde prueba y sigue», preguntando solo cuando la elección implica una decisión material de alcance o comportamiento.

Piezas adicionales de Matt: `pr` (entrega con evidencia antes/después, reversibilidad y alcance del impacto), `retro` (errores mecánicos como candidatos a comprobaciones deterministas, evitando acumular reglas de prompt) y `claude-handoff`, en `sources/matt-skills/skills/in-progress/`. La skill `handoff` está en `skills/productivity/`. Son referencias para adaptar; ninguna activa commits, nuevas reglas o un mecanismo de continuidad por sí sola.

Un único catálogo de skills en formato Agent Skills (`SKILL.md`). Compartir formato no garantiza idéntica búsqueda, precedencia o invocación. El adaptador de cada runtime determina y prueba dónde desplegar el catálogo y qué otras fuentes se cargan. No instalarlo en `~/.agents/skills` global, porque también lo leen agentes normales y rompería el aislamiento buscado.

Evitar que una skill adaptada y la original se descubran a la vez bajo el mismo nombre. Conservar procedencia y revisión. Actualizar la copia upstream deliberadamente, no cambiar el comportamiento instalado a espaldas del usuario.

## Estado y continuidad

Pequeño: conversación, Git y resultados de herramientas.

Prolongado: un documento con objetivo, decisiones, alcance, criterios, checklist, evidencia y siguiente paso. Reutilizar convención del proyecto cuando exista; no añadir varios tableros equivalentes. Debe poder leerse sin arrancar n_ein.

Al retomar, comprobar repo/cwd/revisión y contrastar documento con diff y comprobaciones actuales. Conservar lo terminado; reabrir solo lo invalidado.

Glosario y ADR describen conocimiento duradero. El documento de trabajo conserva avance. Al iniciar una sesión se leen las instrucciones del proyecto y se recuperan solo las decisiones pertinentes; los hechos fechados se contrastan con el código. Antes de reemplazar un encargo terminado se trasladan sus decisiones duraderas a esos documentos, con razón y fuente, sin duplicar tareas ni historiales. Las preferencias solicitadas por el usuario viven en `~/.n_ein/preferences.md` (o `N_EIN_PREFERENCES_FILE`), común a Pi y Claude y fuera de las instalaciones y canales reemplazables. Ambos lanzadores las añaden como valores por defecto, subordinados al encargo, idioma elegido y convenciones del proyecto; no importan instrucciones globales de otro runtime. En Claude, `claudeMdExcludes` impide además que `~/.claude/CLAUDE.md` entre al subir carpetas desde un proyecto bajo `~`; las reglas de código del usuario viven en estas preferencias. Engram queda opcional y fuera del primer recorrido.

Conectores de claude.ai (24 de noviembre): Claude Code trae a cada sesión los conectores de la cuenta y declara sus herramientas en todos los turnos; en el hogar de Samu eran más de 500 nombres (Vercel y Neon, la mayoría), del orden de 30 KB por turno (estimado sobre lo que recibe una sesión, sin capturar la petición), con Neon en modo escritura. En 54 sesiones de n_ein solo se usaron Context7 (4 llamadas) y Calendar (5). `pi-package/connectors.ts` deja Context7 y bloquea el resto con `deniedMcpServers` en el `--settings` de `n-ein-claude-dev`; un proyecto enciende los suyos con un nombre por línea en `.n_ein/connectors`. La lista sale del registro del hogar de Claude (`claudeAiMcpEverConnected` y los que esperan login), que Claude no documenta: si cambia, no se bloquea nada y la sesión arranca como antes. Un bloqueo no lo anula ningún otro ajuste, por eso el permiso por proyecto lo calcula el lanzador. El agente recibe una línea con lo apagado y dónde se enciende. El puente de Pi ya arranca Claude sin conectores.

### Continuidad entre agentes

Requisito central: Pi↔Claude como primer relevo probado, y facilitar Codex u OpenCode sin construir otro supervisor por anticipación. La documentación consultada el 29 de septiembre de 2026 ofrece estos puntos de integración; no demuestra por sí sola aislamiento ni paridad funcional:

| Necesidad | Pi | Claude Code | Codex | OpenCode |
|---|---|---|---|---|
| Configuración del entorno | `PI_CODING_AGENT_DIR` | `CLAUDE_CONFIG_DIR` | `CODEX_HOME` | `OPENCODE_CONFIG_DIR` añade configuración; no basta para aislar todo el entorno |
| Instrucciones | `AGENTS.md` | `CLAUDE.md` que importa `AGENTS.md` | `AGENTS.md` | `AGENTS.md` |
| Skills `SKILL.md` | sí | sí | sí | sí |
| Arranque con prompt inicial | sí | sí | sí | sí |

OpenCode combina fuentes globales, de proyecto y adicionales; `OPENCODE_CONFIG_DIR` no sustituye las anteriores ([documentación oficial](https://opencode.ai/docs/config/#custom-directory)). Cada integración debe comprobar por separado configuración, instrucciones/skills, sesiones y credenciales: qué se aísla, qué se hereda deliberadamente y qué permanece sin verificar. No presentar una variable de entorno como prueba de aislamiento completo.

Tres piezas:

1. **Estado portable en archivos.** Documento de trabajo, Git y un **resumen de relevo** en markdown que se genera al cambiar de agente: objetivo, autorización vigente, hecho, siguiente paso, decisiones abiertas, comprobaciones con su vigencia (vigente, obsoleta, no ejecutada, desconocida) y rutas cambiadas. Referencia el documento y el diff en vez de copiarlos, como la skill `handoff` de Matt.
2. **Un adaptador pequeño por runtime.** Declarar binario, configuración, ubicación de instrucciones/skills, prompt inicial y, si se necesita, acceso a sesiones. Usar una entrada en `runtimes.toml` (nombre provisional) cuando baste y código mínimo cuando el runtime lo exija. No anticipar una capa universal. Cada integración pasa pruebas reales de arranque, aislamiento y relevo.
3. **El launcher hace el relevo.** `/handoff <runtime>` prepara el cambio; antes de habilitar escrituras en destino, el origen y sus hijos han terminado o han detenido sus escrituras. Entonces se finaliza el resumen con el diff y los resultados realmente disponibles. La vista Runtime arranca el destino con ese resumen como primer mensaje. Si no se puede confirmar la detención, se informa y el destino permanece sin escritura hasta resolverla. El destino contrasta el resumen con el estado actual y marca como obsoleta la evidencia de código que haya cambiado. Este protocolo no requiere un supervisor permanente nuevo.

El launcher permite varias sesiones independientes de Pi o Claude en el mismo proyecto, también cuando otra está suspendida en una terminal distinta. «Un agente por encargo» no limita el número de conversaciones que puede abrir el usuario. Cada relevo espera la salida de su propio origen y la detención de sus herramientas; no exige cerrar las demás sesiones. El launcher no coordina las ediciones entre conversaciones independientes. Los bloqueos de sistema por árbol se conservan únicamente para la propiedad y recuperación de trabajadores del equipo experimental.

Para volver a una sesión, los lanzadores imprimen al salir un comando de n_ein bajo el del runtime, que abriría el runtime sin n_ein y no se puede quitar sin parchearlo. El runtime deja el id de la sesión vigente en el archivo de `N_EIN_RESUME_FILE` (gana la última escritura, así que `/new` y `/clear` quedan cubiertos): en Pi la extensión `resume.ts`, solo si su proceso padre es el lanzador (`N_EIN_RESUME_OWNER`), para que un Pi de un test o de un trabajador no lo pise; en Claude, el hook `session.end` del plugin. `pi-package/resume.ts` decide si hay sesión guardada y con qué se vuelve: `nein` cuando el del PATH es ese paquete, su propio `bin/nein` si está instalado y, en un checkout, el lanzador usado. Sin terminal, tras `-p` (o `--mode json|rpc` en Pi), sin sesión guardada o tras un relevo no se imprime nada: el runtime tampoco imprime la suya y la salida queda limpia.

No se comparte el historial de conversación, ni se promete paridad de herramientas o de interfaz entre runtimes (lección de la [matriz de runtimes de Ein](archive/ein-workspace/docs-site/src/content/docs/03-runtimes/runtime-matrix.md)).

Ein resolvía el relevo con un checkpoint JSON, un supervisor en PTY, un socket con token y hooks de Claude. Su formato de checkpoint ([límites y avisos](archive/ein-workspace/ein-pi/agent/lib/continuity-checkpoint.ts)) es buena referencia para el resumen; el supervisor es justo lo que se evita. El cambio en caliente dentro de la misma terminal queda como mejora posterior si se echa de menos.

## Evidencia

Un resultado de proceso debe registrar comando real, cwd, salida o referencia, exit code y código comprobado. La identidad de código no puede reducirse a HEAD cuando hay cambios sin commit o archivos nuevos. Reutilizar lo que ya ofrece Pi/CI antes de construir un servicio nuevo.

Separar:

1. Comando ejecutado y resultado observado.
2. Alcance funcional que ese comando cubre.
3. Juicio de revisión sobre requisitos y calidad.
4. Autorización de entrega.

Un recibo de informe demuestra integridad/frescura de ese informe, no toda su veracidad. El éxito de tipos tampoco demuestra comportamiento. Los resultados incompletos se expresan como tales.

TDD aporta cuando existe un comportamiento reproducible y una prueba significativa. No se obliga al mismo ritual para copy, estilo visual o cambios sin un RED útil. Sí se exige la comprobación apropiada. La elección vigente se conserva al delegar y reanudar.

La entrega final y el retorno de un trabajador pueden seguir la forma de la skill `pr` de Matt: resumen visual mínimo, evidencia antes/después, si el cambio es reversible y qué más puede afectar.

Para medir uso se aprovechan los registros de los mensajes del asistente y sus hijos. `usage.cost` puede ser una estimación calculada por Pi a partir de tokens y tarifas del catálogo; no es necesariamente un importe informado o facturado por el proveedor. Etiquetar por separado **estimado**, **facturado** y **desconocido**, conservando tarifa y procedencia cuando existan. En suscripciones puede haber estimación de uso sin coste marginal atribuible. No interpretar un cero, una tarifa ausente o un campo faltante como gratuidad; tampoco sumar dos veces uso del hijo ya agregado por otro registro.

## Interfaz

Tres superficies, con la [gramática visual de Ein](#voz-y-estilo):

- **Dentro de la sesión** (extensiones de Pi, mínimas): actividad de trabajadores sobre el editor y TODO debajo. El mensaje de trabajo de Pi dice el modo de actividad en cada momento. La sesión interactiva informa al panel de Herdr y, por elección explícita, a Moshi. Pi en su interfaz informa con el origen oficial `herdr:pi`; detrás de `nein tui`, con uno propio (`custom:n_ein`, agente `n_ein-tui`) que suelta al cerrar ([decisión](01-decisiones.md#nein-tui-aparece-en-los-agentes-de-herdr-y-se-llama-n_ein-tui-22-de-diciembre)). La extensión `alerts.ts` observa los mismos eventos de Pi en su TUI y detrás de `nein tui`; el launcher distingue el RPC de la interfaz del de doctor y trabajadores. Los otros complementos de `pi-extensions` se cargan desde su ruta original. [Uso](guia.md#extensiones-propias-de-pi).
- **Preguntas con opciones**: Pi no trae herramienta de preguntas, así que `nein_ask` usa los diálogos de las extensiones (`ui.select` e `input`) como Claude usa AskUserQuestion. De 1 a 4 preguntas de 2 a 4 opciones, la recomendada marcada, «Otra respuesta» siempre al final y sin selección múltiple; Esc deja sin respuesta esa pregunta y las siguientes. Sin interfaz (`-p`, JSON) responde que se pregunte en texto. Su declaración viaja en cada turno y cabe en 1.200 bytes (`tests/ask.ts`).
- **Carpeta temporal**: `n-ein-dev` crea una por ejecución, no por id de sesión (Pi cambia de sesión dentro del mismo proceso), en el temporal del sistema, con el pid de su dueño en `.owner`. Pi la recibe como `TMPDIR` y una instrucción le dice que es su sitio para lo desechable. No se borra al salir, para poder revisarla; la borra un arranque posterior cuando su dueño ya no vive, y deja las que no dicen dueño. `N_EIN_SYSTEM_TMPDIR` conserva el temporal original para la guarda, los bloqueos de los trabajadores y el relevo a Claude, que tiene su propia carpeta; `doctor --runtime` y los tests lo apuntan a su temporal para no dejar carpetas en el real. Pi guarda en `TMPDIR` lo que compila de sus extensiones (jiti) y Node su caché de código: la carpeta enlaza `jiti` al del temporal del sistema y `NODE_COMPILE_CACHE` apunta allí, porque con una carpeta nueva cada arranque compilaba en frío (0,56 s frente a 0,20 s medidos con el paquete completo).
- **Modo de actividad**, en Pi y en Claude: qué hace el agente según la herramienta que usa (`activity-core.ts`): `exploring` (leer, buscar, CodeGraph), `coding`, `documenting` (Markdown y `docs/`), `planning` (`WORK.md`, listas de tareas, `intent`), `testing` (tests, typecheck, lint, `check.sh`, editar un test), `building`, `committing` (git y PR), `researching` (web), `orchestrating` (subagentes y equipo), `reviewing`, `asking` (una pregunta a Samu), `running` (otro comando) y `working` cuando no se reconoce. Va en inglés por petición de Samu; el resto de la interfaz sigue en castellano. `nein tui` lo dice en su línea de trabajo. Mientras hay turno, la cabecera del TODO lleva la fase (el modo de la última herramienta) junto al avance: `▸ coding   36/41`. Las herramientas de un subagente no cambian el modo del bucle principal. Detalles de hijos bajo demanda: tarea, modelo/esfuerzo efectivo, tiempo, coste conocido y motivo de espera.
- **Dentro de Claude Code** (relevo): el plugin `pi-package/claude-plugin`, que `n-ein-claude-dev` carga con `--plugin-dir` sin tocar `~/.claude`. Cada herramienta es un recibo de una línea con el mismo núcleo que Pi (`receipt-core.ts`); el spinner dice en inglés qué hace el turno (`thinking`, `writing`, `preparing` mientras el modelo escribe una llamada) y, durante una herramienta, su modo de actividad, el cierre es `✓ 12s` y el Panel aparece sobre el prompt hasta la primera petición; desde entonces esa franja enseña el mismo bloque del TODO que Pi, se pliega con `ctrl+x ctrl+a` y cede ante las encuestas de Claude. Debajo del prompt, la barra de estado lleva la marca, el modelo, la rama (`rama feat/x`, o `HEAD a1b2c3d` con HEAD suelto) y la línea compacta del TODO (`▸ T9 · 6/10`), nunca más de 90 columnas. En el pie, abajo a la derecha, el consumo de la suscripción (ventanas de 5 horas y semanal, con la cuenta atrás de su reinicio; amarillo, aviso desde el 75 % y error desde el 90 %), y al final de la línea de ayuda los tokens del último turno y de la sesión (`turno ↑45.0k ↓340 · sesión ↑1.3M ↓8.1k`, donde ↑ incluye la caché). Pi ya trae los tokens en su pie y su cola nativa (`Alt+Enter`), así que no se duplican allí. La rama donde trabaja el agente abre la línea de estado de Pi (`rama feat/x`) y se relee al abrir, tras cada comando y al acabar la respuesta; el pie nativo de Pi solo la pone entre paréntesis y en gris junto a la ruta. El consumo de las suscripciones lo añade n_ein en esa misma línea (`Codex 5h 23% · sem 40% │ Claude 5h 82% (2h 0m)`), leído de las cabeceras de cada respuesta; agotar una ventana avisa una vez con la salida y nunca cambia de modelo; si Claude responde con uso extra de pago, lo marca. `/detalle` alterna con las filas nativas (comando, salida y diff completos). El diálogo de permisos sigue siendo el de Claude. Requiere Claude 2.1.294 o posterior; con uno anterior se abre con el aspecto nativo.
- **n_ein-tui** (`nein tui`, [decisión](01-decisiones.md#interfaz-de-sesión-propia-en-go-con-pi-como-motor-11-de-diciembre)): una interfaz en TypeScript que lleva Pi dentro por su SDK. La conversación a la izquierda (el encargo con `▏` sobre una banda, la respuesta en markdown, una línea que cierra cada turno, un recibo por herramienta con la gramática de `receipt-core.ts`, la pala con el tiempo mientras trabaja) y, desde 110 columnas, un carril a la derecha con `// 001 ENCARGO` (objetivo y tareas del documento de trabajo), `// 002 CAMBIOS` (lo que el árbol lleva sin confirmar) y `// 003 SESIÓN` (modelo, rama, contexto y cuotas); más estrecha, o con el carril oculto, lo pliega en una línea. Las tareas van plegadas, una fila cada una, y `alt+t` o un clic las despliegan enteras; si el carril no cabe en el alto, la rueda sobre él lo desplaza sin mover la conversación. Arrastrar con el ratón sobre la conversación copia lo elegido: la selección es de la interfaz, porque pide el ratón, y nunca coge el carril. Las preguntas de las extensiones (la guarda, `nein_ask`, los selectores) son paneles `// 001 …` en el sitio de la entrada, con lo seguro primero. El editor encola lo que se escribe con ein trabajando, completa comandos con `/` y ficheros con `@`. Las extensiones la ven como una sesión sin la interfaz de Pi (`rpc`) y nada de lo que pintan en ella (`renderCall`, `setHeader`, `custom()`) aparece aquí: los recibos, la cabecera y el panel de modelos son propios. `/modelos` es ese panel: la tabla de `/nein:models` (principal, clases y esfuerzo de Claude) más la fila de la sesión en curso, con el catálogo de Pi filtrable y el mismo `models.json` del canal, por `pi-package/models.ts`. Los demás comandos que dependen de un panel de Pi (`nein:comandos`, `nein:contexto`, `todo`, `nein:equipo`) no se ofrecen. Lo que se pone encima de la sesión es una capa: una pregunta ocupa el sitio de la entrada y una vista (modelos, cambios, la ayuda, la lista de acciones y la de sesiones), además, el de la conversación; la sesión pasa las teclas, el pegado y la rueda a la capa de arriba, y cada capa pinta su pie y su cuerpo. Código en `session/src`.
- **Fuera de la sesión**: el launcher y la TUI del revisor (`nein previewer`), que se abre en el sitio o, si lo pide el agente, en una pestaña de Herdr.

La atribución de ediciones observadas puede inspirarse en Gentle Shell; el diff Git completo sigue siendo necesario para entregar. Las modificaciones vía shell o externas no desaparecen porque el visor de eventos no las capture.

Los datos desconocidos se muestran como desconocidos, distintos de vacíos. Fallar al renderizar, medir coste o guardar una tarjeta no cambia por sí solo el permiso para trabajar.

### Encargo, acciones y procesos

La paleta usa un catálogo compartido y filtra por comandos disponibles en cada host. Preparar una acción con inferencia o argumentos no la envía. Pi usa Alt+K configurable; Claude conserva su panel/foco nativo.

Los procesos de Pi se ejecutan con su backend de bash, con log y plazo explícitos, resultado único y parada antes del relevo. Claude conserva sus tareas nativas. Los resúmenes por sesión viven fuera del paquete y no acreditan permisos, propiedad de archivos ni actividad actual. El Panel muestra hasta cien sesiones del proyecto.

La vista local del encargo cruza el documento de trabajo con comandos ejecutados y sus identidades antes/después. Las casillas acreditan implementación declarada, no verificación automática. El lienzo conserva alternativas y comentarios del proyecto, separando elección, implementación y aceptación visual. Contratos, límites y entradas en [guía](guia.md#encargo-y-evidencia).

### Documento de trabajo

Uno por encargo, solo cuando el trabajo no se puede retomar con la petición y `git diff` (varias sesiones, esperas externas, entregas que el usuario quiere aparte, requisitos que una compactación perdería); el número de archivos o tareas no lo decide. Vive en `docs/work/<fecha>-<nombre>.md` y queda en el repositorio como registro: al cerrarse se resume (resultado, comprobación final, pendiente y commit de cada tarea) y pasa a `docs/work/closed/`. Comparado con gentle-shell 5.0.0 el 23 de noviembre: se toma su orden y sus estados, sin Engram ni lista mantenida por el modelo, y se añade lo que a ellos les falta, el tope y el cierre resumido.

- **Orden fijo, lo estable arriba:** cabecera (`Estado`, `Rama`, `Autorización`, `Objetivo`, `Siguiente`), `## Pedidos` con las palabras del usuario y su sonda, `## Decisiones` vigentes, `## Tareas` en una línea cada una con la comprobación que la cerró, y `## Registro` al final con la petición literal, las correcciones fechadas y solo lo que los commits no dicen.
- **Estados:** `— espera: <qué>` para lo que depende de alguien fuera de la lista y `— descartada: <motivo>` para lo que el plan abandonó; ninguno es la tarea actual, y lo descartado no cuenta.
- **Elección del activo** (`work-core.ts`, probada contra `tests/fixtures/work-repo/`): el abierto cuya `Rama` es la actual, leída de `.git/HEAD` sin lanzar Git; si no, el `WORK.md` de la raíz de proyectos anteriores; si no, el único abierto que no espera. `N_EIN_WORK_DOC` manda sobre todo.
- **Leer menos:** el agente retoma leyendo hasta el registro; `nein_work status` y `n-ein-work status` dan esa parte con lo hecho reducido a su nombre y las comprobaciones en recuentos. En Pi, en cada commit entre tareas solo queda la última lectura del documento. El relevo lleva las tres últimas entradas del registro. Por encima de 25 KB el TODO pide compactar.
- **Quién más lo lee:** p_reviewer toma como especificación el documento de `docs/work/` que cambian los commits revisados, también si ya está cerrado; el relevo de Claude a Pi y la vista Estado del launcher usan la misma elección.

### TODO

Conserva el aspecto del de Ein, sin fondo propio: debajo del editor, una cabecera con el título del encargo a la izquierda y su avance a la derecha, y debajo lo último hecho (`✓`), la tarea actual (`▸`, en amarillo) y las siguientes, cada fila abierta por `▏` y su id. Lo que no cabe se cuenta en una nota final («2 más · abierta antes: T5»). Se dibuja al ancho real de la terminal y recorta con `…`; por debajo de 32 columnas queda una línea compacta. Se refresca tras cada herramienta, no solo al final de la respuesta. Cambia su fuente: proyecta el checklist del documento de trabajo activo en lugar del `tasks.md` de OpenSpec.

La tarea actual es la primera abierta tras la última hecha; si no queda ninguna después, la primera abierta. Así una tarea del propietario que sigue abierta arriba (una puesta en servicio, una prueba de dos semanas) no detiene el TODO: se señala aparte. Cada tarea se nombra por su id y su título; el detalle tras « — » y lo bloqueado quedan en el documento. Pi, Claude, el banner y el launcher usan la misma regla.

Es una **vista, no una fuente de verdad**: marcar o añadir una tarea escribe en el documento. Sin documento de trabajo no hay TODO; el trabajo pequeño no crea uno para llenar el widget. Con varios documentos abiertos se muestra el de la rama actual; lo que espera a alguien sale en la nota final («en espera: T5»). En Claude, el bloque va en la franja sobre el prompt y la barra de estado lleva la línea compacta. El launcher muestra el mismo checklist en su vista Estado, y Claude, Codex u OpenCode lo leen como casillas markdown sin nada especial.

## Voz y estilo

### Voz

Se conservan las reglas de Ein ([Output en AGENTS.md](archive/ein-workspace/runtime/AGENTS.md), «Identity & voice» y «Samu Output Format» del [orquestador de main](archive/ein-main/runtime/assets/orchestrator.md)):

- Empezar por el objetivo y el efecto en lenguaje cotidiano; después, el mecanismo real paso a paso, definiendo cada término técnico en su primer uso y con un ejemplo pequeño si la idea es abstracta.
- El peso de la respuesta acompaña al peso del cambio. Lo trivial se despacha en una línea.
- El formato completo `// 000 RESUMEN` … `// 006 SIGUIENTE PASO` es para cambios complejos; cuando se usa, `// 002 CÓMO FUNCIONA` es el núcleo. Anti-patrón: informar de «endpoint añadido» sin explicar el mecanismo.
- Español por defecto, directo, sin emojis ni relleno; idioma de artefactos configurable.

Nuevo: **no enseñar lo que Samu ya domina.** El archivo de persona incluye una lista corta y editable de temas conocidos (Git, PRs, ramas, commits, Bun…). Para esas rutinas basta el resultado y su identificador o enlace. La regla de main «explica la jerga en su primer uso, aunque la haya usado el usuario» se matiza: salvo los términos de esa lista. Enseñar se reserva para mecanismos nuevos o que no son evidentes.

La voz vive en un único archivo que llega a todos los runtimes a través de `AGENTS.md`.

### Estilo

El contrato visual es [STYLE.md de Ein](archive/ein-workspace/runtime/docs/STYLE.md), trasladado tal cual:

- Paleta de cuatro colores con fuente única en `brand.json` (Carbon, Concrete, Structure, Yellow) y escala de grises de cuerpo.
- Un solo acento por pantalla; la jerarquía la hacen el aire y el apagado, no los recuadros.
- `// NNN  TÍTULO`, `▏`, `▸`, `·`, `✓`; minúsculas en el texto corrido; `NO_COLOR` y salida sin TTY monocromas.
- Markdown publicado con `## // NNN.`; commits en Conventional Commits sin atribución a IA.
- En las respuestas, un título de sección sin sus `##` (`// 001 Qué cambia`) se pinta igual que con ellos, en Pi y en `nein tui`.
- README como portada, con la gramática de los README del usuario (cabecera `./NOMBRE.sh`, chips amarillo sobre negro, `## // 00_ SECCIÓN`, pie firmado): la recoge la skill `readme`, y el detalle va a `docs/`.

El contrato pide diseño plano y **movimiento con motivo**: se anima lo que cambia de estado y el trabajo en curso, nunca por adorno. Revisado el 15 de diciembre para `nein tui` ([decisión](01-decisiones.md#pulido-de-nein-tui-por-tramos-15-de-diciembre)); antes pedía una sola aparición animada y ningún bucle, y eso sigue valiendo para el launcher, el instalador y el banner de Pi. Las reglas:

- Una transición dura menos de medio segundo y ocurre una vez: la marca que se asienta al abrir, un recibo que termina, un medidor que avanza. Lo único que se mueve mientras dura es el indicador de trabajo.
- Presupuesto: 40 celdas por fotograma como mucho y 12 fotogramas por segundo. Por SSH no cuesta componer el fotograma (0,22 ms) sino las celdas que cambian. La apertura de la marca es la excepción medida: dura 2,2 s y se ve una vez por sesión.
- Sin desplazamiento suave, fundidos de pantalla ni degradados: repintan la pantalla entera.
- Tres niveles, que elige `/movimiento` y se guardan por canal en `tui.json`: **completo** (por defecto), **calmado** (la pala gira despacio y lo demás es instantáneo) y **apagado** (solo corre el contador de segundos). En cualquiera de ellos el estado se lee igual: el movimiento nunca es lo único que lo dice.

**Banda del encargo** (15 de diciembre): en `nein tui`, lo que escribe el usuario va sobre el tono de las palas (`#161616`). Es la segunda excepción a «sin fondos de tarjeta» y la única fuera de la marca: señala dónde empieza cada turno, y ningún otro bloque lleva fondo para que siga siendo reconocible.

**Marca 004 Panel** (elegida el 1 de octubre entre [seis propuestas](https://claude.ai/artifact/WJrNM4HQfxjxYGSA1nmL6x)): un tablero de estación cuyas palas giran hasta asentarse en `n_ein`, de izquierda a derecha, en 2,2 s; el amarillo es solo la pala del `_`. Es la excepción aceptada a «sin fondos de tarjeta» de STYLE: las palas llevan dos tonos (`#1A1A1A`/`#141414`), solo dentro de la marca. Tamaño grande (39 × 6 celdas, letras en medios bloques) en la portada del launcher y en la cabecera de Pi; pequeño (19 × 3) en el instalador; una pala girando como indicador de trabajo. Go (`go/internal/brand`) y TypeScript (`pi-package/extensions/brand.ts`) la dibujan por separado y sus tests comparan el fotograma final con `tests/fixtures/panel-final.txt`.

**Banner de Pi.** Como el de Ein: la marca abre la sesión y debajo entra en cascada el estado, ordenado por volatilidad (rama y cambios, índice, tarea de `WORK.md`, modelos) y una invitación a contar qué se necesita, con el acceso al selector como ajuste avanzado. El lanzador activa `quietStartup` en el hogar aislado si Samu no lo fijó, para que el listado de recursos de Pi no empuje la marca fuera de pantalla; por debajo de 36 filas el Panel cede al wordmark y el estado pierde los respiros. `PI_SKIP_VERSION_CHECK` evita el aviso de `pi update`: la versión de Pi la fija n_ein.

**`/nein:models`.** Panel superpuesto con la tabla de roles, como el de Ein: enter busca modelo en el catálogo, `e` cicla el esfuerzo, `r` vuelve al paquete, `•` marca lo pendiente y nada se escribe hasta guardar. El título lleva el perfil activo (`p` cambia, `g` guarda como, `n` renombra, `x` borra). Claude es una fila de solo esfuerzo. Sin TTY o con `NO_COLOR` se pinta el último fotograma en monocromo.

### Comentarios de código y logs

Son un requisito de legibilidad y de identidad solicitado por Samu. Se conservan las fuentes originales [comment-style](archive/ein-workspace/runtime/skills/local/comment-style/SKILL.md) y [logging-style](archive/ein-workspace/runtime/skills/local/logging-style/SKILL.md). La primera no incluye Go y la segunda se centra en JS/TS: se adaptan sus convenciones, sin presentar los originales como si ya cubrieran todos los lenguajes.

**Comentarios para orientarse y comprender.** En archivos no triviales, una cabecera breve explica la responsabilidad y las secciones ayudan a localizar el flujo. En funciones o pasos complejos, explicar qué papel cumplen, las decisiones, reglas de negocio y trampas que no se deducen fácilmente. Conservar la firma visual de Samu:

```ts
// =============================================================================
// [FLOW] REANUDAR TRABAJO
// Recupera el pendiente y contrasta las comprobaciones con los archivos actuales.
// =============================================================================

// BLINDAJE -> Una edición posterior invalida la comprobación anterior.
```

Etiquetas cuando ayuden a navegar, con dos papeles. De navegación, en cabeceras y secciones: `[CORE]`, `[FLOW]`, `[AUTH]`, `[DATA]`, `[API]`, `[DB]`, `[CACHE]`, `[UI]` y `[LAYOUT]`. De estado, sobre una línea o bloque y localizables con una búsqueda: `[NOTE]`, `[TODO]`, `[FIX]`, `[HACK]` y `[DEPRECATED]`. La lista sugiere; una etiqueta propia que oriente vale igual.

Notas cortas con motivo en mayúsculas y `->` para causa/efecto. El motivo nombra el tipo de decisión, para reconocerlo antes de leer la frase. Desde el 22 de diciembre el vocabulario son ocho palabras sin solapes (del original, `HARD STOP` entra en `CORTE` y `NOISE KILL` en `RUIDO`):

| Palabra | Decisión que marca |
|---|---|
| `BLINDAJE` | Defensa ante algo que falla fuera: fallback, entrada rara, una carrera |
| `GUARD` | Condición de permiso, visibilidad o flujo |
| `CORTE` | Salida temprana o parada |
| `FAIL CLOSED` | Ante la duda, se rechaza |
| `RUIDO` | Dedupe, debounce, descartar lo que sobra |
| `FORGE` | Normalización o transformación |
| `BUNKER` | Zona estable que no se toca sin motivo |
| `FRICTION CUT` | Atajo que ahorra un paso al usuario o al desarrollador |

Se elige la palabra más específica y `BLINDAJE` solo cuando ninguna otra encaja: con una lista sin definiciones, todas las notas acababan en `BLINDAJE` y el motivo dejaba de informar. Como máximo un acento por bloque lógico; una nota que no encaja en ninguna palabra se escribe sin ella. El «dog tag» de Vue del original no se conserva: la misma cabecera sirve en todos los lenguajes. Sin emojis ni relleno. Nombres claros y explicaciones útiles: no comentar cada línea obvia, ni añadir una cabecera a un archivo trivial solo para decorarlo. El objetivo es que Samu entienda qué hace cada parte relevante y por qué está así.

Aplicar a código propio nuevo y bloques tocados; conservar el idioma coherente del archivo y las convenciones explícitas del proyecto. No reescribir archivos ajenos al encargo para imponer la marca, ni tocar vendor/generados por estilo. En Go, mantener comentarios de documentación y directivas en su forma válida; las cabeceras y etiquetas acompañan esa documentación, no la sustituyen. La adaptación no altera anotaciones con significado para compiladores o herramientas.

**Logs para seguir lo que ocurre.** Un evento por registro, con contexto útil y la gramática original:

```text
[TAG] SEP ACCION :: clave: valor | clave: valor

[DATA] >> COPY_START :: week_id: wk_42
[DATA] ++ COPIED :: activities: 12 | duration_ms: 34
[ERR] :: COPY_FAIL :: reason: invalid_date | attempt: 1
```

Tag de hasta 6 caracteres y acción de hasta 16, ambos en mayúsculas. `::` evento general, `>>` inicio y `++` éxito; el `->` del original se retira de los logs, donde no se usaba y se confundía con la flecha de los comentarios. Alinear columnas cuando resulte sencillo. Registrar decisiones, fallos, operaciones relevantes o lentas; evitar lecturas triviales y ruido por iteración. Los errores aportan contexto diagnóstico sin secretos ni datos personales; usar identificadores seguros cuando proceda.

Integrar con el logger que ya tenga el proyecto y sus niveles. Mantener campos estructurados si los consume una herramienta, con esta presentación para lectura humana. Separar los logs técnicos de la voz de la interfaz y del resumen al usuario. No imprimirlos en el stdout reservado a JSON/RPC ni mezclarlos con el renderizado de la TUI: usar el canal del logger, fichero o stderr que corresponda al entorno. Los logs se añaden cuando hay eventos útiles, no para llenar una cuota.

**Adopción sin otra ceremonia.** Adaptar las dos skills una vez y referenciarlas desde el catálogo compartido. La revisión comprueba claridad y alcance del diff; los tests de comentarios no comparan frases exactas. Para logs, comprobar lo mecánico cuando exista un emisor: nivel/formato, campos, redacción de datos y separación de canales. Una corrección de estilo se hace en el mismo cambio, sin nuevas fases ni rondas de aprobación.

## CodeGraph obligatorio

La consulta de Pi incluye fuente de tres archivos por defecto, ampliable con `maxFiles` para una pregunta transversal. La respuesta conserva referencias a símbolos omitidos; no se vuelve a leer la fuente ya devuelta. Si excede el límite de salida, se conserva íntegra en un temporal privado y se ofrece su ruta para leer solo el tramo pendiente. Si falla sync, se avisa de relaciones posiblemente desfasadas y se permite contrastarlas con archivos actuales. La lectura completa sigue disponible; no se retiran decisiones, instrucciones, errores o comprobaciones para lograr una cifra de tokens.


Las preguntas estructurales (cómo funciona algo, quién llama a qué, qué rompe un cambio) se resuelven con el índice de [CodeGraph](https://github.com/colbymchenry/codegraph) antes que con grep y lecturas sueltas. Una consulta devuelve el código literal de los símbolos, sus rutas de llamada y lo que depende de ellos: menos rondas y menos tokens, sobre todo para el trabajador barato.

- **Binario.** Release oficial por plataforma (lleva su propio Node), versión y SHA-256 en `runtime.json`, copia en `~/.n_ein/runtimes/codegraph/<versión>`. `n-ein-install runtime` y `setup` lo instalan; `doctor --runtime` lo exige. El codegraph del sistema y `~/.codegraph` no se tocan.
- **Índice por proyecto.** `bin/n-ein-codegraph` corre al abrir Pi o Claude en un repositorio git: `init` si no hay `.codegraph/` e `index` si CodeGraph recomienda reindexar tras actualizarse. Con un índice ya hecho por ese mismo CodeGraph (lo anota en `.codegraph/n-ein-binary`) no hace nada y se abre 0,45 s antes: la herramienta de Pi sincroniza en cada consulta y, en Claude, lo hacen el servidor MCP al abrir y un `sync` en segundo plano para el hook. Crear y reindexar sí se esperan, porque el servidor no abre un proyecto a medio reindexar. El revisor, que lo llama sin `--open`, sincroniza siempre. Nunca indexa el hogar ni temporales. Si el proyecto no ignora ya `.codegraph/`, lo añade una vez al exclude local de Git (compartido por sus worktrees), sin tocar `.gitignore`: el `.gitignore` interno que deja CodeGraph se colaba en los commits del trabajo. Los trabajadores hijos no repiten el paso. Un fallo da `[WARN] :: CODEGRAPH_SKIP` y el agente arranca igual.
- **Pi.** Sin MCP nativo, la extensión `codegraph.ts` registra `codegraph_explore`: sincroniza y explora en cada llamada, de modo que tras una edición responde el código actual. El trabajador la recibe también en modos de solo lectura.
- **Claude.** El lanzador pasa `--mcp-config` con `codegraph serve --mcp` y `--settings` con el hook `prompt-hook`, que adelanta contexto en cada petición. Viajan por argumentos: el `~/.claude` habitual no cambia.
- **Persona.** Una regla común: consultar el índice antes de grep/find/read en preguntas estructurales y decir cuándo no estaba disponible.
- `DO_NOT_TRACK=1` en todos los lanzamientos: sin telemetría y sin avisos de versión, porque la versión la fija n_ein.

El índice `.codegraph/` es el mismo que usa un codegraph global instalado aparte. Si ese global es de otra versión, conviene alinearlo para que no reindexen por turnos.

## Launcher e instalador

Se conservan como producto. Se portan sus **comportamientos** (como casos de aceptación) y se reescribe el código.

**Launcher.** Aplicación de terminal con las cinco vistas de Ein ([CLI de Ein](archive/ein-workspace/docs-site/src/content/docs/04-reference/cli.md)), alimentadas por lo nuevo:

| Vista | En Ein | En n_ein |
|---|---|---|
| Estado | proyecto, fase OpenSpec, verificación, git | proyecto, documento de trabajo y su checklist, git, última comprobación y si sigue vigente |
| Configuración | modo, TDD, Hypa, CodeGraph, persona | modelo y esfuerzo efectivos del principal y del trabajador; `/nein:models` en Pi los edita por canal, más el esfuerzo de Claude |
| Sesiones | recientes con la última petición | recientes de todos los runtimes declarados |
| Sistema | actualizaciones y diagnóstico | igual |
| Runtime | elegir Pi o Claude y lanzar | es la **portada**: marca, contexto, menú Pi (`p`), Claude Code (`c`), n_ein-tui (`t`), revisor, sesiones (`s`) y estado (`e`), y al pie la versión instalada y su canal |

Se mantienen atajos (`tab`, `j/k`, `g/G`, `f` o `/`, `enter`, `q`), `--once`, `--project` y `--no-intro`; sin terminal interactiva pinta una vez y sale. Cada fila de las vistas declara su fuente. La portada sustituye a Runtime porque lo primero que se viene a hacer es abrir un agente; antes quedaba en la quinta pestaña y la pantalla inicial no tenía nada seleccionable. `--view runtime` sigue abriendo la portada.

**Instalador.** Binario separado del launcher, que no necesita Bun y sirve de vía de reparación cuando el launcher está roto. Verbos `install`, `update`, `doctor`, `restore`, `uninstall`, más `runtime` y `activate`; `setup` los encadena con la superficie del diseño (marca pequeña, `// 000  INSTALAR`, un paso por línea con su pala viva y `✓`), escribiendo solo hacia delante como el progreso de Ein. Se conservan estos comportamientos:

- backup antes de tocar un árbol existente;
- `--dry-run` enseña el plan sin mutar nada;
- el canal elegido solo se guarda tras un update correcto;
- `uninstall` conserva auth, secrets y sesiones;
- nunca toca las instalaciones normales de Pi, Claude, Codex u OpenCode.

Para un hotfix entre releases de preview, construir un candidato desde un commit limpio y pasarle los checks; `update` hace backup y sustitución atómica, `doctor` comprueba la nueva instalación y `restore` recupera la anterior. El identificador `+hotfix.<commit>` distingue el código instalado del tag público sin alterar ese tag. Los datos del canal, incluido `models.json`, permanecen fuera del árbol sustituido.

Las versiones que solo suben runtimes las publica el [vigía](05-despliegue.md#runtimes-al-día). `setup` revierte sola una actualización que no pasa `doctor` y, tras una correcta, limpia los runtimes sin uso y los backups antiguos.

Cambio respecto a Ein: los paquetes del runtime aislado se instalan con **versión fijada**, no con `@latest`.

### Frontera entre lenguajes

```text
Go  (fuera del agente)   instalador
TS  (Bun y Pi)           launcher (`nein`), sesión (`nein tui`), revisor (`nein previewer`), extensiones de Pi
archivos neutros         brand.json · documento de trabajo · resumen de relevo · runtimes.toml · configuración
JSON por proceso         `n-ein-previewer status` para el Panel
```

El instalador comparte con el resto archivos (`brand.json`, `runtime.json`, el manifiesto) y pregunta a los demás por sus órdenes (`doctor` llama a `n-ein --once`, a `n-ein-previewer check` y a `n-ein-dev`).

Por qué el instalador está en Go, con datos medidos el 29 de septiembre de 2026, cuando también lo estaba el launcher:

- El binario de Ein (Bun compilado + OpenTUI) ocupa 73 MB (`ein`) y 95 MB (`ein-install`), unos 120 MB en Linux; el de gentle-ai (Go + Bubble Tea), 16 MB.
- En arranque en caliente la diferencia es de décimas (0,05–0,18 s frente a ~0,00–0,04 s). La mejora que se percibe viene sobre todo del diseño y de lo maduro que es el ecosistema, no de la velocidad.
- Bubble Tea, Lip Gloss, Bubbles, Huh y Harmonica son maduros y muy documentados; OpenTUI va por la 0.5 y su API todavía cambia.
- Un solo binario pequeño, compilación cruzada trivial y distribución sencilla encajan con un instalador transaccional.

Coste asumido mientras dure: dos lenguajes. Samu trabaja a diario en TS/Vue; cuando aparezca algo propio de Go, la voz docente lo explica la primera vez.

El launcher vive en `launcher/src`. Lo que se ve sale de `state.ts` (proyecto, paquete y canal) y `update.ts` (versiones publicadas); `launcher.ts` es el estado de la pantalla y `screen.ts`, su pintura, sin terminal ni red. `terminal.ts` es propia y no la de Pi: el launcher tiene que abrir aunque Pi falte, porque es desde donde se vuelve atrás. Lo que se elige sustituye al proceso (`execve`), así que la terminal, las señales y el código de salida son los de lo que se abrió. `worker.ts` ejecuta los trabajadores del equipo con el árbol bloqueado por un descriptor que heredan sus hijos. Viaja compilado con `bun compile --no-compile-runtime`: el programa solo lo abre el Bun que lo compiló, así que `scripts/compile-launcher.sh` usa el que fija `runtime.json`, el nombre del fichero lleva esa versión y `bin/n-ein` corre el código, que va en el paquete, con cualquier otro.

La interfaz de sesión vive en `session/src`, corre con Bun sin compilar y lleva Pi dentro por su SDK. `bin/n-ein-dev` la abre con `N_EIN_SESSION_APP=nein` nada más empezar y sigue preparando Pi; al acabar le deja los argumentos y el entorno que le daría a Pi (`boot.ts`), así que la pantalla no espera. Lo que prepara Pi no hereda la terminal: un `bun` auxiliar la devolvería a modo normal al salir. El estado (`session.ts`) y la pintura son funciones puras que no tocan ni Pi ni la terminal: el motor llega por `engine.ts` (Pi en `pi-engine.ts`, la demo o el de las pruebas) y la terminal por `display.ts`. Solo `pi.ts` y `kit.ts` importan Pi, incluidas las piezas que el paquete no exporta, y `scripts/typecheck-agents.ts` los comprueba contra la versión fijada. Cada pantalla se compara celda a celda con las guardadas ([pruebas](04-pruebas.md#interfaz-de-sesión)). Un `/handoff` lo entrega `bin/n-ein-dev` a Claude en la misma terminal cuando la interfaz ya ha salido, y `doctor --runtime` abre Pi con `--check`, igual que la interfaz pero sin terminal.

La TUI del revisor vive en `previewer/src/tui` y usa la terminal, los colores y el texto de `session/src`. `bin/n-ein-previewer open` la abre y el launcher solo le pasa la orden. El estado (`review.ts`) y la pintura (`page.ts`, `screen.ts`) no tocan ni el almacén ni la terminal; `data.ts` lee y guarda en SQLite en el mismo proceso, y `herdr.ts`, `origin.ts` y `apply.ts` son lo que sale a Herdr y a la sesión de origen ([pruebas](04-pruebas.md#revisor)).

Desde el 23 de diciembre el destino es un solo lenguaje, TypeScript con Bun, [por fases](01-decisiones.md#de-go-a-typescript-por-fases-23-de-diciembre). En Go solo queda el instalador. Medidas y prototipo en la [investigación](investigacion/2026-12-21-bun-compile-y-tui-en-typescript.md).

## Reutilización técnica

Estudiar `model-config`, descubrimiento de skills, identidad Git y evaluación de Ein. Portar solo las dependencias necesarias. En Gentle Shell, usar los contratos y tests como referencia antes de trasladar `agents-runner` entero: está conectado a más subsistemas. Mapa de piezas de Ein que se conservan: [investigación](07-investigacion.md#ein-piezas-que-se-conservan).

El runner se elige con la primera prueba real, entre candidatos concretos y con un contrato común ([pendientes](08-pendientes.md#runner-de-trabajadores)). No desarrollar dos runners productivos por anticipación.
