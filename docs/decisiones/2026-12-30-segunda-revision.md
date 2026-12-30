# La segunda revisión mira solo lo nuevo (30 de diciembre)

Revisar otra vez una rama tras corregirla repetía la rama entera: en la del revisor por riesgo, 9,7, 15,2 y 14,2 minutos. Samu eligió que lo normal sea mirar lo nuevo, y la rama entera solo si se pide.

- **Lo nuevo es lo posterior a la última revisión terminada:** sus commits, a quién alcanzan, los hallazgos abiertos y lo que quedó pendiente. La suite pasa entera. El resto de la rama sigue en la copia, como contexto.
- **La entera se pide** con `review --full` o diciéndoselo al agente. Sale también al repetir los mismos commits, donde no hay nada nuevo, y cuando no se puede comparar: la base cambió (se trajo `main`) o ninguna revisión anterior sigue dentro de la rama.
- **«Qué cambia» enseña lo nuevo primero** y detrás el recorrido anterior de lo que no ha cambiado. La cabecera dice desde qué commit mira.
- **En la cola manda lo más amplio:** si alguien pidió la rama entera, la que ocupe su sitio también lo será.
- **Las cadenas no cambian:** ya fijan sus tramos y su integración.

Medido con Astra en la rama del revisor por riesgo, dos casos: entera, 14,2 min y 4,92 $ (estimados); lo nuevo tras un cambio grande (33 ficheros), 13,6 min y 3,33 $; lo nuevo tras diez arreglos (18 ficheros), 9,5 min y 2,35 $. En el primero volvió a encontrar ocho de los diez hallazgos de la entera y añadió tres.

Lo que se deja de ver: en las 11 segundas revisiones guardadas sobre la misma base, de 38 hallazgos nuevos, 32 citaban código cambiado desde la anterior y 6 solo código que ya estaba y se había pasado por alto. Descartado pasar sola a entera cuando lo nuevo es mucho: tarda lo que no se espera.
