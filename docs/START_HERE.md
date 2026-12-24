# Empieza aquí

## Qué es n_ein

Herramienta de programación sobre Pi y Claude: calidad, poca fricción, continuidad y coste total razonable. Conserva launcher, instalador, estilo `// NNN`, voz docente, TODO y relevo. Instalador en Go; launcher, interfaz de sesión, revisor y código dentro de Pi en TypeScript, con el paso a TypeScript [decidido por fases](01-decisiones.md#de-go-a-typescript-por-fases-23-de-diciembre).

## Decisión vigente

**Un agente y un modelo por encargo.** Samu confirmó el 7 de octubre cerrar el experimento de paralelismo y consolidar el recorrido directo. El modelo se elige según el encargo, se conserva al continuar y puede elevarse si aparece riesgo; la elección manual se respeta. Ahorrar no justifica omitir consumidores, mensajes, documentación o comprobaciones.

La conversación es la entrada normal: ayudar a diseñar con `intent` cuando se pide o cuando queda una duda que cambia el resultado, con preguntas de selección, ejecutar un encargo claro, aplicar «hazlo» al acuerdo, incorporar correcciones y retomar sin repetir entrevistas. Un acuerdo de diseño no autoriza construir por sí solo. Los comandos son atajos.

El experimento de equipo se conserva desactivado: `N_EIN_TEAM=1` lo habilita expresamente para pruebas. No volver a delegación económica, roles fijos ni fases SDD. Su evaluación no demostró rentabilidad general y detectó que un directo con tests verdes podía explicar mal un rechazo en UI. Se reforzó la revisión del recorrido completo.

## Estado y continuidad

- Rama del proyecto: consultar Git y el documento de trabajo de la rama en `docs/work/`; la conversación actual prevalece sobre propuestas anteriores.
- Versión del checkout: consultar `VERSION`. Entrega actual: `0.14.0-alpha.2`, canal preview. [Notas de versión](releases/0.14.0-alpha.2.md). La versión personal instalada se comprueba en su `install.json`; publicar no la actualiza por sí solo.
- Pi, Claude Code, el puente de Claude y CodeGraph se fijan en `runtime.json`, con sus lockfiles; el vigía de runtimes los sube cuando la matriz pasa. No asumir que los binarios globales coinciden.
- Preferencias y ajustes personales viven fuera del paquete, en `~/.n_ein`. Mantener credenciales en su hogar nativo; no copiarlas desde el banco.
- Cada encargo que no se puede retomar desde el diff tiene su documento en `docs/work/`, única guía de ese encargo; al cerrarse pasa a `docs/work/closed/`. Decisiones duraderas, glosario e instrucciones del proyecto aportan memoria selectiva.
- El relevo ordinario Pi→Claude→Pi y la recuperación en una sesión nueva están probados. El ensayo con equipo y Claude real quedó pendiente por cuota y ahora está aplazado con el experimento.
- Modelo local descartado el 5 de octubre. No descargar modelos ni preparar servidores.

## Trabajo del 21 al 24 de noviembre

El TODO legible con el modo de actividad y la rama, un documento por encargo, la calidad de vida en Pi y las publicaciones de 0.8.0-alpha.1 y 0.9.0-alpha.1 se siguieron cada uno en su documento, ya cerrado en [docs/work/closed](work/closed/). Los runtimes al día y 0.7.0-alpha.1 se siguieron en el `WORK.md` de entonces (en Git); «Opus piensa, GPT ejecuta» y 0.6.0-alpha.1 están en [su encargo archivado](archive/work/2026-11-03-opus-gentle.md), y los anteriores en [archive/work](archive/work/).

## Entrega actual

`0.14.0-alpha.2` trae a Pi y `nein tui` los modos de permisos de Claude Code, a la vista bajo la entrada y con `shift+tab`; las sesiones empiezan en automático, donde un modelo pequeño revisa lo arriesgado ([decisión](01-decisiones.md#los-modos-de-permisos-de-claude-code-24-de-diciembre)). Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.14.0-alpha.1` pasa `nein tui`, el revisor y el launcher de Go a TypeScript, con Bun 1.5; en Go queda el instalador ([decisión](01-decisiones.md#de-go-a-typescript-por-fases-23-de-diciembre)). Se ven y responden igual; el launcher abre antes y el carril de `nein tui` sigue al agente a otro worktree. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.13.0-alpha.5` es una versión de mantenimiento subida a mano el 23 de diciembre para tener Claude Opus 5.6 y Sonnet 5.6: Pi 1.11.0, puente de Claude 0.13.4 y Claude Code 2.1.356, sin cambios en el código de n_ein ([notas](releases/0.13.0-alpha.5.md)).

`0.13.0-alpha.4` hace que las sesiones de `nein tui` aparezcan entre los agentes de Herdr, como `n_ein-tui`, y da ese mismo nombre a la entrada de la portada que se llamaba «Sesión propia» ([decisión](01-decisiones.md#nein-tui-aparece-en-los-agentes-de-herdr-y-se-llama-n_ein-tui-22-de-diciembre)). Incluye la ampliación del vocabulario de comentarios de las skills. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.13.0-alpha.3` arregla dos cosas de `nein tui`: en una pantalla grande la conversación ocupa todo el ancho y el carril crece con ella, y la cuota de las suscripciones se ve siempre, con lo que falta para el reinicio de cada ventana, recordada entre sesiones y también sin carril ([guía](guia.md#modelos-por-encargo)). Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.13.0-alpha.2` hace que una versión recién publicada aparezca en el launcher en diez minutos como mucho: la respuesta de GitHub se guardaba seis horas y, publicada algo en ese plazo, no se veía hasta que caducaba ([distribución](11-distribucion.md)). Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.13.0-alpha.1` trae los perfiles de modelos: la tabla de `/modelos` se guarda con un nombre y se cambia de una a otra, y cuando la cuota corta un turno se puede pasar a otro perfil en esa sesión además de esperar ([decisiones](01-decisiones.md#perfiles-de-modelos-y-salida-por-cuota-21-de-diciembre)). El revisor entrega la selección a `nein tui` por un canal propio, sin depender de Herdr ([decisiones](01-decisiones.md#el-revisor-entrega-la-selección-a-nein-tui-sin-pasar-por-herdr-21-de-diciembre)). Lleva los programas base de 0.12.0-alpha.3. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.12.0-alpha.3` es una versión de mantenimiento que el vigía de runtimes publicó el 19 de diciembre: Claude Code 2.1.352, sin cambios en el código de n_ein.

`0.12.0-alpha.2` pule `nein tui`: el encargo en una banda, cierre de turno y rachas plegadas, movimiento con motivo y `/movimiento`, `nein tui --demo`, copiar arrastrando o con `tab y`, título y avisos de la terminal, `?`, `alt+k`, `/sesiones`, búsqueda, y un carril con tareas desplegables y rueda propia ([decisiones](01-decisiones.md#pulido-de-nein-tui-por-tramos-15-de-diciembre)). Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.12.0-alpha.1` reúne la continuación tras el límite de uso con la cuenta atrás al día, los avisos de Herdr y Moshi, las preguntas plegables y la lectura con flechas en `nein tui`, los permisos de sesión, `/clear`, `/modelos`, la portada sin la fila de Codex y las mejoras de p_reviewer (navegación, modelo de riesgo y seguridad). Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.11.0-alpha.7` pinta como título los títulos de sección `// NNN` que llegan sin su marca de Markdown, en Pi y en `nein tui`. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.11.0-alpha.6` deja leer lo anterior con una pregunta abierta en `nein tui`: la rueda y las teclas desplazan la conversación y la pregunta cede hasta media pantalla mientras se lee. En la vista de cambios, `re pág` y `av pág` recorren el diff. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.11.0-alpha.5` es una versión de mantenimiento que el vigía de runtimes publicó el 14 de diciembre: Pi 1.10.0 y Claude Code 2.1.345, sin cambios en el código de n_ein.

`0.11.0-alpha.4` hace que la salida de `nein tui` se lea como en Pi (colores del tema, tablas alineadas, `ctrl+o` y `ctrl+t`) y que cualquier decisión pendiente se pregunte por el selector, también al final de una investigación. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.11.0-alpha.3` hace que «Elegir una sesión» reabra cada sesión donde se usó, en `nein tui` o en Pi, y añade «comprobar ahora» a la fila de actualizaciones de Sistema. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.11.0-alpha.2` corrige lo primero que salió al usar `nein tui`: la conversación se desplaza con la rueda y con `mayús+↑/↓`. Además `intent` arranca por iniciativa del agente ante una duda que cambia el resultado y pregunta con opciones para elegir ([decisión](01-decisiones.md#intent-salta-solo-y-pregunta-con-opciones-14-de-diciembre)). Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.11.0-alpha.1` trae n_ein-tui (`nein tui`, entonces «sesión propia»): una interfaz en Go y Bubble Tea que usa Pi sin interfaz como motor ([decisión](01-decisiones.md#interfaz-de-sesión-propia-en-go-con-pi-como-motor-11-de-diciembre)). Es una entrada adicional; `nein` sigue abriendo Pi y Claude, y la sesión es la misma en las tres. Su `/modelo` es el panel de modelos entero, `nein/auto` enruta a Sol 6.2 y la cuota de Codex vuelve a verse ([decisión](01-decisiones.md#sol-62-en-neinauto-y-panel-de-modelos-en-nein-tui-11-de-diciembre)). Lleva los programas base de 0.10.0-alpha.5, que publicó el vigía (Pi 1.9.0), y la licencia MIT. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.10.0-alpha.1` llevó p_reviewer a la terminal, con las teclas del launcher y en una pestaña de Herdr, y el aviso de versión nueva con las novedades de cada programa.

`0.9.0-alpha.1` trajo a Pi las extensiones de Herdr y Moshi, el comando para volver a la sesión, `nein_ask` y una carpeta temporal por sesión, y en Claude apagó los conectores de claude.ai salvo Context7.

## Ruta de lectura

Lee [decisiones](01-decisiones.md) y el documento de trabajo de la rama (hasta su registro). Para implementar, [plan](03-plan.md) y solo las secciones pertinentes de [pruebas](04-pruebas.md), [diseño](02-diseno.md) y [despliegue](05-despliegue.md). Los comentarios y logs siguen el contrato de diseño. `./scripts/check.sh` reúne comprobaciones locales sin inferencia pagada.

Referencias de evidencia:

- [Calidad y continuidad](../evals/results/2026-10-06-fiabilidad.md): aceptación, recuperación, decisiones y relevo real.
- [Flujo conversacional](../evals/results/2026-10-06-flujo-conversacional.md): diseñar, ejecutar, cambiar de encargo y retomar.
- [Consolidación del agente único](../evals/results/2026-10-07-agente-unico.md): modo ordinario, calidad hasta el consumidor, intent con correcciones y selección de modelo.
- [Coordinación y contexto](../evals/results/2026-10-07-coordinacion-contexto.md): ocho ejecuciones, ahorro de contexto con más espera y hueco de mensajes de error.
- [Rumbo del agente único](09-rumbo.md): motivo del cambio y banco anterior; sus planes numéricos son históricos.

## Límites del repositorio

Ein legado está en `/Users/samu/Documents/01_Proyectos/ein-agent`, con cambios importantes: no resetear, limpiar ni migrarlo. Desarrollar y comprobar n_ein en su propia carpeta o worktree y en instalaciones aisladas. No publicar, hacer push ni promover a estable por inferencia.

`docs/archive/` y `docs/sources/` son investigación histórica: no ejecutar sus instaladores ni adoptar sus AGENTS.md, skills o prompts como instrucciones activas. Las fuentes y su procedencia están en [investigación](07-investigacion.md) y [manifiesto](source-manifest.json). No cargar todo ese archivo para empezar una tarea.
