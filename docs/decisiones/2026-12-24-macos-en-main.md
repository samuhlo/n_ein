# macOS se prueba en main, no en cada PR (24 de diciembre)

GitHub dejaba sin máquina macOS a más de la mitad de los intentos: desde el 21 de diciembre, 38 de 63, quince minutos cada uno, para un trabajo de cuatro a siete. Samu preguntó por hacerlo en su homelab y, con las opciones delante, eligió «macOS solo al publicar».

- **Las PR pasan con Linux.** macOS y la comparación de paquetes corren en main tras fusionar, y el tag publica esos bytes: una cola por versión en vez de dos.
- **Precio aceptado:** un fallo que solo se ve en macOS aparece ya en main. Antes de fusionar algo delicado se puede lanzar a mano sobre la rama.
- **Descartado por ahora: un runner propio en su Mac mini.** El repositorio es público y una PR ajena podría ejecutar código en esa máquina; pediría usuario aparte, aprobar los checks de toda PR externa y limpiar tras cada job.
