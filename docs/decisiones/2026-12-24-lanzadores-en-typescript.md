# Los lanzadores de Pi y Claude, en TypeScript (24 de diciembre)

Con la revisión de arquitectura delante, Samu eligió pasarlos después de las mejoras rápidas, frente a esperar al instalador y a dejarlos en bash. Eran 462 líneas de bash con JavaScript incrustado que nadie comprobaba con tipos.

- **`bin/` conserva las entradas**, en bash y sin lógica: buscan el Bun gestionado y ejecutan `launcher/src/open`. Bash sigue siendo lo único que se puede suponer antes de tener Bun.
- **`nein tui` prepara Pi en su propio proceso.** Antes la interfaz y el lanzador eran dos, y se pasaban argumentos y entorno por ficheros. Ahora se pinta primero y prepara después. Al reabrir tras un fallo de preparación se vuelve a preparar: antes se habría abierto sin el hogar de n_ein.
- **Se cortan y se avisan mejor las señales:** cerrar la terminal pasa la señal al agente y espera a que guarde.
- **Sin compilar.** `bun compile` se queda solo en el launcher: en lo demás ahorra unos milisegundos, y en `nein tui` fijaría la versión de Pi dentro del binario.
- **Comprobado contra los de bash** antes de retirarlos: 25 casos con los mismos argumentos, entorno, salida, códigos y ficheros. Medido en macOS arm64, mediana: Pi por RPC, 480 → 360 ms; Claude hasta abrirlo, 189 → 52; `nein tui` con Pi listo, 822 → 534, y su primer fotograma, 140 → 106.
- **Precio:** mientras Pi o Claude están abiertos queda detrás un proceso de Bun en lugar de uno de bash, unos 16 MB más. En `nein tui` hay uno menos.
- **`bin/n-ein-prepare-pi` sigue en bash:** lo ejecuta Claude durante el relevo y es corto.
