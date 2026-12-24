# Principios, descartes y conocimiento de partida (29 de septiembre)

## Recomendaciones de diseño, revisables

El 7 de octubre Samu autorizó implementar y evaluar el reparto temprano y la investigación acotada con el mismo mecanismo de equipo, tras la [auditoría del piloto](../../evals/results/2026-10-07-auditoria-paralelismo.md). La lectura puede delegarse sin preparar un encargo de escritura. Se mide por separado el ahorro de contexto y el avance paralelo, conservando checks e integración. Esto amplía el experimento; no demuestra ahorro ni activa por sí solo la preview personal. El estado de implementación y evaluación vive en WORK.md.

- Pi como runtime inicial; n_ein como capa pequeña: un paquete Pi (skills, extensiones mínimas, prompts, tema) más un launcher que fija el hogar aislado. Pi ya ofrece el aislamiento (`PI_CODING_AGENT_DIR`) y la carga de paquetes (`pi install`, `pi -e`).
- Runtimes al día y comprobados. El 5 de octubre Samu pidió no quedarse en una versión antigua de Pi; desde el 19 de noviembre lo hace el [vigía de runtimes](2026-11-19-runtimes-al-dia.md) para Pi, el puente, Claude Code y CodeGraph: los prueba con la matriz completa y publica una preview de mantenimiento cuando pasa. Cada versión de n_ein sigue declarando en `runtime.json` los runtimes con que se comprobó. Pi cambia su API de extensiones con frecuencia; se prefieren skills y configuración a código de extensión.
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
