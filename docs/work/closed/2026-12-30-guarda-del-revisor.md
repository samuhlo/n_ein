# La guarda y la cola del revisor

Estado: cerrado · Rama: fix/guarda-del-revisor · Tests: `./scripts/check.sh`
Autorización: «Sí, los tres, en una rama aparte» y «Los ocho, en la PR #74» (30 dic). Sin fusionar.
Objetivo: corregir los once fallos que Astra encontró al medir la revisión incremental y que siguen en `main`.
Siguiente: ninguno.

## Pedidos

- P1. El revisor no lee ni escribe fuera de su copia escriba la ruta como la escriba (`file://`, `~`, otra grafía, mayúsculas en macOS) → herramientas `read`, `grep`, `find`, `ls`, `write` y `edit` de Pi → `tests/previewer-private.ts`, con las herramientas reales.
- P2. `~/.config/git/credentials` no se lee; el resto de esa carpeta, sí → suite, sondas y modelo.
- P3. El script de ejemplo de `npm init` en la base no cuenta como una suite rota → `tests/previewer-suite.ts`.
- P4. La suite de una rama no puede cambiar un programa instalado a través de una caché compartida, ni dejar un paquete alterado para la próxima instalación → cachés propias en `~/.n_ein/cache/previewer`.
- P5. Una petición antigua que tarda en arrancar no le quita el turno a la más nueva → `tests/previewer-background.ts`.
- P6. Una carpeta propia de Pi o Claude dentro de otra abierta sigue cerrada.
- P7. En Linux, las herramientas de leer del modelo no ven en `/proc` el entorno de otros programas → comprobado en Ubuntu 24.04, donde antes se leía.
- P8. Dos peticiones de los mismos commits pagan una revisión, aunque una acabe mientras la otra se prepara.
- P9. Lo que una orden de Pi dejó en segundo plano se va con él.
- P10. `bun run --silent` con un archivo que la base no tiene es un fallo sin comparar, no heredado.
- P11. Un archivo de pruebas con acentos en el nombre se ejecuta.

## Decisiones

- **Cachés propias, y las del usuario en solo lectura.** Cerrar solo la de Bun dejaba el mismo hueco en npm y Go. Cuesta una descarga la primera vez.
- **En la cola manda cuándo se pidió,** y se decide en la operación que empieza la revisión. La hora viaja con quién la lleva, sin cambiar el esquema del almacén. Una hora futura (un reloj que se atrasó) no manda.
- **La guarda repite cómo interpreta Pi las rutas** y rechaza lo que no entiende: sus herramientas de archivos corren fuera del aislamiento.

## Registro

- `check.sh` en verde fuera y dentro del aislamiento; las seis pruebas del revisor, en Ubuntu 24.04; las sondas de Astra de los once, sin reproducirse. Tres sondas de antes necesitaron la hora de la petición, que ahora es obligatoria.
