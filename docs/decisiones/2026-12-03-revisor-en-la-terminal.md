# p_reviewer en la terminal (3 de diciembre)

Desde el 23 de diciembre la TUI está en TypeScript, en el mismo proceso que el almacén ([decisión](2026-12-23-de-go-a-typescript.md)): de aquí siguen vigentes el producto y su comportamiento, no el lenguaje ni el canal `serve --stdio`.

Samu trabaja casi siempre por SSH en el Mac mini, dentro de Herdr, y la web del revisor le resultaba incómoda: escuchaba en 127.0.0.1 con un puerto aleatorio y solo aceptaba ese nombre, así que por SSH pedía un túnel que caducaba con cada arranque. Pidió el revisor en Go, con la estética y las teclas del launcher, abierto en una pestaña de Herdr, y mejor comunicación con n_ein. Tras el plan respondió «1 1 Si 2 recomendacion 3 recomendacion. Hazlo». Decisiones:

- **Go pinta, TS sigue siendo dueño de los datos.** La TUI (`go/internal/reviewer`) habla por JSON en líneas con `n-ein-previewer serve --stdio`; TS conserva el almacén, su esquema, la composición de la vista, el motor y el traspaso. Descartados: que Go leyera SQLite (dependencia nueva y reglas duplicadas) y reutilizar la API HTTP (mantenía el puerto y el token).
- **La web se retira en la misma entrega,** también su servidor, su token y su comprobación en `doctor`.
- **Dónde se abre:** con terminal delante, en el sitio; sin ella (el agente, los comandos de Pi y Claude), en una pestaña nueva de Herdr con foco, o en la que ya enseña esa rama; fuera de Herdr se dice qué escribir. Nunca una ventana gráfica: por SSH saldría en la otra máquina.
- **`a` devuelve la selección al agente** que pidió abrir el revisor: tras confirmar, escribe «aplica la revisión» en su panel, solo si sigue habiendo un agente, libre y en el mismo repositorio. Si no, lo explica y copia la frase. Ampliado el 21 de diciembre: [`nein tui` la recibe por su propio canal](2026-12-21-entrega-del-revisor.md).

Detalle en la [guía](../guia.md) y en [su encargo](../work/closed/2026-12-03-revisor-terminal.md).
