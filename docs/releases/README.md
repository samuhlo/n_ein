# Historial de entregas

Resumen de cada versión, la más reciente arriba. El detalle está en las notas de cada una, en esta carpeta, y su publicación, en su documento de [trabajo cerrado](../work/closed/).

`0.15.0-alpha.2` deja el encargo a la vista hasta que empieza otro, ordena los cambios por pasos, dice al cerrar lo que nadie pidió y abre la portada sin esperas. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.15.0-alpha.1` hace que otro modelo revise los cambios de riesgo sin pedirlo, y que la segunda vez mire solo lo nuevo; el carril enseña toda la rama, y un aviso dice cuándo se hace grande. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.14.0-alpha.3` abre Pi, Claude y `nein tui` en menos de la mitad de tiempo y dice que está recuperando una sesión; el modo de permisos y las preguntas tienen aspecto propio, automático revisa también lo que sale de esta máquina, y el equipo de agentes sale del producto. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.14.0-alpha.2` trae a Pi y `nein tui` los modos de permisos de Claude Code, a la vista bajo la entrada y con `shift+tab`; las sesiones empiezan en automático, donde un modelo pequeño revisa lo arriesgado ([decisión](../decisiones/2026-12-24-modos-de-permisos.md)). Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.14.0-alpha.1` pasa `nein tui`, el revisor y el launcher de Go a TypeScript, con Bun 1.5; en Go queda el instalador ([decisión](../decisiones/2026-12-23-de-go-a-typescript.md)). Se ven y responden igual; el launcher abre antes y el carril de `nein tui` sigue al agente a otro worktree. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.13.0-alpha.5` es una versión de mantenimiento subida a mano el 23 de diciembre para tener Claude Opus 5.6 y Sonnet 5.6: Pi 1.11.0, puente de Claude 0.13.4 y Claude Code 2.1.356, sin cambios en el código de n_ein ([notas](0.13.0-alpha.5.md)).

`0.13.0-alpha.4` hace que las sesiones de `nein tui` aparezcan entre los agentes de Herdr, como `n_ein-tui`, y da ese mismo nombre a la entrada de la portada que se llamaba «Sesión propia» ([decisión](../decisiones/2026-12-22-nein-tui-en-herdr.md)). Incluye la ampliación del vocabulario de comentarios de las skills. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.13.0-alpha.3` arregla dos cosas de `nein tui`: en una pantalla grande la conversación ocupa todo el ancho y el carril crece con ella, y la cuota de las suscripciones se ve siempre, con lo que falta para el reinicio de cada ventana, recordada entre sesiones y también sin carril ([guía](../guia.md#modelos-por-encargo)). Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.13.0-alpha.2` hace que una versión recién publicada aparezca en el launcher en diez minutos como mucho: la respuesta de GitHub se guardaba seis horas y, publicada algo en ese plazo, no se veía hasta que caducaba ([distribución](../11-distribucion.md)). Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.13.0-alpha.1` trae los perfiles de modelos: la tabla de `/modelos` se guarda con un nombre y se cambia de una a otra, y cuando la cuota corta un turno se puede pasar a otro perfil en esa sesión además de esperar ([decisiones](../decisiones/2026-12-21-perfiles-de-modelos.md)). El revisor entrega la selección a `nein tui` por un canal propio, sin depender de Herdr ([decisiones](../decisiones/2026-12-21-entrega-del-revisor.md)). Lleva los programas base de 0.12.0-alpha.3. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.12.0-alpha.3` es una versión de mantenimiento que el vigía de runtimes publicó el 19 de diciembre: Claude Code 2.1.352, sin cambios en el código de n_ein.

`0.12.0-alpha.2` pule `nein tui`: el encargo en una banda, cierre de turno y rachas plegadas, movimiento con motivo y `/movimiento`, `nein tui --demo`, copiar arrastrando o con `tab y`, título y avisos de la terminal, `?`, `alt+k`, `/sesiones`, búsqueda, y un carril con tareas desplegables y rueda propia ([decisiones](../decisiones/2026-12-15-pulido-de-nein-tui.md)). Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.12.0-alpha.1` reúne la continuación tras el límite de uso con la cuenta atrás al día, los avisos de Herdr y Moshi, las preguntas plegables y la lectura con flechas en `nein tui`, los permisos de sesión, `/clear`, `/modelos`, la portada sin la fila de Codex y las mejoras de p_reviewer (navegación, modelo de riesgo y seguridad). Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.11.0-alpha.7` pinta como título los títulos de sección `// NNN` que llegan sin su marca de Markdown, en Pi y en `nein tui`. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.11.0-alpha.6` deja leer lo anterior con una pregunta abierta en `nein tui`: la rueda y las teclas desplazan la conversación y la pregunta cede hasta media pantalla mientras se lee. En la vista de cambios, `re pág` y `av pág` recorren el diff. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.11.0-alpha.5` es una versión de mantenimiento que el vigía de runtimes publicó el 14 de diciembre: Pi 1.10.0 y Claude Code 2.1.345, sin cambios en el código de n_ein.

`0.11.0-alpha.4` hace que la salida de `nein tui` se lea como en Pi (colores del tema, tablas alineadas, `ctrl+o` y `ctrl+t`) y que cualquier decisión pendiente se pregunte por el selector, también al final de una investigación. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.11.0-alpha.3` hace que «Elegir una sesión» reabra cada sesión donde se usó, en `nein tui` o en Pi, y añade «comprobar ahora» a la fila de actualizaciones de Sistema. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.11.0-alpha.2` corrige lo primero que salió al usar `nein tui`: la conversación se desplaza con la rueda y con `mayús+↑/↓`. Además `intent` arranca por iniciativa del agente ante una duda que cambia el resultado y pregunta con opciones para elegir ([decisión](../decisiones/2026-12-14-intent-por-iniciativa.md)). Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.11.0-alpha.1` trae n_ein-tui (`nein tui`, entonces «sesión propia»): una interfaz en Go y Bubble Tea que usa Pi sin interfaz como motor ([decisión](../decisiones/2026-12-11-nein-tui.md)). Es una entrada adicional; `nein` sigue abriendo Pi y Claude, y la sesión es la misma en las tres. Su `/modelo` es el panel de modelos entero, `nein/auto` enruta a Sol 6.2 y la cuota de Codex vuelve a verse ([decisión](../decisiones/2026-12-11-sol-6-2-y-panel-de-modelos.md)). Lleva los programas base de 0.10.0-alpha.5, que publicó el vigía (Pi 1.9.0), y la licencia MIT. Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`.

`0.10.0-alpha.1` llevó p_reviewer a la terminal, con las teclas del launcher y en una pestaña de Herdr, y el aviso de versión nueva con las novedades de cada programa.

`0.9.0-alpha.1` trajo a Pi las extensiones de Herdr y Moshi, el comando para volver a la sesión, `nein_ask` y una carpeta temporal por sesión, y en Claude apagó los conectores de claude.ai salvo Context7.

## Trabajo del 21 al 24 de noviembre

El TODO legible con el modo de actividad y la rama, un documento por encargo, la calidad de vida en Pi y las publicaciones de 0.8.0-alpha.1 y 0.9.0-alpha.1 se siguieron cada uno en su documento, ya cerrado en [docs/work/closed](../work/closed/). Los runtimes al día y 0.7.0-alpha.1 se siguieron en el `WORK.md` de entonces (en Git); «Opus piensa, GPT ejecuta» y 0.6.0-alpha.1 están en [su encargo archivado](../archive/work/2026-11-03-opus-gentle.md), y los anteriores en [archive/work](../archive/work/).
