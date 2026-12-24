# Permisos de sesión y launcher (17 de diciembre)

Los modos los sustituyen desde el 24 de diciembre [los de Claude Code](2026-12-24-modos-de-permisos.md).

Los permisos de Pi y `nein tui` duran solo en la sesión abierta. Samu eligió preguntar, automático para limpieza local acotada y solo lectura con consultas de terminal cerradas, en lugar de omitir todos los avisos o prohibir hasta `git status`. La política se aplica en las llamadas de herramientas de Pi: Go muestra el selector y su estado, no mantiene otra lista de permisos. `/clear` abre una sesión nueva sin borrar la anterior. `/modelos` es el nombre del panel y `/permisos` no altera el enrutado de modelos.

Se descarta integrar Codex como runtime y desaparece su fila reservada en la portada. El proveedor `openai-codex` de Pi sigue disponible con sus modelos y cuotas.
