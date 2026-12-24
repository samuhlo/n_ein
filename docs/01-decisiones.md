# Visión y decisiones

## Producto

n_ein ayuda a Samu a terminar cambios correctos, revisables y explicados con poco esfuerzo de supervisión. Es una herramienta personal que puede compartirse, no una plataforma genérica para todos los equipos.

La fuerza debe estar en elegir el trabajo adecuado, dar contexto suficiente, ejecutar y comprobar. La complejidad solo se incorpora cuando evita un fallo o mejora un resultado observado.

## Decisión vigente: consolidar el agente único (7 de octubre)

Tras el banco de coordinación, Samu confirmó cerrar el experimento y mantener un agente y un modelo por encargo en el recorrido ordinario. Autorizó implementar las mejoras de calidad, contexto, intent/correcciones y selector, comprobarlas en encargos reales y preparar una preview. El equipo quedó fuera del recorrido y [salió del producto el 24 de diciembre](#el-equipo-de-agentes-sale-del-producto-24-de-diciembre).

Se conservan las mejoras de comprobación de consumidores y mensajes de error. La continuidad ordinaria Pi↔Claude ya tiene evidencia.

Las secciones cronológicas siguientes registran cómo se llegó aquí. Las propuestas antiguas de roles baratos, modelo local o paralelismo ordinario no son instrucciones vigentes.

## Incorporación autorizada el 30 de octubre

Tras la auditoría de Gentle Shell, Samu pide planificar e incorporar las mejoras propuestas en una rama nueva, con commits y PR explicativa. Autoriza implementación, pruebas y push de esa rama; revisará antes de sacar versión. Se añaden paleta, procesos en segundo plano, resúmenes de sesión, vista de peticiones/evidencia y diseño con feedback. Se comparan las hipótesis de foco del revisor y delegación por contexto antes de promoverlas. El recorrido ordinario mantiene un agente y un modelo. Tras integrar la PR #22, Samu pide «Saca nueva version»: autoriza preparar e integrar la versión, crear su tag y publicar la preview. La instalación personal sigue fuera de alcance. Detalle y aceptación en [plan](13-experiencia.md).

## Acordado explícitamente

El 21 de octubre Samu aclaró que debe poder abrir varias sesiones de Claude o Pi en el mismo proyecto, aunque otra siga abierta o suspendida en una terminal distinta. Se retira la exclusión general por árbol del launcher. El criterio de un agente por encargo se aplica a cada conversación; el relevo sigue esperando a su propio origen y sus herramientas, y el equipo experimental conserva la propiedad de sus trabajadores.

| Decisión | Consecuencia |
|---|---|
| Crear proyecto independiente `n_ein` | El plan anterior de refactorizar Ein in situ deja de gobernar la ejecución. |
| Conservar Ein como legado | Preservar historia, evaluaciones y fuentes; no resetear su árbol ni migrarlo masivamente. |
| Integrar lo mejor de Matt, Gentle Shell y Ein | Selección y adaptación; no suma de todas sus obligaciones. |
| Priorizar coste económico sin microdelegación absurda | Contar preparación, revisión, integración y rescates; permitir ejecución directa. |
| Empezar con baratos alojados | La primera versión útil no depende del servidor local. |
| Qwen3.8-27B en 24 GB como objetivo posterior | Ensayar cuantización y contexto; no prometer el resultado del paper con otra precisión. |
| Mejorar pruebas, limpieza y despliegue | Verificar comportamiento completo y artefactos instalados; aislamiento de canales. |

### Añadido el 29 de septiembre de 2026

Samu pidió explícitamente conservar de Ein lo que ve y usa a diario, con la complejidad interna nueva. n_ein es **el mismo Ein por fuera y más simple por dentro**, no un Ein recortado.

| Decisión | Consecuencia |
|---|---|
| Conservar el launcher con todas sus funciones | Vistas de estado, configuración, sesiones, sistema y runtime, alimentadas por el documento de trabajo, Git y la configuración nueva en lugar de SDD/OpenSpec. Ver [diseño](02-diseno.md#launcher-e-instalador). |
| Conservar el instalador | install, update con canales, doctor, restore y uninstall que conserva auth, secrets y sesiones; backup antes de tocar y `--dry-run` sin mutar. |
| Launcher e instalador en **Go**; extensiones de Pi en **TypeScript** | Go vive fuera del agente; lo que corre dentro de Pi sigue en TS. Los dos lados solo se comunican por archivos neutros. Ver [frontera](02-diseno.md#frontera-entre-lenguajes). |
| Conservar la identidad visual | Títulos `// NNN`, paleta de cuatro colores, un acento por pantalla y gramática de terminal de Ein ([STYLE.md](archive/ein-workspace/runtime/docs/STYLE.md)). |
| Conservar la voz docente y el tono humano | Fácil de entender y que enseñe algo cuando aporte; **las rutinas que Samu ya domina no se explican** (crear una PR, un commit, una rama). |
| Conservar el estilo personal de comentarios y logs | Recuperar `comment-style` y `logging-style`: código fácil de recorrer y entender, decisiones explicadas y eventos de consola reconocibles. Aplicarlo en n_ein y en el código que produzca para los proyectos de Samu; adaptar a Go y a las convenciones del proyecto. Ver [contrato](02-diseno.md#comentarios-de-código-y-logs). |
| Usar GPT-6 Sol high para pensar y GPT-6 Luna high para ejecutar, mediante suscripción | Fijar la selección de modelo; no heredar el proveedor por defecto de Pi. Comprobar el acceso de la instalación aislada antes de declarar una sesión real. |
| `intent` como capacidad central desde la primera versión | Adaptar `grill-me`/`grilling` y el canal de intención de Ein para definir encargos y decisiones abiertas. Activación explícita o propuesta aceptada; rondas con recomendaciones; hechos investigados por el agente. El acuerdo alimenta el documento de trabajo cuando haga falta, sin OpenSpec ni expediente paralelo. Ver [contrato](02-diseno.md#intent-definir-juntos-el-encargo). |
| Conservar el TODO, adaptado | Vista del checklist del documento de trabajo, no otra fuente de verdad. |
| Continuidad entre agentes como requisito central | Pi↔Claude como primer relevo probado. Facilitar Codex u OpenCode mediante adaptadores pequeños: configuración cuando baste y código mínimo cuando haga falta, con pruebas de aislamiento y continuidad. No crear otro supervisor por anticipación. |

La facilidad de añadir agentes es el objetivo acordado. Que cada integración pueda resolverse solo con una entrada declarativa era una hipótesis de diseño; la revisión posterior la deja pendiente de demostrar con cada runtime. Un relevo requiere que las escrituras del origen y sus hijos hayan terminado o se hayan detenido antes de habilitarlas en destino.

Samu aplazó expresamente el ensayo de Qwen local hasta disponer de la máquina con 24 GB. La prioridad actual sigue en el producto con modelos alojados; no hay que descargar pesos ni preparar un servidor mientras tanto.

El 1 de octubre pidió recuperar un selector de modelos por rol como el de Ein: principal y cada trabajador que exista, con esfuerzo configurable. Los valores Sol/Luna high siguen siendo los predeterminados, no una limitación del selector. La configuración personal vive fuera del paquete para sobrevivir a las actualizaciones.

También pidió hotfixes para evitar una nueva alpha por cada arreglo. El mecanismo local aplica un commit limpio y verificado al canal preview mediante el mismo paquete e instalador transaccional; marca versión `+hotfix.<commit>` y usa el restore existente. Después aclaró que quiere **también una release desde una rama**. Esa vía parte del tag publicado, lleva solo el arreglo, verifica su procedencia y publica una prerelease `.hotfix.N` independiente; el trabajo ordinario no hereda las fases SDD ni requiere rama `dev`.

Ese mismo día pidió arrancar con `nein` y que Pi y n_ein quedaran dentro del hogar de n_ein, como en Ein: originales separados de las modificaciones y sitio previsto para futuros runtimes como Codex. El hogar es `~/.n_ein`, no el checkout, para que las actualizaciones no dependan del código fuente. Pi se instala versionado en `runtimes/pi/<versión>`, el código en `installations/<canal>` y credenciales y sesiones siguen en `<canal>/`. El único cambio fuera del hogar es el enlace `nein` en `~/.local/bin`; el Pi global y Ein legado no se tocan.

También eligió la marca **004 Panel** para launcher e instalador y pidió conservar el resto de estilos de Ein. La portada del launcher pasa a ser el menú de runtimes. [Diseño](02-diseno.md#estilo).

Después pidió que **CodeGraph sea obligatorio**, no opcional como en Ein: instalado por n_ein, iniciado y al día en cada proyecto y usado por los agentes. Se fija como Pi, con versión y SHA-256 en `runtime.json`. El lanzador crea o sincroniza el índice al abrir Pi o Claude, Pi lo consulta con la herramienta `codegraph_explore` (también el trabajador) y Claude con el MCP y el hook de prompt de su hogar aislado. Un fallo del índice avisa y no impide trabajar. [Diseño](02-diseno.md#codegraph-obligatorio).

Sobre la paridad con Claude decidió: **sin delegación en Luna y sin selector de modelo**; Claude usa el modelo de Claude Code (hoy Opus 5.5). Sí lleva el TODO, en su barra de estado, y su **esfuerzo** se fija en `/nein:models` y llega como `--effort`; sin ajuste decide Claude Code.

También precisó que n_ein es **un producto que cualquiera pueda usar**, aunque sea principalmente para él: lo que se instala (persona, skills, lanzadores) habla del usuario, nunca de Samu; `tests/skills.ts` lo comprueba. Y que las skills sigan de verdad la manera de trabajar de Matt Pocock: `intent` recupera la redacción de `grilling` (entrevista implacable, árbol de decisiones, rondas sobre la frontera, cada pregunta numerada con su recomendación, hechos a cargo del agente) con las adaptaciones ya acordadas, y las skills que solo se lanzan a mano llevan `disable-model-invocation`.

El 2 de octubre pidió que n_ein sea de verdad **una mezcla de Matt y Gentle Shell**: el método en skills pequeñas de Matt y el flujo de trabajo de Gentle. Decisiones de esa ronda: **commit por tarea** en una rama de trabajo cuando el encargo está autorizado, sin push, merge ni PR sin pedirlo; **`WORK.md`** como única fuente de especificación y tareas, por ser lo que menos tokens gasta (sin gestor de incidencias ni memoria Engram); **idioma elegible en el launcher** en dos ejes, conversación y artefactos, como en Ein; y el orden **método y flujo primero**, después una prueba en un proyecto real y solo entonces roles y revisión. [Diseño](02-diseno.md#recorrido-ordinario).

Ese mismo día pidió **un producto más personal y no una copia**: tres roles con nombre propio y modelo asignable (`nein-scout`, `nein-worker`, `nein-reviewer`; por defecto Luna low, Luna high y Sol medium), sin volver a los agentes por fase de Ein; skills y flujo reescritos como propios, sin referencias a Gentle ni a Matt fuera de `NOTICE.md`, con nombres de n_ein (`diagnose`, `review`, `design`, `glossary`, `agent-docs`, `spec`, `tasks`, `tell-again`, `comments`, `logs`, `to-pi`); y **todo lo que lee el agente en inglés**, con las respuestas y los artefactos en el idioma elegido.

El 5 de octubre, a la vista del [banco de modelos de trabajo](../evals/results/2026-10-05-modelos-de-trabajo.md), aprobó un **cambio de rumbo** ([detalle](09-rumbo.md)):
- **Se retira la delegación económica.** Delegar en un modelo más barato salió más caro y falló más; se elige **un modelo por encargo completo** según su riesgo y complejidad (Luna para lo mecánico, Sol high para datos, usuarios, permisos o contratos), de forma automática, visible y anulable.
- **Sin subagentes en el recorrido ordinario.**
- **La calidad del código y la facilidad de revisión pesan tanto como el coste:** ahorrar no justifica código que él daría por bueno sin serlo. Se conservan en línea las prácticas que el banco validó (TDD, alcance y documentación, `WORK.md` con commit por tarea), y el cierre dice dónde mirar y cómo comprobarlo.
- **El modelo local queda descartado.**
- **El agente hace también las pruebas** que sustentan cada paso.

### Flujo conversacional aprobado el 6 de octubre

Tras revisar `220e60e` y `7e18da8`, Samu pidió priorizar fluidez, ayuda para diseñar, modelo adecuado, fiabilidad y coste y tiempo razonables, sin memorizar comandos; autorizó implementar los seis recorridos propuestos con «Hazlo». La conversación es la entrada ordinaria: una petición explícita de ayuda para pensar o diseñar activa intent; una petición clara va directa; «hazlo» usa el acuerdo sin reconfirmaciones rutinarias; otro encargo permite elegir modelo de nuevo; continuar recupera lo pendiente; pedir otro runtime prepara el relevo. Los comandos quedan como atajos. Spec y tareas las usa el agente cuando el encargo autorizado las necesita. Las comprobaciones y el cierre se ajustan al cambio y reutilizan evidencia vigente. Confirmar diseño sigue sin autorizar implementación por sí solo.

### Paralelismo acordado el 6 de octubre — implementación experimental

Tras investigar Gentle Shell y las skills de Matt, Samu confirmó las recomendaciones con «Sí a las recomendaciones». El acuerdo amplía el diseño del 5 de octubre: permite paralelismo útil, manteniendo retirada la delegación automática por precio. El banco anterior no aisló el beneficio de dos frentes independientes en worktrees frente a ejecución secuencial.

- Una conversación con el coordinador, que puede programar y se responsabiliza de integrar y comprobar el resultado.
- Hasta dos trabajadores simultáneos inicialmente, generalistas con encargos concretos y modelos adecuados a su dificultad. No roles permanentes ni trabajadores baratos obligatorios.
- El agente decide cuándo paralelizar dentro del encargo ya autorizado, comunica brevemente el reparto y admite «hazlo con uno». No pide aprobación rutinaria para repartir; las decisiones de producto y ampliaciones de alcance conservan su autorización propia.
- Separar por dependencias reales: front/back cuando haya un contrato suficiente, o funcionalidades completas cuando permitan avanzar con más independencia.
- Un escritor por worktree, responsable de contratos compartidos y comprobación del resultado integrado. También coordinar recursos externos compartidos por las pruebas.
- Al cerrar, detener los trabajadores y conservar su avance; al volver, reconciliar tareas y Git y continuar aunque haga falta otro agente. Antes de sustituir o relevar, comprobar que el origen y sus hijos han dejado de escribir.
- `WORK.md` sigue siendo la guía común, actualizada por el coordinador. Estado técnico de ejecuciones asociado, sin otra lista de tareas competidora.
- Comprobar la propuesta frente a ejecución secuencial por calidad, tiempo hasta la entrega integrada, consumo total, correcciones y recuperación tras interrupción. No prometer ahorro de tokens ni aceleración sin evidencia.

Queda fuera del primer alcance trabajar con la aplicación cerrada. Esta conversación confirma diseño, no solicita todavía su implementación ni cambia el runtime instalado. El acuerdo y los criterios del siguiente tramo están en `WORK.md`.

Después de ese acuerdo Samu autorizó investigar, probar e implementar si los resultados compensan, y pidió preparar primero un plan de incorporación. El [plan técnico](10-paralelismo.md) conserva esa autorización condicional: elegir una integración acotada sobre Pi mediante un ensayo de ciclo de vida, medir utilidad antes de activar la experiencia completa y probar el paquete antes de actualizar la preview. Sus umbrales numéricos son propuestas del piloto, no preferencias ya confirmadas. Este corte es de documentación; el runtime continúa sin trabajadores.

Implementación posterior autorizada con «manos a la obra, implementa todo… y ve haciendo commits». El código experimental y sus controles están implementados y comprobados; el [piloto](../evals/results/2026-10-06-paralelismo.md) no alcanza el beneficio de tiempo propuesto, por lo que no se activa en la preview personal. El objetivo de elección automática se conserva como diseño, pendiente de evidencia favorable; no se sustituye por una promesa de ahorro. El retorno con Claude real está pendiente de cuota, con parada y transporte comprobados mediante procesos controlados.

Fuentes inspeccionadas: [Gentle Shell, procesos, historial y continuación](https://github.com/Gentleman-Programming/gentle-shell/blob/69c9b5ae265a60ffaf1dc9e0efc1afdac966f300/docs/gentle-shell.md), [Matt, tareas paralelas e integración](https://github.com/mattpocock/skills/blob/6fd947921b935b7e1e69293a200400f0fdd5c15f/skills/engineering/implement-spec/SKILL.md), [Matt, entregas completas y dependencias](https://github.com/mattpocock/skills/blob/6fd947921b935b7e1e69293a200400f0fdd5c15f/skills/engineering/to-tickets/SKILL.md). Gentle conserva historial y permite continuar tareas, pero cerrar Pi detiene hijos activos; no se interpreta el historial como prueba de proceso vivo. La [documentación de equipos de Claude](https://code.claude.com/docs/en/agent-teams#limitations), consultada el 6 de octubre, también reconoce límites de reanudación. Se inspeccionaron fuentes; no se ejecutó un ensayo nuevo de estos sistemas.

### Vision acordada el 19 de octubre

Samu propuso un modo para exponer una idea, aclarar qué quiere y hasta dónde debe llegar antes del plan de ejecución, para proyectos nuevos y features, con wireframes y esquemas que eviten iterar por malentendidos. Precisó que no es un recorrido obligatorio sino algo que invoca él cuando no tiene clara la idea, y que ampliar `intent` lo ensuciaría. Decisiones: skill propia `vision`, de invocación manual; el agente puede sugerirla en una línea; el brief y los bocetos aceptados viven en `docs/design/<tema>.md` y `.html`; bocetos en HTML simple desde la primera versión, por legibilidad, con un coste adicional pequeño frente a ASCII. Confirmó el acuerdo y autorizó implementarlo y abrir una PR para su revisión. [Diseño](02-diseno.md#vision-dar-forma-a-una-idea).

### p_reviewer acordado el 20 de octubre

Samu propuso convertir su proyecto `lang-pr-review` (Python y LangGraph, hecho para aprender) en una herramienta de n_ein que, al terminar un trabajo, dé un enlace para revisarlo e interactúe con el agente. Decidió dejar `lang-pr-review` intacto como referencia y crear dentro de n_ein una herramienta nueva con personalidad propia: **p_reviewer**, invocada con `nein previewer`. Acuerdo cerrado con `intent` y confirmado; implementarlo requiere autorización aparte.

- Solo revisa trabajo de n_ein, sobre la rama local con SHA fijados; las PR de otras personas quedan fuera de alcance.
- Samu está en medio: valora cada hallazgo y solo lo que selecciona vuelve a n_ein, que lo recoge desde la conversación («aplica la revisión»). La web no escribe en el repositorio. Una segunda revisión indica qué quedó resuelto.
- El motor es el agente de n_ein sin interfaz, con CodeGraph. Puede ejecutar tests y sondas en un worktree aparte, sin commits. Un banco compara un revisor de la misma familia de modelo que el autor con otro de otra familia.
- Voz docente y lenguaje que entendería un niño, con recorrido guiado. Ayuda a Samu a explicar después qué se hizo.
- n_ein propone «¿Abro el revisor?» en una línea; nunca se lanza solo. La skill `review` no cambia.
- TypeScript con Bun y `bun:sqlite`, sin LangGraph: el ritmo lo marca Samu y n_ein ya aporta el bucle de agente.
- Dos tramos: revisor completo con banco mínimo y después afinado hasta umbrales de detección y falsas alarmas.

Detalle, criterios y tareas en `WORK.md`.

### p_reviewer: especificación, pendiente y comprobaciones del proyecto (2 de noviembre)

Tras usarlo en anaco-ob, Samu pidió que viera el `WORK.md` ignorado por git, que no presentara la rama como todo el trabajo, que no llamara pendiente a un skip esperado y que ejecutara las e2e documentadas. Decisiones:

- El motor lee el `WORK.md` del árbol de trabajo solo si no está en el head y el árbol está en lo revisado, y lo pasa como dato fechado en el prompt, nunca a la copia. Sin él, el informe dice «sin especificación».
- No hay canal aparte para el trabajo fuera del repositorio: `WORK.md` ya es la única guía del encargo y el de anaco-ob registraba el vault. El revisor nombra esas entregas como no revisadas.
- `gaps` es lo que el usuario aún debería comprobar, con motivo y comando; las omisiones que la suite declara esperadas van aparte.
- No se abre el sandbox para las e2e. En anaco-ob fallaban por `.venv`/driver ignorados y por escribir en `~/.mozilla`; reconstruyendo eso en la copia y con un `HOME` temporal pasaron dentro del sandbox. La guía enseña ese camino y las capturas se guardan con la revisión.

Evidencia y tareas en `WORK.md` de la rama `feat/revisor-contexto`.

### Opus piensa, GPT ejecuta (3 de noviembre)

Samu pidió el equilibrio que ve en Gentle Shell: Opus 5.5 high como cabeza pensante y los modelos de OpenAI para ejecutar, y de paso lo que mejorase n_ein. Con «Hazlo, con tus recomendaciones» autorizó el plan. Decisiones:

- **Por fase, no por delegación.** Opus entra como modelo de la clase `abierto` (intent, diseño, decisiones) y la transición `start_implementation` ya existente lleva la obra entera a Sol o Luna en la misma sesión. Sin subagentes ni orquestador: el banco del 5 de octubre y el de Gentle (T24, 4 oct: 3,12 frente a 1,59 USD; Luna hizo 3 de 5 soluciones defectuosas) dan pérdida al delegar la obra en un modelo más barato.
- **Opción, no valor por defecto**, hasta que el ensayo y 2-3 encargos reales lo confirmen.
- **Proveedor `pi-claude-bridge`** (MIT), como hace Gentle: lanza el Claude Code oficial con el Agent SDK y gasta la cuota de la suscripción. Si no supera el ensayo, la alternativa sin dependencia es pensar en `nein claude` y relevar con `to-pi`.
- **Entran también** medidores de cuota de las dos suscripciones en Pi, guarda de comandos destructivos y la regla de preservar el comportamiento que comparte el código tocado. Quedan fuera el aviso de tamaño de rama, los perfiles con pin por repositorio y la delegación por ratio de precio. Desde el 11 de diciembre la de Codex se lee también del evento `codex.rate_limits` del flujo: con Pi 1.7.0 Codex responde por WebSocket y esa respuesta no trae cabeceras (comprobado con un turno real).
- Un fallo o una cuota agotada del modelo pensante se informa con la salida (`[sol high]`, `/nein:models`); nunca se cambia de modelo en silencio.

Tras la aceptación en vivo con el puente instalado, Samu declinó el revisor y pidió «saca nueva versión»: autoriza preparar 0.6.0-alpha.1, integrarla en main con su PR, crear el tag y publicar la preview. La instalación personal sigue fuera de alcance.

Fuentes: [gentle-shell `2c06244`](https://github.com/Gentleman-Programming/gentle-shell/tree/2c06244), [delegar con motivo](https://github.com/Gentleman-Programming/gentle-shell/blob/2c06244/odd/tasks/delegate-for-reason.md), [pi-claude-bridge 0.9.3](https://www.npmjs.com/package/pi-claude-bridge/v/0.9.3). Estado y evidencia en `WORK.md` de la rama `feat/opus-piensa`.

### Runtimes al día desde el launcher (19 de noviembre)

Samu vio que Pi y Claude Code se quedaban atrás (Pi 1.0.2 frente a 1.5.2, Claude Code 2.1.302 frente a 2.1.311) y que usar un modelo nuevo exige subir esa base. Rechazó el aviso solo informativo: quiere que se compruebe si la actualización rompe algo y, si no, actualizar desde el launcher. Aprobó el plan con «hazlo» y «autorizo todo». Decisiones:

- **Una subida de runtimes es una versión normal de n_ein.** Reutiliza matriz, attestation y `u` en el launcher. Descartados: comprobar en la máquina del usuario (el paquete no lleva los tests) y conjuntos de runtimes aparte del paquete (otra vía de instalación).
- **El vigía (`runtimes.yml`) publica preview sin aprobación previa;** la puerta es pulsar `u`. La estable no se publica sola. Su PR a main lleva el mismo commit, y `release.yml` rechaza una release que baje runtimes ya publicados.
- **Selección:** cuarentena de 3 días; Pi y puente juntos según el peer del puente; Claude Code por su etiqueta `stable`, que ya va con retraso; CodeGraph con el SHA-256 que publica GitHub.
- **Grupos y memoria en issues:** si la matriz falla, cada grupo se prueba por separado, lo que rompe queda bloqueado en un issue `runtimes` y el resto se publica en otra vuelta. Cerrar el issue desbloquea esas versiones.
- **Puente revisado:** una versión del puente con llamadas de red nuevas espera a que Samu cierre su issue de revisión como completado; la revisión de 0.9.3 no se hereda.
- **En la máquina:** `doctor` arranca Pi con las extensiones de n_ein sin red, una actualización que no lo pasa se revierte sola, Sistema ofrece volver a la versión anterior y la limpieza conserva los runtimes de la instalación y de su backup más reciente.

La primera subida siguió la propia regla: Pi 1.5.2, puente 0.12.0, Claude Code 2.1.311 y CodeGraph 1.6.2; el puente 0.13.0 y CodeGraph 1.6.3 seguían en cuarentena. Detalle en [despliegue](05-despliegue.md#runtimes-al-día).

### TODO legible, modo de actividad y rama (21 de noviembre)

Samu vio que el TODO de Pi salía sin color ni recorte, que en Claude solo había una línea y que en Miolo se quedaba en T5 mientras el trabajo iba treinta tareas más abajo. Pidió además un modo que diga si el agente está «orchestrating», «coding» o «testing» y otro que marque la rama, «todo con el estilo nein», para «saber por donde va y que esta haciendo». Aprobó el plan con «hazlo», sin contestar a sus tres preguntas; valen las recomendaciones:

- **Tarea actual = la primera abierta tras la última hecha** (si no queda ninguna después, la primera abierta); las abiertas anteriores se señalan aparte. Sin marca nueva en el markdown: GitHub no la pintaría y obligaría al agente a escribirla. La misma regla en Pi, Claude, banner y launcher, este último en Go contra el fixture común.
- **Vuelve el bloque del TODO de Ein**: cabecera con el encargo y su avance, filas con `▏ ✓ ▸` e id, al ancho real. En Claude va en la franja sobre el prompt, plegable y cediendo ante las encuestas, porque debajo del prompt solo cabe la barra de estado y el panel lateral no se coloca solo en un portátil.
- **Modos en inglés y en minúscula**, también las palabras del spinner de Claude, que antes estaban en castellano: mezclar «pensando» con «coding» quedaba peor. El resto de la interfaz sigue en castellano. Un modo equivocado solo se ve; lo que no se reconoce dice `working`.
- **Un núcleo puro compartido** (`todo-core.ts`, `activity-core.ts`) en el plugin de Claude, que corre sin Node, como ya ocurría con la marca y los recibos.

### Un documento por encargo (23 de noviembre)

Samu vio que `WORK.md` «se llena de cosas, aunq esten completadas, y esto lo pasa entero a la IA una y otra vez». Medido en Miolo: 120 KB, unos 30 000 tokens, la mitad evidencia, y entre el 7 y el 29 % de lo que devolvían las herramientas en sus sesiones. Tras compararlo con gentle-shell 5.0.0 y con «un `WORK.md` y solo Git», eligió un documento por encargo: «Venga, vamos con B». Decisiones:

- **Solo hay documento si el trabajo no se retoma con la petición y `git diff`** (la prueba de gentle-shell, aceptada el mismo día). Sustituye a «dos entregas o más» del [rumbo](09-rumbo.md).
- **Uno por encargo en `docs/work/`, que queda como registro;** al cerrar se resume y pasa a `docs/work/closed/`. Elegido frente a solo Git por el trabajo en paralelo (dos ramas no chocan en el mismo archivo) y por llevar el registro de una app que se venderá.
- **Orden fijo con el registro al final, estados `espera` y `descartada`, tope de 25 KB y lectura hasta el registro.**
- **El activo se elige por la rama de su cabecera,** igual en Pi, Claude, el launcher, el relevo y p_reviewer; el `WORK.md` de la raíz de proyectos anteriores sigue valiendo.
- **Sin Engram, sin lista `todo` mantenida por el modelo y sin CLI de creación.**

Detalle en [diseño](02-diseno.md#documento-de-trabajo).

### p_reviewer en la terminal (3 de diciembre)

Desde el 23 de diciembre la TUI está en TypeScript, en el mismo proceso que el almacén ([decisión](#de-go-a-typescript-por-fases-23-de-diciembre)): de aquí siguen vigentes el producto y su comportamiento, no el lenguaje ni el canal `serve --stdio`.

Samu trabaja casi siempre por SSH en el Mac mini, dentro de Herdr, y la web del revisor le resultaba incómoda: escuchaba en 127.0.0.1 con un puerto aleatorio y solo aceptaba ese nombre, así que por SSH pedía un túnel que caducaba con cada arranque. Pidió el revisor en Go, con la estética y las teclas del launcher, abierto en una pestaña de Herdr, y mejor comunicación con n_ein. Tras el plan respondió «1 1 Si 2 recomendacion 3 recomendacion. Hazlo». Decisiones:

- **Go pinta, TS sigue siendo dueño de los datos.** La TUI (`go/internal/reviewer`) habla por JSON en líneas con `n-ein-previewer serve --stdio`; TS conserva el almacén, su esquema, la composición de la vista, el motor y el traspaso. Descartados: que Go leyera SQLite (dependencia nueva y reglas duplicadas) y reutilizar la API HTTP (mantenía el puerto y el token).
- **La web se retira en la misma entrega,** también su servidor, su token y su comprobación en `doctor`.
- **Dónde se abre:** con terminal delante, en el sitio; sin ella (el agente, los comandos de Pi y Claude), en una pestaña nueva de Herdr con foco, o en la que ya enseña esa rama; fuera de Herdr se dice qué escribir. Nunca una ventana gráfica: por SSH saldría en la otra máquina.
- **`a` devuelve la selección al agente** que pidió abrir el revisor: tras confirmar, escribe «aplica la revisión» en su panel, solo si sigue habiendo un agente, libre y en el mismo repositorio. Si no, lo explica y copia la frase. Ampliado el 21 de diciembre: [`nein tui` la recibe por su propio canal](#el-revisor-entrega-la-selección-a-nein-tui-sin-pasar-por-herdr-21-de-diciembre).

Detalle en la [guía](guia.md) y en [su encargo](work/closed/2026-12-03-revisor-terminal.md).

### Interfaz de sesión propia en Go, con Pi como motor (11 de diciembre)

Desde el 23 de diciembre la interfaz está en TypeScript con Pi dentro ([decisión](#de-go-a-typescript-por-fases-23-de-diciembre)): de aquí siguen vigentes el producto y su comportamiento, no el lenguaje, el RPC ni el relevo por fichero.

Samu preguntó el 10 de diciembre si merecía la pena un harness propio «totalmente controlado por mi», en Rust o Go. Tras la [investigación](investigacion/2026-12-10-pi-bajo-tui-go.md) eligió empezar por la interfaz: «lo hariamso con Go y bubble tea, y dejariamos una interfaz chula acorde con nein», con Pi por debajo «como primera aproximacion», sin quitar Pi ni Claude: «este seria como el main agent, y los otros estan ahi para quien los prefiera». De las [tres maquetas](design/tui-go/) eligió la B el 11 de diciembre. Decisiones:

- **Go pinta y recoge teclas; Pi sigue siendo el motor.** `nein tui` arranca `pi --mode rpc` con el lanzador y el paquete de n_ein sin cambios: bucle, sesiones, modelos, herramientas y extensiones son los de Pi. Solo se usa su RPC público. Descartado por ahora: un motor propio, que es otro proyecto.
- **El motor queda tras una interfaz de Go** (`go/internal/engine`): órdenes hacia dentro, eventos hacia fuera. Es la costura que dejaría cambiar de motor sin rehacer la interfaz. Lo que Pi emite y no se entiende se cuenta y se ignora, porque Pi publica una versión por semana.
- **Sin canal de dominio propio.** El carril lee el documento de trabajo y Git del disco, y el modelo, el contexto y las cuotas del RPC estándar y de los estados que ya publican las extensiones. Un método propio se añadiría solo cuando un panel no pudiera vivir sin él.
- **Lo seguro por defecto en cada pregunta.** Las preguntas de las extensiones son paneles propios; cancelar, el plazo vencido, un método desconocido, interrumpir o salir equivalen a «no». Nada se ejecuta sin que alguien lo elija.
- **Entrada adicional, no la de por defecto.** `nein` sigue abriendo Pi y Claude; la sesión es la misma, así que se continúa indistintamente en una u otra interfaz. Cambiar la entrada por defecto es otra decisión, cuando esta se haya usado en encargos reales.
- **Bubbles v2 solo para el editor** (`textarea`), aprobado el 11 de diciembre: grafemas, anchos dobles, pegado y cursor real son donde un editor hecho a mano acumula fallos. El resto se pinta a mano con el estilo de n_ein.
- **Una confirmación no se contesta con lo que se venía escribiendo.** Como el editor admite escribir mientras ein trabaja, una pregunta de Pi ignora las teclas de sus primeros 0,6 s y, si es una confirmación, solo la mueven las flechas (la maqueta decía `j/k`): una «j» y un `enter` en vuelo no pueden elegir «ejecutar». `esc` responde lo seguro al momento.
- **El relevo a Claude lo abre quien tiene la terminal.** `bin/n-ein-dev`, con `N_EIN_HANDOFF_OUT` definido, entrega destino y resumen en ese fichero y termina sin abrir Claude; la variable no pasa a Pi ni a lo que Pi lance. La interfaz sale y el launcher ejecuta `bin/n-ein-claude-dev --handoff`. Sin la variable, el lanzador se comporta como antes.
- **La rueda desplaza (14 de diciembre).** El plan dejó fuera el ratón, y al usarla Samu no pudo leer lo anterior («no me deja hacer scroll»): en pantalla alterna la terminal no tiene historial y `re pág` no existe en todos los teclados. La interfaz pide los eventos de rueda y añade `mayús+↑/↓`. El precio es que seleccionar texto con el ratón pide `mayús`; `N_EIN_TUI_MOUSE=0` lo devuelve a la terminal.
- **Una sesión se reabre donde se usó (14 de diciembre).** Pi y `nein tui` comparten las mismas sesiones, así que «Elegir una sesión» abría siempre Pi («si quiero volver a usar la sesion antigua con mi porpio tui, me ejecuta pi»). Samu eligió, entre tres opciones, que cada una se reabra donde se usó por última vez: `nein tui` apunta las sesiones que abre en `~/.n_ein/<canal>/tui-sessions.json`, el launcher las enseña como `tui`, y `t` o `p` fuerzan la otra interfaz. Abrirla con `p` la devuelve a Pi. Las descartadas: abrir siempre `nein tui`, y dejar `enter` en Pi con `t` para `nein tui` sin guardar nada.
- **La salida se lee como en Pi (14 de diciembre).** Samu echó en falta lo que Pi ya daba: ocultar el razonamiento y los colores («Los outputs vienen todos en color plano»), y las tablas. La respuesta lleva los tonos del tema `ein` de Pi, duplicados en `go/internal/brand`; los bloques de código y los ficheros leídos se resaltan con un resaltador propio y pequeño, por familias de lenguaje, en vez de una dependencia; las tablas se alinean; `ctrl+t` y `ctrl+o` hacen lo mismo que en Pi, y la preferencia del razonamiento se guarda en `~/.n_ein/<canal>/tui.json`.
- **Con una pregunta abierta se sigue leyendo (15 de diciembre).** El panel de una pregunta fijaba la conversación en su final y, en una terminal baja, la tapaba casi entera: Samu no podía releer la respuesta sobre la que se le preguntaba («cuando hay una pregunta, no deja hacer scroll a lo que puso antes»). La rueda y las teclas de desplazar valen también con la pregunta abierta. Mientras se lee más arriba, la pregunta cede hasta media pantalla y enseña la ventana de opciones que contiene la elegida, así que se puede seguir eligiendo sin volver; al final recupera su sitio. Contestar no devuelve la lectura al final: `nein_ask` envía sus preguntas de una en una y cada una puede necesitar el mismo texto.
- **Un título de sección es un título aunque llegue sin marca (15 de diciembre).** Las barras de `// NNN` solo salían amarillas cuando el modelo escribía el título como Markdown (`## // 001 …`); en las sesiones de esa semana, uno de cada cuatro llegaba sin los `##` y salía del color del texto, en Pi y en `nein tui` («muchas veces, los // no aparecen en amarillo»). Las dos interfaces reconocen la línea (dos barras y dos o tres cifras, fuera de bloques de código, listas y citas, también en negrita) y la pintan como título. En Pi es un `registerMarkdownTransformer` en la extensión `headings.ts`, que solo cambia lo que se ve; en `nein tui`, `sectionHeading` en `markdown.go`. Los casos son un fichero común (`tests/fixtures/section-headings.json`) para que no se separen. Se prefirió a pedírselo al modelo en la persona: una instrucción reduce el fallo, no lo quita. Claude Code pinta su propio Markdown y queda fuera.
- **El contrato con Pi es una sesión grabada.** `go/internal/engine/testdata/session.rpc` sale de Pi real con un proveedor de prueba y fija también lo que envía el cliente; se vuelve a grabar al subir Pi (`go test ./internal/engine -run RealPiRuns -update`).

Detalle en la [guía](guia.md#n_ein-tui), en [su encargo](work/closed/2026-12-11-tui-go.md) y en las [fotos de un encargo real](https://claude.ai/code/artifact/125a06e3-7ff5-4aa6-a813-54068e087801).

### Sol 6.2 en `nein/auto` y panel de modelos en `nein tui` (11 de diciembre)

Samu pidió actualizar el modelo de `nein/auto` («ya salio hasta 6.2 sol, creo que lo mejoraria») y «un mejor selector de modelos si este no va bien».

- **Ordinario, riesgo y abierto pasan a `openai-codex/gpt-6.2-sol`**, con el mismo esfuerzo que tenían (medium, high, high). Es el sucesor de Sol al mismo precio y Pi 1.7.0 ya lo usa como modelo por defecto de Codex. Mecánico sigue en `gpt-6-luna`: el catálogo no trae una Luna posterior.
- **Sin banco propio.** El reparto por clases sigue saliendo del [banco del 5 de octubre](../evals/results/2026-10-05-modelos-de-trabajo.md), medido con Sol 6; que Sol 6.2 rinda igual o mejor en esos encargos es una suposición, comprobada solo con un turno real que respondió.
- **`nein/auto` sigue declarando 272K de contexto**, aunque Sol 6.2 admite 500K: Luna tiene 272K y por encima de esa cifra el precio de Sol se duplica.
- El revisor conserva su modelo fijo (`gpt-6.1-sol`), que es con el que se calibró. Sustituido el 16 de diciembre: [revisa el modelo de la clase de riesgo](#el-revisor-usa-el-mejor-modelo-y-se-deja-recorrer-16-de-diciembre).
- Los ajustes guardados en `models.json` siguen mandando sobre el paquete: una instalación que fijó sus clases no cambia sola.
- **El `/modelo` de `nein tui` pasa a ser el panel de modelos entero.** El anterior eran dos listas que solo cambiaban el modelo de la sesión; la tabla de `nein/auto` no se podía tocar sin salir a la TUI de Pi, porque su panel no cruza por RPC. Ahora es la misma tabla que `/nein:models` más la fila de la sesión, y nada se aplica ni se escribe hasta guardar.
- **Go escribe `models.json` directamente**, con las reglas de `pi-package/models.ts`, en vez de pedírselo a Pi con un comando. El launcher ya lo leía en Go; así guardar no depende de que el motor siga vivo ni hay que esperar un aviso para saber si se guardó. El precio son dos escritores del mismo fichero: un ejemplo compartido por los tests de los dos lados (`tests/fixtures/models-settings.json`) fija el formato, y Go conserva los usos y las claves que no conoce.
- **El esfuerzo solo recorre los niveles que el modelo admite**, con la regla de Pi. Un nivel que Pi recortaría al usarlo no se ofrece.

Detalle en la [guía](guia.md#n_ein-tui) y en [su encargo](work/closed/2026-12-11-modelos-cuotas.md).

### Intent salta solo y pregunta con opciones (14 de diciembre)

Samu, tras usar la 0.11.0-alpha.1: «todo lo de intent (que deberia saltar mas a la hora de montar cosas y antes de hacer algo, para aclarar cosas que no tenga tan seguras o si ve que tengo dudas yo), deberia hacerlas en formato de seleccion, no que tenga que ponerlas yo a mano».

- **Arranca por iniciativa del agente.** Antes de construir, si queda abierta una decisión que cambia el resultado o Samu deja ver dudas sobre lo que quiere, el agente entra en `intent` sin ofrecerlo y esperar. Sustituye a lo acordado el 6 de octubre («se activa cuando Samu lo pide o acepta la propuesta»).
- **A la medida de la duda.** Una decisión abierta es una pregunta; varias, una ronda. Una petición clara y pequeña va directa, y los hechos y las elecciones técnicas reversibles siguen siendo del agente.
- **Siempre como selección.** Opciones concretas con la recomendada primero, por `nein_ask` en Pi (panel propio en `nein tui`) y `AskUserQuestion` en Claude. Una pregunta abierta se convierte en respuestas candidatas; siempre se puede escribir otra. El formato de texto queda para cuando no hay interfaz interactiva.
- **Dentro de un encargo ya autorizado** pregunta solo lo que bloquea la primera escritura y sigue con las respuestas, sin pedir otro permiso.
- Comprobado con el modelo real en `nein tui`, no con un banco: si pregunta de más o de menos en encargos reales, se ajusta el texto de `flow.md` y de la skill.
- **Ajuste del mismo día: cualquier decisión pendiente va por el selector.** En la primera sesión real con la 0.11.0-alpha.3 (un modelo de Claude por el puente), el agente investigó, dio su plan y cerró con «Lo que necesito que decidas» como cinco puntos en texto («sigue sin sacar las preguntas de intent»). El texto solo pedía el selector antes de construir. Ahora es una regla general de `flow.md`: lo que el usuario tenga que elegir o contestar para seguir, también al final de una investigación o de una propuesta, se pregunta en ese mismo turno por el selector, y la descripción de `nein_ask` lo repite.

### Pulido de `nein tui` por tramos (15 de diciembre)

Samu pidió un análisis de diseño y de ingeniería de la interfaz propia («que se podria mejorar para un uso mas fluido y mas bonito, sin perder el estilo», «animacioens que no cuesten mucho en rendimiento»), con OpenCode, Claude Code, Pi y Gentle Shell como referencias «sin pasarnos». Eligió por rondas de selección y autorizó el primer tramo con «Registrar y empezar». Cuatro tramos, cada uno con su rama y su PR: base y lectura, movimiento, terminal y navegación.

- **Movimiento con motivo.** Se anima lo que cambia de estado y el trabajo en curso, con un presupuesto de 40 celdas por fotograma y 12 fotogramas por segundo, y tres niveles (completo, calmado, apagado) que elige `/movimiento`. Sustituye a «una sola aparición animada y nada de animaciones en bucle» en el [contrato](02-diseno.md#estilo), solo para `nein tui`. El presupuesto sale de medir: componer un fotograma cuesta 0,22 ms, así que por SSH lo que cuenta son las celdas que cambian. Medido en el peor fotograma: pensando 4, recibo que se asienta 21, carril 27, aviso que se va 19; la apertura de la marca, 90, es la excepción aceptada (2,2 s, una vez por sesión). El texto que llega no cuenta: es contenido, y enseñarlo a ritmo reparte en varios fotogramas las celdas que de otro modo llegarían en uno. Gentle Shell añadió sus niveles porque un pulso de 80 ms degradaba las terminales remotas.
- **Calmado es la interfaz de antes.** Es el valor por defecto de quien construye la interfaz sin pedir nivel, y por eso los tests anteriores no cambiaron; quien la abre desde el launcher recibe completo si no guardó otro.
- **La línea de trabajo habla como Pi y Claude.** `thinking`, `writing` y el modo de actividad de la herramienta, en inglés en los dos idiomas: son el mismo vocabulario en las tres interfaces. La tabla está repetida en Go con los casos de `activity-core.ts` como fichero común.
- **La demo no es una puerta.** `nein tui --demo` se acordó para mirar las animaciones antes de construirlas; con «Venga, continua, que me fio» quedó como banco de pruebas, y lo que no convenza al verla se corrige después. Al salir sondea OSC 52 y OSC 9, que es lo que usará el tramo de terminal.
- **Un panel que se abre no crece.** Mover la conversación repinta la pantalla entera; al abrirse una pregunta solo gira el número de su título.
- **El encargo va en una banda.** Era lo más apagado de la conversación. Es un fondo, y el contrato dice «sin fondos de tarjeta»: excepción aceptada, como las palas del Panel, y por eso el bloque de código dice su lenguaje pero no lleva fondo. Se prefirió a una regla con la hora y a subir solo el contraste.
- **El turno se cierra y sus recibos se pliegan.** Una línea dice cuánto tardó, las herramientas que usó y el contexto; tres o más recibos seguidos que salieron bien quedan en una fila al cerrar el turno, no en vivo, y el fallido sigue a la vista.
- **Medir antes de animar.** Los benchmarks del fotograma, del texto que llega y de una tecla viven con los tests de la interfaz. De ahí salió componer solo el final de la respuesta que llega: un trozo sobre 20 KB pasó de 3,5 ms a 0,26 ms.
- **Capas.** Lo que se pone encima de la sesión comparte una interfaz: una capa ocupa el sitio de la entrada (una pregunta, la búsqueda) y una vista, además, el de la conversación (modelos, cambios, la ayuda, la lista de acciones y la de sesiones). Añadir una es un tipo y una línea.
- **El pie lleva las teclas del momento.** `?` con la entrada vacía enseña todas; con algo escrito es una letra, y por eso `f1` hace lo mismo siempre. `alt+k`, como en Pi, abre la lista de acciones: una propia se ejecuta y un comando de Pi queda preparado en la entrada, porque puede pedir argumentos.
- **`/sesiones` cambia de sesión sin salir,** con `switch_session`, y solo entre las de Pi del proyecto: las de Claude no las abre este motor y siguen en el launcher. Sin árbol ni bifurcación (elegido frente a añadirlos y a dejar el selector fuera). La lista la da el launcher, que ya sabía leerla; la interfaz no recorre el disco.
- **Se busca en lo que se ve.** `ctrl+f` mira las líneas pintadas de la conversación, no el texto guardado: lo que está plegado no aparece hasta desplegarlo con `ctrl+o`. Se prefirió a buscar en el contenido porque así la coincidencia siempre se puede marcar donde está.
- **La terminal hace su parte.** El título de la pestaña dice el estado; sin foco, el fin de un turno y cada pregunta envían una notificación OSC 9, sin campana (elegido frente a añadirla y a dejar solo el título), y una terminal que no informa del foco no recibe ninguna. Copiar va por OSC 52, el único portapapeles que cruza SSH: el foco de `tab` recorre respuestas y recibos empezando por lo último, `y` copia el bloque y `c` todos sus bloques de código seguidos (elegir uno pediría numerarlos). `N_EIN_TUI_COPY=file` es la salida para una terminal que no deje pasar OSC 52; no se detecta sola porque la terminal no contesta si lo aceptó. Un clic en un recibo o en un fichero del carril hace lo que `enter`.
- **Salir pide dos `ctrl+c`.** El primero guarda lo escrito en el historial o avisa durante dos segundos. Se prefirió a pedirlo solo cuando hay algo que perder: una regla que no depende del estado se aprende una vez.
- **Sin dependencias nuevas.** Todo sale de Bubble Tea 2.0.10 y del RPC público de Pi.
- Fuera: desplazamiento suave, fundidos, temas, imágenes pegadas, sonido, bifurcar sesiones y hacer de `nein tui` la entrada por defecto.

Detalle y tareas en [su encargo](work/closed/2026-12-15-tui-pulido.md).

### El revisor usa el mejor modelo y se deja recorrer (16 de diciembre)

Samu no podía leer una revisión en su pestaña de Herdr («no me deja hacer scroll ni moverme por el») y pidió «que siempre revise los cambios con el mejor modelo si pido una revision». Eligió por el selector entre las opciones de cada decisión:

- **Revisa el modelo de la clase `riesgo`** de la tabla de modelos, con su esfuerzo. Sustituye al Sol 6.1 fijo del 21 de octubre, que se conservó el 11 de diciembre por estar calibrado. Descartados: fijar Fable 5.2 en el código y quedarse en Sol 6.2 con más esfuerzo. Un modelo pedido a mano (el banco) no sigue la tabla.
- **Si ese modelo no arranca, revisa Sol 6.2 y lo dice** (`openai-codex/gpt-6.2-sol`, esfuerzo alto). «No arranca» es que falte el puente o el Claude gestionado, o que el modelo falle antes de completar su primer mensaje: sin sesión, sin cuota o con la petición rechazada. La revisión guarda cuál se pidió y por qué, y lo enseñan la cabecera de la TUI y la salida de `review`. Un fallo con la revisión ya empezada sigue siendo una revisión fallida. Descartado: fallar sin revisar.
- **Un modelo de Claude llega por el puente** (`pi-claude-bridge`), el mismo que usa Pi. El revisor solo lo carga para esos modelos y solo lee su configuración: si `claude-bridge.json` no apunta al envoltorio de n_ein no lo usa, porque el puente abriría su propio Claude con las claves de pago del entorno. Claude Code no trae herramientas propias ni lee `CLAUDE.md` o `.claude/settings.json` de la copia; las herramientas son las de Pi, con el mismo aislamiento del sistema para las sondas (comprobado con una revisión real: el hogar y el repositorio original no se pueden escribir, la copia sí).
- **Pasada de seguridad en cada revisión.** Samu: «si no detecta fallos de seguridad, fallos tipicos de codigo y cagadas que puedan crear vulnerabilidades no sirve de nada». Las instrucciones del revisor piden seguir cada entrada no fiable hasta su destino y leer cada línea cambiada buscando los descuidos habituales. Un hallazgo lleva dos marcas nuevas, `security` y `preexisting`, además de su tipo: «seguridad» no sustituye a fallo o riesgo, porque una vulnerabilidad puede estar demostrada o solo ser probable.
- **Reporta las vulnerabilidades de la rama y las del código que toca.** Las que ya estaban en la base salen como «ya estaba antes de la rama». Descartado: solo lo que introduce la rama, que callaría una inyección antigua en un archivo que se está editando. Para lo que no es seguridad sigue valiendo que un fallo heredado no es de esta rama.
- **La TUI pide el ratón**, como `nein tui` desde el 14 de diciembre: la rueda y el clic son suyos, seleccionar texto pide `mayús` y `N_EIN_TUI_MOUSE=0` lo devuelve a la terminal. `j` y `k` recorren la página entera, también lo que no es un hallazgo.

- **La detección se mide con un banco propio.** Seis cambios sembrados (`evals/previewer/security/`), revisados de verdad: Fable 5.2 encontró y reprodujo las 7 vulnerabilidades sin alarmas en el cambio correcto; Sol 6.2, el respaldo, también las 7, con más ruido. Son casos pequeños: no miden un proyecto grande. [Informe](../evals/results/2026-12-16-revisor-seguridad.md).

Detalle en la [guía](guia.md) y en [su encargo](work/closed/2026-12-16-revisor-seguridad.md).

### Permisos de sesión y launcher (17 de diciembre)

Los modos los sustituyen desde el 24 de diciembre [los de Claude Code](#los-modos-de-permisos-de-claude-code-24-de-diciembre).

Los permisos de Pi y `nein tui` duran solo en la sesión abierta. Samu eligió preguntar, automático para limpieza local acotada y solo lectura con consultas de terminal cerradas, en lugar de omitir todos los avisos o prohibir hasta `git status`. La política se aplica en las llamadas de herramientas de Pi: Go muestra el selector y su estado, no mantiene otra lista de permisos. `/clear` abre una sesión nueva sin borrar la anterior. `/modelos` es el nombre del panel y `/permisos` no altera el enrutado de modelos.

Se descarta integrar Codex como runtime y desaparece su fila reservada en la portada. El proveedor `openai-codex` de Pi sigue disponible con sus modelos y cuotas.

### Avisos y lectura en la 0.12 (17 de diciembre)

- La integración de Herdr para Pi solo atiende `tui`, no el RPC de `nein tui`. Además, por SSH, un aviso de escritorio puede aparecer en el servidor. Se eligió indicar el estado del panel y pedir un aviso dentro de Herdr si está en segundo plano. Los eventos de pregunta de Pi cubren también los permisos. Moshi es opcional, con eventos sin el texto de la conversación. Las rutas originales de ambos hooks en la lista de extensiones no arrancan un segundo emisor.
- Cuando el límite de uso corta un turno, n_ein pregunta si debe continuar al restablecerse la cuota. Si aceptas, envía «Continúa donde lo dejaste» con el mismo modelo, nunca otro, un minuto después de la hora indicada por el error o por la última lectura. Comprueba el reloj cada 30 s, para no descuadrarse si el equipo se suspende, y también ofrece el límite semanal con día y hora. Lo cancela cualquier entrada tuya. Se descartó avisar al 90 %.
- Para leer sin contestar ni reemplazar el borrador, `tab` pliega y recupera la pregunta en `nein tui`, las flechas desplazan la conversación al llegar al borde del editor y el historial pasa a `ctrl+p/n`.

### Copiar con el ratón y carril desplegable en `nein tui` (18 de diciembre)

Samu no podía copiar nada de la sesión propia («no puedo copiar nada de nuestra tui propia»): la interfaz pide el ratón para la rueda y los clics, y con eso Herdr deja de seleccionar. Pidió además desplegar las tareas del carril y que el carril se desplazase por su cuenta.

- **La selección es de la interfaz.** Elegido por Samu frente a una tecla que soltase el ratón a la terminal, que en una selección de varias líneas se lleva el carril y deja sin rueda ni clic. Arrastrar marca y soltar copia, por el mismo portapapeles que `tab y` (OSC 52, o el fichero de `N_EIN_TUI_COPY`). La de la terminal sigue con `mayús`.
- **Se copia lo que se ve**, con los saltos de línea de la pantalla, como una selección de terminal, y sin la barra `│` del código. El texto original de una respuesta sigue siendo `tab y`.
- **El clic actúa al soltar.** Al pulsar no se sabe aún si es un clic o el principio de un arrastre.
- **`alt+t` o un clic despliegan las tareas**, todas y con el título entero. Plegadas siguen siendo la vista normal y siempre enseñan la que está en curso.
- **El carril se queda la rueda solo si no cabe entero.** Sus bordes dicen cuánto queda fuera. Antes, lo que no cabía se cortaba por abajo.
- Fuera: seleccionar texto del carril, del pie o de una pregunta, doble clic para una palabra y teclas para desplazar el carril.

Detalle en [su encargo](work/closed/2026-12-18-tui-seleccion.md).

### El revisor entrega la selección a `nein tui` sin pasar por Herdr (21 de diciembre)

Samu pulsó `a` con cinco hallazgos marcados y no llegaron («al darle al boton para pasar a nein los fallos encontrados no los pasa»). El panel de origen seguía abierto con `nein tui`, pero `herdr agent get` respondía `agent_not_found`: la entrega dependía de que Herdr reconociera ese panel como agente, y eso depende a su vez de los avisos que la sesión le envía. Samu aceptó («Dale») que el revisor hable directamente con la sesión que lo abrió.

- **`nein tui` escucha en un socket Unix privado** (directorio `0700` en el temporal, un socket por terminal) y lo pasa a Pi como `N_EIN_REVIEW_SOCKET`. Al abrir el revisor desde esa sesión se apunta junto al panel, con el id de la conversación abierta.
- **Por el socket no viaja texto libre.** El revisor dice rama o cadena e idioma; la frase la compone quien escucha.
- **Las comprobaciones no se relajan, se afinan:** mismo panel, mismo repositorio, rama revisada, la conversación que pidió la revisión (se pregunta a Pi, no al carril), sin turno ni pregunta abiertos y sin un mensaje a medio escribir. Se comprueba al preguntar y otra vez al entregar; si la respuesta no llega a tiempo, no se entrega después.
- **Herdr sigue siendo el camino del resto** (Pi en su interfaz, Claude) y el de un panel donde `nein tui` ya cerró, como tras un relevo a Claude.
- Descartado: entregar a otra sesión del mismo repositorio que Herdr sí reconozca. Aplicaría la selección en una conversación que no la pidió.
- No se averiguó por qué Herdr no reconocía aquel panel. Hipótesis sin comprobar: una sesión abierta antes de la 0.12, cuando `nein tui` aún no informaba a Herdr. La causa se encontró el 22 de diciembre, en la decisión siguiente.

### `nein tui` aparece en los agentes de Herdr y se llama n_ein-tui (22 de diciembre)

Samu no veía sus sesiones de `nein tui` entre los agentes de Herdr («no aparece en agents de herdr», «que aparezca como pi y claude») y pidió otro nombre para la «sesión propia» de la portada («muy mal nombre», «algo como n_ein-tui»).

- **Causa, comprobada con Herdr 0.8.0:** Herdr solo acepta los avisos del origen oficial `herdr:pi` en un panel donde ve un proceso `pi` en el grupo en primer plano. Detrás de `nein tui`, Pi corre en su propio grupo de procesos y en primer plano solo está `n-ein`. Un panel de prueba sin Pi ignoró los avisos de `herdr:pi` en los tres estados y aceptó los de un origen propio. Algún panel sí figuraba como `pi` porque Herdr había visto pasar el `pi --version` del arranque.
- **`nein tui` informa con un origen propio:** `custom:n_ein`, agente `n_ein-tui`. Pi en su interfaz sigue con `herdr:pi`, que le da además la reanudación nativa de Herdr.
- **Se suelta al cerrar la sesión** (`pane.release_agent`). Un origen propio no depende del proceso, así que Herdr no lo retira por su cuenta. Si Pi muere sin cierre ordenado, el panel sigue contando como agente hasta abrir otra sesión en él o cerrarlo.
- **Herdr no guarda la sesión de un origen que no es suyo,** así que `nein tui` deja de enviarla. Herdr no podía reanudar esa sesión igualmente: la abriría en la interfaz de Pi.
- **Nombre:** «n_ein-tui» en la portada, la guía y Herdr. El comando sigue siendo `nein tui`. Los documentos de versiones y encargos anteriores conservan «sesión propia».
- Descartado: `HERDR_AGENT=pi` sobre el launcher. Haría que Herdr leyese la pantalla de `nein tui` con las reglas de la de Pi.

### Perfiles de modelos y salida por cuota (21 de diciembre)

Samu pidió «guardar perfiles de modelos para cada cosa. Por ejemplo, uno todo de claude, otro todo de chatgpt otro mixto» y que, sin cuota, pudiera «elegir aparte de esperar, cambiar de modelos».

- **Un perfil es la tabla con nombre**: el principal y las cuatro clases. `models.json` gana `profiles` y `profile` (el activo) y `agents` sigue siendo la tabla efectiva, así que el enrutador, el revisor y el launcher no cambian y una versión anterior sigue leyendo el fichero, sin migración. El esfuerzo de Claude Code queda fuera del perfil.
- **Editar con un perfil activo guarda en ese perfil** (elegido por Samu, frente a un perfil como foto fija con estado «modificado»). Si una versión anterior cambió la tabla con un perfil activo, manda la tabla y la siguiente escritura los iguala.
- **Sin perfiles de serie** (elegido por Samu): sus ids de modelo habría que mantenerlos en cada versión. «paquete» son los valores de `runtime.json` y es un nombre reservado.
- **El cambio por cuota vale solo para esa sesión** (elegido por Samu): el perfil activo del canal no se toca, y al restablecerse la cuota no hay que acordarse de volver. La sesión sigue con el perfil como si se hubiera abierto con él; con `nein/auto`, el encargo conserva su clase.
- **Sigue sin cambiarse de modelo en silencio.** La regla del 3 de noviembre se mantiene: el cambio lo elige el usuario en el selector, que avisa de que el modelo nuevo relee la conversación sin caché.
- Fuera: perfiles con pin por repositorio (ya descartados el 3 de noviembre) y `nein claude`, que tiene su propio sistema de límites.

Comprobado con Pi real por RPC y proveedores simulados; no se ha observado un corte real de cuota. Detalle en [su encargo](work/closed/2026-12-21-perfiles-modelos.md).

### Los modos de permisos de Claude Code (24 de diciembre)

Samu pidió ver el modo bajo la entrada, un atajo para cambiarlo y que n_ein dejara de preguntar de más: «quiero que sea igual que en claude code, que tenga los mismos modos». En sus 26 sesiones guardadas, la guarda habría preguntado en 50 de 2.837 comandos, y 41 eran `rm`, casi la mitad sobre una carpeta temporal guardada en una variable. Sustituye a los [permisos de sesión del 17 de diciembre](#permisos-de-sesión-y-launcher-17-de-diciembre).

- **Los modos son los de Claude Code** en `nein tui` y en Pi: automático, manual, aceptar ediciones y plan, con `shift+tab` y en su orden. Saltarse los permisos solo entra si la sesión se abre así. «Solo lectura» deja su sitio a plan.
- **Las sesiones empiezan en automático**, como en Claude Code desde su 2.1.283 (elegido frente a recordar el último o empezar en manual).
- **En automático, un modelo pequeño revisa solo lo que marca la guarda** (elegido frente a revisar casi todo, como Claude, y frente a reglas sin modelo). Son unos pocos comandos de cada cien. El precio: lo que la guarda no reconoce sigue pasando sin que nadie lo mire.
- **Lo que sale de esta máquina también se revisa** (el mismo 24 de diciembre, tras ver que `vercel deploy --prod` o `gh repo delete` pasaban sin mirar; elegido frente a preguntar siempre y a dejarlo como estaba). En 14.318 comandos guardados habría marcado 141, casi todos fusiones, etiquetas de versión, `main` y órdenes por SSH.
- **El que revisa no ve la salida de las herramientas**, porque ahí puede venir texto que intente convencerlo. Ve lo que dijo Samu, también al contestar preguntas, y lo que ejecutó el agente.
- **Ante la duda, pregunta.** Sin modelo, sin respuesta o con una que no se entiende decide Samu; sin interfaz, se bloquea.
- **Diferencias a propósito con Claude Code:** leer fuera del proyecto no pregunta en manual, y en «aceptar ediciones» un `rm` recursivo del proyecto sí pregunta.
- **Pi reserva `shift+tab` para el esfuerzo**, y una extensión no puede quitársela: el lanzador mueve esa función a `alt+e` en el `keybindings.json` de n_ein, salvo que ya tenga otra tecla.

### macOS se prueba en main, no en cada PR (24 de diciembre)

GitHub dejaba sin máquina macOS a más de la mitad de los intentos: desde el 21 de diciembre, 38 de 63, quince minutos cada uno, para un trabajo de cuatro a siete. Samu preguntó por hacerlo en su homelab y, con las opciones delante, eligió «macOS solo al publicar».

- **Las PR pasan con Linux.** macOS y la comparación de paquetes corren en main tras fusionar, y el tag publica esos bytes: una cola por versión en vez de dos.
- **Precio aceptado:** un fallo que solo se ve en macOS aparece ya en main. Antes de fusionar algo delicado se puede lanzar a mano sobre la rama.
- **Descartado por ahora: un runner propio en su Mac mini.** El repositorio es público y una PR ajena podría ejecutar código en esa máquina; pediría usuario aparte, aprobar los checks de toda PR externa y limpiar tras cada job.

### El equipo de agentes sale del producto (24 de diciembre)

Con la revisión de arquitectura delante, Samu eligió «Retirarlo» frente a conservarlo desactivado.

- **El motivo es el coste de tenerlo sin usarlo:** 3.720 líneas con sus pruebas, unos 24 segundos de suite y una pieza más que comprobar con cada Pi nuevo, para algo apagado desde el 7 de octubre y sin un solo registro de uso en sus proyectos.
- **Sale entero:** `nein_team`, sus instrucciones, los trabajadores y el bloqueo de árbol del launcher (`--worker-host`), y el apartado de frentes pendientes de los relevos. El código está en Git hasta `v0.14.0-alpha.2`.
- **Se conserva lo aprendido:** el [plan](10-paralelismo.md), sus bancos y lo que mejoró del recorrido directo. n_ein no borra worktrees ni registros que un equipo hubiera dejado.

### De Go a TypeScript, por fases (23 de diciembre)

Samu pidió valorar de nuevo pasar todo a TypeScript y usar `bun compile`: es su lenguaje principal y el de los agentes con los que trabaja. Con las [medidas](investigacion/2026-12-21-bun-compile-y-tui-en-typescript.md#medidas-del-23-de-diciembre) delante eligió «Todo a TypeScript, por fases» y «Registrar y empezar». Sustituye a [launcher e instalador en Go](02-diseno.md#frontera-entre-lenguajes) y a la [interfaz de sesión en Go](#interfaz-de-sesión-propia-en-go-con-pi-como-motor-11-de-diciembre) a medida que llega cada fase.

- **El motivo es el lenguaje y la duplicación, no el compilador.** El 59 % del producto estaba en Go, que Samu no usa a diario, y documento de trabajo, actividad, recibos, modelos, idioma y títulos existen dos veces.
- **Orden:** Bun 1.5, `nein tui`, revisor, launcher e instalador. Cada fase deja un producto completo y se decide con la anterior ya en uso.
- **`nein tui` corre sin compilar**, con Pi dentro del proceso por su SDK. Compilada llevaría una versión de Pi fija en el binario, y Pi cambia cada semana.
- **El launcher se compila con `--no-compile-runtime`**, sobre el Bun que n_ein ya fija.
- **El instalador va el último**, cuando el compilador deje de ser experimental: es donde un fallo hace más daño.
- **La versión en Go no se retira hasta que la nueva la iguale** y haya hecho encargos reales. Mientras tanto no recibe funciones nuevas, solo arreglos.
- **Precio aceptado:** más acoplamiento a Pi (piezas que exporta sin documentar) y un solo proceso, así que un fallo del motor cierra también la interfaz. La sesión guardada se puede retomar. Lo que se importa de Pi pasa por dos módulos pequeños, comprobados con tipos contra la versión fijada.
- **`nein tui` en TypeScript es un port, no otra interfaz.** Samu pidió que quedara «totalmente igual que esta ahora con Go», así que pinta lo mismo celda a celda y no usa los componentes de Pi. Lo que sí deja de estar duplicado son las reglas: documento de trabajo, recibos, actividad y modelos salen de los núcleos que ya compartían Pi y Claude.
- **El carril sigue al agente a otro worktree** (solo en la nueva). Samu abrió la sesión en una carpeta mientras el trabajo iba en otro worktree y el carril decía «sin documento de trabajo». Se sigue por lo que edita y por dónde ejecuta; leer fuera no cuenta, porque se lee de muchos sitios.
- **La interfaz en Go se retiró el mismo 23 de diciembre**, sin esperar a los encargos reales: Samu prefirió probarla al sacar versión («Me fio de ti, ya probare todo cuando saquemos version»). Salió tras comparar 271.095 pantallas sin una diferencia, y las de los guiones quedaron guardadas como referencia. Con ella se fueron el motor por RPC, su sesión grabada, la escritura de `models.json` desde Go y `N_EIN_HANDOFF_OUT`. Volver atrás es instalar la versión anterior.
- **El revisor, igual** (23 de diciembre): un port de la TUI de Go, comparado con ella pantalla a pantalla antes de retirarla. Lee el almacén en su propio proceso, así que `serve --stdio` desaparece, y `bin/n-ein-previewer open` la abre sin depender de un launcher compilado: era la única pieza de TypeScript que llamaba a un binario de Go para enseñarse.
- **El launcher, igual** (23 de diciembre), y compilado como estaba decidido. Con él funcionando se midió otra vez hasta ver el menú: 145 ms compilado, 154 sin compilar y 822 el de Go; lo que tardaba era preguntar a Git, Pi, Claude y CodeGraph uno detrás de otro y leer enteras las sesiones de otros proyectos. Con esas cifras Samu mantuvo compilarlo. El precio: el programa solo lo abre el Bun que lo compiló, así que el paquete lleva también el código, `bin/n-ein` recurre a él con cualquier otro y `doctor --runtime` exige que abra.
- **En Go queda el instalador,** la última fase: no puede depender de lo que instala.

## Recomendaciones de diseño, revisables

El 7 de octubre Samu autorizó implementar y evaluar el reparto temprano y la investigación acotada con el mismo mecanismo de equipo, tras la [auditoría del piloto](../evals/results/2026-10-07-auditoria-paralelismo.md). La lectura puede delegarse sin preparar un encargo de escritura. Se mide por separado el ahorro de contexto y el avance paralelo, conservando checks e integración. Esto amplía el experimento; no demuestra ahorro ni activa por sí solo la preview personal. El estado de implementación y evaluación vive en WORK.md.

- Pi como runtime inicial; n_ein como capa pequeña: un paquete Pi (skills, extensiones mínimas, prompts, tema) más un launcher que fija el hogar aislado. Pi ya ofrece el aislamiento (`PI_CODING_AGENT_DIR`) y la carga de paquetes (`pi install`, `pi -e`).
- Runtimes al día y comprobados. El 5 de octubre Samu pidió no quedarse en una versión antigua de Pi; desde el 19 de noviembre lo hace el [vigía de runtimes](#runtimes-al-día-desde-el-launcher-19-de-noviembre) para Pi, el puente, Claude Code y CodeGraph: los prueba con la matriz completa y publica una preview de mantenimiento cuando pasa. Cada versión de n_ein sigue declarando en `runtime.json` los runtimes con que se comprobó. Pi cambia su API de extensiones con frecuencia; se prefieren skills y configuración a código de extensión.
- Formatos portables desde el primer día: `AGENTS.md`, skills en formato Agent Skills (`SKILL.md`), documento de trabajo en markdown y resumen de relevo en markdown. No se construyen adaptadores para Codex u OpenCode hasta que se usen.
- Un documento de trabajo para esfuerzo prolongado; ninguno obligatorio para correcciones pequeñas.
- Skills bajo demanda, un registro y una fuente por regla.
- Capacidades genéricas de explorar, trabajar y revisar; no siete agentes permanentes de fase.
- Preferir capacidades nativas, un único runner y límites realmente soportados.
- Resultados de herramientas como evidencia; revisión semántica separada.
- Continuidad con Git, objetivo, decisiones, comprobaciones y pendiente.
- Desarrollo aislado, preview y estable; versiones probadas en lugar de resolución cambiante de latest.
- Reutilizar el soporte nativo de modelos de Pi antes de crear integración propia.

No convertir estos puntos en otra gramática que el modelo tenga que satisfacer para editar. Una necesidad real puede cambiar su implementación.

## Alternativas descartadas en esta conversación

1. Mantener Ein y construir n_ein como dos productos con evolución paralela.
2. Copiar entero Gentle Shell y colocar otro arnés alrededor.
3. Instalar todas las skills de Matt y heredar sin revisión sus confirmaciones, publicaciones o commits.
4. Prohibir al capaz implementar y atribuir toda dificultad del barato a un plan insuficiente.
5. Cambiar únicamente el nombre SDD por ODD conservando las mismas fases.
6. Promocionar un modelo por precio/token o un benchmark externo sin coste total y resultados propios.

## Conocimiento que debe sobrevivir

De Ein se conservan también, como producto y no solo como aprendizaje: launcher, instalador, estilo, voz, TODO y continuidad entre runtimes. Se conservan sus **comportamientos**; su código se porta o se reescribe según lo acoplado que esté a SDD/OpenSpec.

Los informes previos contienen defectos y experimentos valiosos. Reutilizar un caso de fallo y su criterio observable suele aportar más que portar su solución entera. Specs de producto y ADR todavía pertinentes se conservan como referencias, sin hacer que el runtime dependa de documentos obsoletos.

Las pruebas del nuevo producto no tienen que perpetuar nombres de agentes, encabezados o artefactos retirados. Sí deben mantener las propiedades útiles: aislamiento, autorización, continuidad, evidencia fresca y límites del trabajo.

## Cambios respecto al manifiesto de Ein

| Principio anterior | Dirección propuesta |
|---|---|
| El caro decide; el barato ejecuta | Elegir capacidad y coordinación por resultado y coste total. |
| El padre nunca programa | Puede programar cuando es la ruta más eficaz. |
| El ejecutor no debe necesitar pensar | Autonomía proporcional, con escalado ante límites medidos. |
| El router decide la siguiente fase | El agente elige el siguiente paso técnico dentro del alcance; herramientas calculan hechos. |
| Todo fallo se cierra por defecto | Lo desconocido no se declara correcto; el fallo de registro no prohíbe trabajo nuevo por sí mismo. |

## Jerarquía de este paquete

Mensaje actual del usuario → decisiones explícitas → diseño y plan propuestos → investigación → fuentes históricas. El manifiesto archivado de Ein no tiene autoridad sobre n_ein. Si cambia una decisión, actualizar su dueño y referenciarla desde otros documentos; no acumular excepciones contradictorias.
