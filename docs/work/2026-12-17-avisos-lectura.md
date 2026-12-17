# Avisos y lectura antes de la 0.12

Estado: activo · Rama: feat/permisos-012 · Tests: scripts/check.sh
Autorización: implementar y probar en local, sin publicar, cambiar la instalación personal ni mandar avisos reales al móvil.
Objetivo: ver cuándo ein espera o acaba y poder leer la conversación sin perder el borrador ni responder sin querer.
Siguiente: comprobar la suite y el paquete de la misma preview en una copia limpia.

## Pedidos

- «si le doy a la flecha no va, me mete el texto anterior» → teclado del editor de nein tui: ↑/↓ desplazan el chat al borde del borrador; Ctrl+P/N conserva el historial y recupera el borrador. Comprobar edición multilínea y menús.
- «una tecla para colpasar las preguntas» → panel de nein tui: Tab pliega y recupera opción y texto; comprobar lectura, Enter inerte, Esc seguro y vencimientos.
- «Los avisos en herdr no estan funcionando bien, y menos por ssh. Esto tambien fallaria con moshi» → Pi y nein tui: receptor local simulado de Herdr, foco y estado; Moshi opcional sin texto de chat. Verificar inicio, espera de pregunta o permiso, vuelta y final sin duplicados, con y sin SSH. Distinguir entrega local de recepción en el teléfono.

## Decisiones

- Herdr debe avisar en segundo plano y mostrar el estado del panel. La extensión externa ignora RPC y en preview no hay lista de extensiones. No cambiar archivos externos ni duplicar hooks.
- Claude Code queda fuera. Se mantiene la versión local 0.12.0-alpha.1, sin publicación.

## Tareas

- [x] T1 · Lectura e historial en el editor — HistoryRecalls, ArrowsRead y ShiftArrows en rojo y verde; Slash y FileMenu.
- [x] T2 · Plegado de preguntas — FoldedQuestion, FoldKeepsText y TimedQuestion en rojo y verde; go test ./internal/tui.
- [x] T3 · Avisos en Pi y sesión propia — tests/launcher.sh, tests/alerts.ts tres veces (RPC, foco, privacidad, fallo de receptores), Pi por PTY con permiso y socket de prueba; moshi-hook 0.3.21 en sandbox con receptor local.
- [ ] T4 · Revisar, comprobar la suite y empaquetar. Blocked by: T1, T2, T3.

## Registro

Otra cosa para corregir, antes de lanzar la version nueva. Los avisos en herdr no estan funcionando bien, y menos por ssh. Esto tambien fallaria con moshi. Y luego me di cuenta por ejemplo, que mcuhas veces, despues de una explicacion larga, me da preguntas, y es incomodo. Deberia haber una solucion, como una tecla para colpasar las preguntas y poder leer antes el resumen ( o atajo ). Tambien por ejemplo, ahora estoy escribiendo y si quiero revisar algo de mas arriba si le doy a la flecha no va, me mete el texto anterior ( esto no tiene mucho sentido en el agente, porque no le vas querer poner el mismo texto anterior, esta bien para terminales y repetir comandos, pero aqui sobra yo creo, se puede dejar con algun atajo ). Haz una valoracion y miramos los cambios
