# El revisor entrega la selección a `nein tui` sin pasar por Herdr (21 de diciembre)

Samu pulsó `a` con cinco hallazgos marcados y no llegaron («al darle al boton para pasar a nein los fallos encontrados no los pasa»). El panel de origen seguía abierto con `nein tui`, pero `herdr agent get` respondía `agent_not_found`: la entrega dependía de que Herdr reconociera ese panel como agente, y eso depende a su vez de los avisos que la sesión le envía. Samu aceptó («Dale») que el revisor hable directamente con la sesión que lo abrió.

- **`nein tui` escucha en un socket Unix privado** (directorio `0700` en el temporal, un socket por terminal) y lo pasa a Pi como `N_EIN_REVIEW_SOCKET`. Al abrir el revisor desde esa sesión se apunta junto al panel, con el id de la conversación abierta.
- **Por el socket no viaja texto libre.** El revisor dice rama o cadena e idioma; la frase la compone quien escucha.
- **Las comprobaciones no se relajan, se afinan:** mismo panel, mismo repositorio, rama revisada, la conversación que pidió la revisión (se pregunta a Pi, no al carril), sin turno ni pregunta abiertos y sin un mensaje a medio escribir. Se comprueba al preguntar y otra vez al entregar; si la respuesta no llega a tiempo, no se entrega después.
- **Herdr sigue siendo el camino del resto** (Pi en su interfaz, Claude) y el de un panel donde `nein tui` ya cerró, como tras un relevo a Claude.
- Descartado: entregar a otra sesión del mismo repositorio que Herdr sí reconozca. Aplicaría la selección en una conversación que no la pidió.
- No se averiguó por qué Herdr no reconocía aquel panel. Hipótesis sin comprobar: una sesión abierta antes de la 0.12, cuando `nein tui` aún no informaba a Herdr. La causa se encontró el 22 de diciembre, en la decisión siguiente.
