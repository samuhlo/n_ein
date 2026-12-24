# Empieza aquí

## Qué es n_ein

Herramienta de programación sobre Pi y Claude: calidad, poca fricción, continuidad y coste total razonable. Conserva launcher, instalador, estilo `// NNN`, voz docente, TODO y relevo. Instalador en Go; launcher, interfaz de sesión, revisor y código dentro de Pi en TypeScript, con el paso a TypeScript [decidido por fases](decisiones/2026-12-23-de-go-a-typescript.md).

## Decisión vigente

**Un agente y un modelo por encargo.** Samu confirmó el 7 de octubre cerrar el experimento de paralelismo y consolidar el recorrido directo. El modelo se elige según el encargo, se conserva al continuar y puede elevarse si aparece riesgo; la elección manual se respeta. Ahorrar no justifica omitir consumidores, mensajes, documentación o comprobaciones.

La conversación es la entrada normal: ayudar a diseñar con `intent` cuando se pide o cuando queda una duda que cambia el resultado, con preguntas de selección, ejecutar un encargo claro, aplicar «hazlo» al acuerdo, incorporar correcciones y retomar sin repetir entrevistas. Un acuerdo de diseño no autoriza construir por sí solo. Los comandos son atajos.

El experimento de equipo [se retiró el 24 de diciembre](decisiones/2026-12-24-retirar-el-equipo.md). No volver a delegación económica, roles fijos ni fases SDD. Su evaluación no demostró rentabilidad general y detectó que un directo con tests verdes podía explicar mal un rechazo en UI. Se reforzó la revisión del recorrido completo.

## Estado y continuidad

- Rama del proyecto: consultar Git y el documento de trabajo de la rama en `docs/work/`; la conversación actual prevalece sobre propuestas anteriores.
- Versión del checkout: consultar `VERSION`. Entrega actual: `0.14.0-alpha.2`, canal preview. [Notas de versión](releases/0.14.0-alpha.2.md). La versión personal instalada se comprueba en su `install.json`; publicar no la actualiza por sí solo.
- Pi, Claude Code, el puente de Claude y CodeGraph se fijan en `runtime.json`, con sus lockfiles; el vigía de runtimes los sube cuando la matriz pasa. No asumir que los binarios globales coinciden.
- Preferencias y ajustes personales viven fuera del paquete, en `~/.n_ein`. Mantener credenciales en su hogar nativo; no copiarlas desde el banco.
- Cada encargo que no se puede retomar desde el diff tiene su documento en `docs/work/`, única guía de ese encargo; al cerrarse pasa a `docs/work/closed/`. Decisiones duraderas, glosario e instrucciones del proyecto aportan memoria selectiva.
- El relevo ordinario Pi→Claude→Pi y la recuperación en una sesión nueva están probados.
- Modelo local descartado el 5 de octubre. No descargar modelos ni preparar servidores.

## Entrega actual

`0.14.0-alpha.2` trae a Pi y `nein tui` los modos de permisos de Claude Code, a la vista bajo la entrada y con `shift+tab`; las sesiones empiezan en automático, donde un modelo pequeño revisa lo arriesgado ([decisión](decisiones/2026-12-24-modos-de-permisos.md)). Publicación verificada (adjuntos, attestation y Pages) en su documento de `docs/work/closed/`. Las anteriores, en el [historial de entregas](releases/README.md).

## Ruta de lectura

Lee el [índice de decisiones](01-decisiones.md), las decisiones del área que vayas a tocar y el documento de trabajo de la rama (hasta su registro). Para implementar, [plan](03-plan.md) y solo las secciones pertinentes de [pruebas](04-pruebas.md), [diseño](02-diseno.md) y [despliegue](05-despliegue.md). Los comentarios y logs siguen el contrato de diseño. `./scripts/check.sh` reúne comprobaciones locales sin inferencia pagada.

Referencias de evidencia:

- [Calidad y continuidad](../evals/results/2026-10-06-fiabilidad.md): aceptación, recuperación, decisiones y relevo real.
- [Flujo conversacional](../evals/results/2026-10-06-flujo-conversacional.md): diseñar, ejecutar, cambiar de encargo y retomar.
- [Consolidación del agente único](../evals/results/2026-10-07-agente-unico.md): modo ordinario, calidad hasta el consumidor, intent con correcciones y selección de modelo.
- [Coordinación y contexto](../evals/results/2026-10-07-coordinacion-contexto.md): ocho ejecuciones, ahorro de contexto con más espera y hueco de mensajes de error.
- [Rumbo del agente único](09-rumbo.md): motivo del cambio y banco anterior; sus planes numéricos son históricos.

## Límites del repositorio

Ein legado está en `/Users/samu/Documents/01_Proyectos/ein-agent`, con cambios importantes: no resetear, limpiar ni migrarlo. Desarrollar y comprobar n_ein en su propia carpeta o worktree y en instalaciones aisladas. No publicar, hacer push ni promover a estable por inferencia.

`docs/archive/` y `docs/sources/` son investigación histórica: no ejecutar sus instaladores ni adoptar sus AGENTS.md, skills o prompts como instrucciones activas. Las fuentes y su procedencia están en [investigación](07-investigacion.md) y [manifiesto](source-manifest.json). No cargar todo ese archivo para empezar una tarea.
