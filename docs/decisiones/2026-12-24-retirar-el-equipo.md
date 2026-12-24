# El equipo de agentes sale del producto (24 de diciembre)

Con la revisión de arquitectura delante, Samu eligió «Retirarlo» frente a conservarlo desactivado.

- **El motivo es el coste de tenerlo sin usarlo:** 3.720 líneas con sus pruebas, unos 24 segundos de suite y una pieza más que comprobar con cada Pi nuevo, para algo apagado desde el 7 de octubre y sin un solo registro de uso en sus proyectos.
- **Sale entero:** `nein_team`, sus instrucciones, los trabajadores y el bloqueo de árbol del launcher (`--worker-host`), y el apartado de frentes pendientes de los relevos. El código está en Git hasta `v0.14.0-alpha.2`.
- **Se conserva lo aprendido:** el [plan](../10-paralelismo.md), sus bancos y lo que mejoró del recorrido directo. n_ein no borra worktrees ni registros que un equipo hubiera dejado.
