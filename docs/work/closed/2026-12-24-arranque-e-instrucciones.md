# Arranque más rápido, instrucciones al día y menos código dormido

Estado: cerrado · Rama: feat/arranque-e-instrucciones · Tests: ./scripts/check.sh (bun + go test)
Autorización: implementación de los pedidos P1 a P9 en esta rama, elegida por Samu en el selector el 24 de diciembre. Push, PR, merge, versión e instalación personal quedan fuera.
Objetivo: Pi abre en la mitad de tiempo, el agente lee lo que toca sin contradicciones, y salen del producto el equipo de agentes y los lanzadores en bash.
Siguiente: nada en este encargo; Samu decide PR, versión e instalación.

## Pedidos

- P1 «Mejoras rápidas: arranque de Pi y Claude» → `bin/n-ein-dev`, `bin/n-ein-claude-dev`, `bin/n-ein-codegraph`. Sonda: `get_state` por RPC en este repo baja de 1.050 ms a unos 500; un proyecto sin índice lo sigue creando; un Pi de otra versión y `N_EIN_PI_BIN` se siguen comprobando; dos sincronizaciones a la vez no dejan el índice roto.
- P2 «tildes del revisor» → `previewer/src/runner.ts`. Sonda: un Pi de mentira que parte la «ñ» en dos escrituras deja «añadida» en el informe.
- P3 «suite en paralelo» → `scripts/check.sh` y la CI que lo llama. Sonda: tres vueltas seguidas en verde; una prueba que falla hace fallar la suite y dice cuál es y qué dijo.
- P4 «restos» → `pi.md`, exports sin uso, la licencia en `docs/08-pendientes.md`, el caso A24 de `docs/04-pruebas.md` y la cabecera copiada de `bin/n-ein-work`. Sonda: búsqueda de cada nombre sin consumidores.
- P5 «decisiones troceadas» → `docs/01-decisiones.md`, `docs/START_HERE.md`, `AGENTS.md` y los enlaces con ancla. Sonda: lo que se manda leer al empezar cabe en una lectura y ningún enlace queda roto; no se pierde ninguna decisión.
- P6 «vision, enrutador y reglas repetidas» → skill `vision` (preguntas por el selector), `RISK` en `pi-package/router.ts`, `pi-only.md` con las descripciones de `nein_set_task` y `nein_escalate`, y las cadenas de `previewer` en su archivo. Sonda: `tests/skills.ts` y `tests/router.ts`; «las sesiones de nein tui» no es riesgo e «iniciar sesión» lo sigue siendo; cada frase quitada, comparada con la anterior.
- P7 «Retirarlo» (el equipo de agentes) → `pi-package/agents`, `extensions/team.ts`, `launcher/src/worker.ts` y sus opciones, y quien los llama: `router.ts`, `handoff.ts`, `context-panel.ts`, `bin/n-ein-prepare-pi`, la skill `to-pi`, la lista de ficheros del instalador, tipos, tests y documentación. Sonda: los relevos en los dos sentidos, `/nein:nuevo` y el paquete instalado funcionan sin él; no se borra ningún worktree ni registro del usuario.
- P8 «Que los revise el modelo pequeño» (despliegues, publicaciones y borrados remotos, en automático) → `guard-core.ts` y sus consumidores. Sonda: `vercel deploy --prod`, `gh repo delete`, `gh pr merge`, `neonctl branches delete`, `npm publish` y `ssh host 'rm -rf …'` pasan a revisión; `gh pr view`, `vercel ls`, `npm test` y `git push` a una rama de trabajo no.
- P9 «Sí, después de lo anterior» (lanzadores en TypeScript) → `bin/n-ein-dev`, `bin/n-ein-claude-dev` y lo que comparten. Sonda: `tests/launcher.sh`, `tests/handoff-launcher.sh`, `tests/reverse-launcher.sh` y `tests/session/launcher.ts` sin cambiar lo que comprueban.

## Decisiones

- `bun compile` se queda solo en el launcher: compilar lo demás ahorra como mucho unos milisegundos, y `nein tui` compilada fijaría la versión de Pi.
- Con un índice hecho por el mismo CodeGraph, Pi no sincroniza al abrir (su herramienta lo hace en cada consulta) y Claude lo hace en segundo plano por su hook. Crear y reindexar se siguen esperando: el servidor MCP no abre un proyecto a medio reindexar.
- Las acciones remotas usan el mismo camino que un push forzado: las juzga el modelo pequeño y, si no puede, decide Samu.
- El instalador sigue en Go hasta que el compilador de Bun deje de ser experimental.
- Fuera de alcance: núcleo común de utilidades repetidas y ciclos de `session/src`; no se eligieron.

## Tareas

- [x] T1 · Arranque — `tests/launcher.sh`, `tests/handoff-launcher.sh`, `tests/codegraph-index.sh` (los tres fallan con el código anterior); Pi 1.000 → 440 ms por RPC y Claude 561 → 128 ms hasta abrirlo
- [x] T2 · Tildes del revisor — `tests/previewer-engine.ts`: un Pi que parte la «ñ» en dos escrituras (rojo con el código anterior)
- [x] T3 · Revisión de acciones remotas en automático — `tests/guard.ts` (unas 75 órdenes que se marcan y otras tantas que no) y `tests/permissions.ts`; sobre 14.318 comandos guardados marca 141
- [x] T4 · Retirar el equipo de agentes — `./scripts/check.sh` completo, con los relevos en los dos sentidos y el paquete instalado; búsqueda de cada nombre retirado sin consumidores
- [x] T5 · Suite en paralelo — tres `./scripts/check.sh` seguidos en verde, de 54 a 58 s con todo (75 pruebas en 24-26 s); con órdenes que fallan, `scripts/suite.ts` sale con 1 y enseña cuál y qué dijo
- [x] T6 · Restos — búsqueda de cada nombre sin consumidores, tipos y las pruebas de lo tocado; se quedan las funciones de perfiles de `models.ts`, que hoy solo usan sus tests (los paneles escriben con `replaceModels`)
- [x] T7 · Decisiones troceadas y ruta de lectura corta — `tests/docs.ts` (enlaces, índice completo y tamaño); comparación línea a línea con los originales: no falta ninguna; de 87 a 15 KB al empezar
- [x] T8 · Skills, enrutador y reglas repetidas — `tests/skills.ts` y `tests/router.ts` (en rojo con los textos anteriores), y las frases quitadas comparadas una a una
- [x] T9 · Lanzadores en TypeScript — las cuatro pruebas de lanzador; 25 casos comparados con los de bash (argumentos, entorno, salida, códigos y ficheros); `./scripts/check.sh` con el paquete instalado

## Registro

- 24 de diciembre, petición original: «Quiero que hagas una revision arquitectonica y que mires todo lo que se pueda mejorar en rendimiento, asi como en codigo, y en skills para un mejor funcionamiento de nein. Despues de pasar todo a typescript, se uso el bun compile para todo ??»
- 24 de diciembre, respuestas en el selector: «Rápidas e instrucciones», «Retirarlo», «Que los revise el modelo pequeño» y «Sí, después de lo anterior».
- Resultado, mediana en macOS arm64: Pi por RPC 1.000 → 360 ms; Claude hasta abrirlo 561 → 52; `nein tui` con Pi listo 822 → 534 (solo T9); suite completa en menos de un minuto; 87 → 15 KB de lectura al empezar.
- Commits: T1 `2ad1440`, T2 `b177faa`, T3 `89de81a`, T4 `42a73cb`, T5 `27d0764`, T6 `4ccab6a`, T7 `18cc8be`, T8 `c7750d2`, T9 `83d599d`.
- Comprobación final: `N_EIN_REQUIRE_CLAUDE=1 ./scripts/check.sh` y, con un candidato local, `scripts/installer-e2e.sh` (instalar, repetir, actualizar desde 0.1.0-preview.3, volver atrás y conservar los datos).
- Sin comprobar: Linux (lo hace la matriz de CI al abrir la PR) y el modelo que revisa ante una acción remota real; las pruebas usan uno de mentira.
- Pendiente, sin encargo: un núcleo común para las utilidades repetidas (ruta del hogar, escritura atómica), los ciclos de imports de `session/src` y las funciones de perfiles de `models.ts` que solo usan sus tests.
