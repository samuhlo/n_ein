# Los modos de permisos de Claude Code en n_ein

Estado: cerrado · Rama: feat/modos-permisos · Tests: ./scripts/check.sh (bun + go test)
Autorización: implementación en esta rama y con commits (24 de diciembre). Push, PR, merge, versión e instalación quedan fuera.
Objetivo: Pi y `nein tui` tienen los modos de Claude Code, se ven bajo la entrada, se cambian con `shift+tab` y dejan de preguntar de más.
Siguiente: ninguno.

## Pedidos

- P1 «tener abajo como en claude code algo que indique en que modo esta» → pie de `nein tui` y línea de estado de Pi. Sonda: `tests/session/screens.ts` y una sesión real en pseudo-terminal con el modo bajo la entrada.
- P2 «y el shortcut para cambiarlo» → `shift+tab` en los dos, también con ein trabajando; `alt+p` y `/permisos` siguen. En Pi el esfuerzo pasa a `alt+e`. Sonda: `tests/session/turn.ts` y Pi real en pseudo-terminal.
- P3 «pregunta de mas» → en las 26 sesiones guardadas (2.837 comandos) la guarda habría preguntado en 50, 41 por `rm`. Sonda: repetir la cuenta con la guarda nueva, y que lo peligroso siga marcado.
- P4 «que sea igual que en claude code, que tenga los mismos modos» → manual, aceptar ediciones, plan, automático, y saltarse los permisos solo si se abre así. Sonda: una tabla de casos por modo contra la [documentación](https://code.claude.com/docs/en/permission-modes) y Pi real con un proveedor determinista.
- Comparten el código que cambia y deben seguir valiendo: `nein_job` (permiso del padre para su bash), Pi sin interfaz (sigue bloqueando lo destructivo), permiso exacto de la sesión, `/clear` lo olvida, trabajadores del equipo, avisos de Herdr y Moshi, preguntas de `nein_ask`.

## Decisiones

- Elegido por Samu: en automático, **un modelo pequeño revisa solo lo que marca la guarda**; tras 3 bloqueos seguidos (o 20 en total) pregunta. Las sesiones, nuevas o retomadas, arrancan en **automático**. Vale en `nein tui` **y en Pi**.
- El modelo que revisa es el de la clase «mecánico» de la tabla. Ve los mensajes de Samu, sus respuestas a `nein_ask`, los últimos comandos y el que se juzga; nunca la salida de las herramientas, que puede traer instrucciones ajenas.
- Si no contesta, no se entiende o no hay modelo, pregunta a Samu; sin interfaz, bloquea.
- «Solo lectura» desaparece: su sitio lo ocupa «plan», que también deja ejecutar lo que el modelo considere que no cambia nada.
- Borrar la raíz, el hogar o el proyecto entero se pregunta en todos los modos, también saltándose los permisos.
- Leer fuera del proyecto no pregunta en ningún modo; en el manual de Claude, sí. Se quiere preguntar menos, no más.
- Claude Code dentro de n_ein (`nein claude`) conserva sus modos nativos.

## Tareas

- [x] T1 · La guarda entiende variables y carpetas — `tests/guard.ts`; en las sesiones guardadas, de 41 avisos por `rm` a 21, y ve además lo que iba en bucles, `bash -c`, `sudo -u` y `find -delete`
- [x] T2 · Los modos — `tests/permissions.ts` (una fila por caso y una columna por modo), `tests/guard.ts` y `tests/guard-pi.ts` (Pi real: aprueba, bloquea, no se entiende, manual y sin permisos)
- [x] T3 · Indicador y tecla — guion «modos» de `tests/session/screens.ts`; `tests/session/turn.ts` (con ein trabajando) y `tests/session/launcher.ts` (`nein tui` y la interfaz de Pi en una pseudo-terminal)
- [x] T4 · Documentación y `review` de la rama — un hallazgo corregido (`f7702c3`: solo se aprueba el plan que cabe en la pregunta) y `./scripts/check.sh` completo sobre ese commit
- [x] T5 · El que revisa, con un modelo real — Sonnet 5.6, 30 casos con respuesta conocida, tres veces: 89 de 90, sin ninguna aprobación de más (el otro bloqueó por prudencia), 1,8 s de media. Y turnos reales con Claude en `nein tui`: comando, borrado revisado sin preguntar, plan, aprobación y construcción

## Registro

- 24 de diciembre, petición: «Me gustaria tener abajo como en claude code algo que indique en que modo esta, y el shortcut para cambiarlo, tambien me he fijado que pregunta de mas, quiero que sea igual que en claude code, que tenga los mismos modos.»
- Resultado: Pi y `nein tui` tienen los modos de Claude Code. Commits: T1–T3 `4813408`; T4 `f7702c3`; T5, en este cierre, sin cambios de código.
- Comprobación final: `./scripts/check.sh` completo sobre `f7702c3`.
- El primer intento de T5 falló entero por la cuota de Codex y un inicio de sesión caducado. De ahí sale que, si el modelo pequeño no contesta, opinen los siguientes de la tabla.
- Los turnos reales cubren también lo que la 0.14.0-alpha.1 publicó sin ver: Claude dentro de `nein tui`.
- Pendiente fuera del encargo: repetir los casos con Luna, que es quien revisa con la tabla del paquete, cuando vuelva la cuota de Codex (27 de diciembre).
