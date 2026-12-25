# Los modos de permisos de Claude Code (24 de diciembre)

Samu pidió ver el modo bajo la entrada, un atajo para cambiarlo y que n_ein dejara de preguntar de más: «quiero que sea igual que en claude code, que tenga los mismos modos». En sus 26 sesiones guardadas, la guarda habría preguntado en 50 de 2.837 comandos, y 41 eran `rm`, casi la mitad sobre una carpeta temporal guardada en una variable. Sustituye a los [permisos de sesión del 17 de diciembre](2026-12-17-permisos-de-sesion.md).

- **Los modos son los de Claude Code** en `nein tui` y en Pi: automático, manual, aceptar ediciones y plan, con `shift+tab` y en su orden. Saltarse los permisos solo entra si la sesión se abre así. «Solo lectura» deja su sitio a plan.
- **Los modos son los de Claude Code; su aspecto, el de n_ein** (25 de diciembre: «ahora está copiado tal cual de claude»). `// AUTOMÁTICO` en lugar de `⏵⏵` y `⏸`: el color dice si avanza, se detiene o no hay permisos, y en `nein tui` las letras giran al cambiar.
- **Las sesiones empiezan en automático**, como en Claude Code desde su 2.1.283 (elegido frente a recordar el último o empezar en manual).
- **En automático, un modelo pequeño revisa solo lo que marca la guarda** (elegido frente a revisar casi todo, como Claude, y frente a reglas sin modelo). Son unos pocos comandos de cada cien. El precio: lo que la guarda no reconoce sigue pasando sin que nadie lo mire.
- **Lo que sale de esta máquina también se revisa** (el mismo 24 de diciembre, tras ver que `vercel deploy --prod` o `gh repo delete` pasaban sin mirar; elegido frente a preguntar siempre y a dejarlo como estaba). En 14.318 comandos guardados habría marcado 141, casi todos fusiones, etiquetas de versión, `main` y órdenes por SSH.
- **El que revisa no ve la salida de las herramientas**, porque ahí puede venir texto que intente convencerlo. Ve lo que dijo Samu, también al contestar preguntas, y lo que ejecutó el agente.
- **Ante la duda, pregunta.** Sin modelo, sin respuesta o con una que no se entiende decide Samu; sin interfaz, se bloquea.
- **Diferencias a propósito con Claude Code:** leer fuera del proyecto no pregunta en manual, y en «aceptar ediciones» un `rm` recursivo del proyecto sí pregunta.
- **Pi reserva `shift+tab` para el esfuerzo**, y una extensión no puede quitársela: el lanzador mueve esa función a `alt+e` en el `keybindings.json` de n_ein, salvo que ya tenga otra tecla.
