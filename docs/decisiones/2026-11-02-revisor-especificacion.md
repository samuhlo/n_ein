# p_reviewer: especificación, pendiente y comprobaciones del proyecto (2 de noviembre)

Tras usarlo en anaco-ob, Samu pidió que viera el `WORK.md` ignorado por git, que no presentara la rama como todo el trabajo, que no llamara pendiente a un skip esperado y que ejecutara las e2e documentadas. Decisiones:

- El motor lee el `WORK.md` del árbol de trabajo solo si no está en el head y el árbol está en lo revisado, y lo pasa como dato fechado en el prompt, nunca a la copia. Sin él, el informe dice «sin especificación».
- No hay canal aparte para el trabajo fuera del repositorio: `WORK.md` ya es la única guía del encargo y el de anaco-ob registraba el vault. El revisor nombra esas entregas como no revisadas.
- `gaps` es lo que el usuario aún debería comprobar, con motivo y comando; las omisiones que la suite declara esperadas van aparte.
- No se abre el sandbox para las e2e. En anaco-ob fallaban por `.venv`/driver ignorados y por escribir en `~/.mozilla`; reconstruyendo eso en la copia y con un `HOME` temporal pasaron dentro del sandbox. La guía enseña ese camino y las capturas se guardan con la revisión.

Evidencia y tareas en `WORK.md` de la rama `feat/revisor-contexto`.
