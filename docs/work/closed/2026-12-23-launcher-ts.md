# El launcher en TypeScript

Estado: cerrado · Rama: feat/launcher-ts · Tests: ./scripts/check.sh (bun + go test)
Autorización: implementación del launcher en TypeScript y retirada del de Go, con commits en ramas de trabajo y sin esperar a que Samu lo pruebe (23 de diciembre). El instalador se queda en Go. Push, PR, merge, versión e instalación personal quedan fuera.
Objetivo: `nein` abre la misma portada, vistas y órdenes, escritas en TypeScript sobre las reglas que ya comparten Pi y Claude.
Siguiente: nada en este encargo; Samu lo prueba al sacar versión.

## Pedidos

- P1 «Después, el launcher en TypeScript, con el mismo método» → portada, Estado, Configuración, Sesiones, Sistema, avisos de versión, novedades y vuelta atrás. Sonda: los mismos guiones y los mismos proyectos en los dos, sin una celda ni un dato distinto; después, pantallas guardadas.
- P2 «El instalador se queda en Go por ahora» → `n-ein-install` solo cambia para empaquetar y comprobar el launcher nuevo. Sonda: sus tests y el smoke del paquete.
- Lo que comparte el código que cambia y debe seguir valiendo:
  - `nein --project X --runtime pi|claude -- …`, `--view`, `--once`, `--no-intro`, `tui`, `previewer`, `work`; lo que se imprime al salir de Pi y Claude para retomar. Sonda: `tests/launcher-ui/open.ts` y el smoke.
  - `--worker-host` y `--worker-probe`, que usa el equipo de agentes: el bloqueo del árbol se hereda y sobrevive a la muerte del supervisor. Sonda: `tests/agents-*.ts` sin cambiar lo que comprueban.
  - Una instalación con un launcher anterior se actualiza a esta, y esta puede volver a la anterior: el instalador busca `bin/n-ein` en las dos.
  - El launcher abre aunque Pi no esté: es desde donde se ve qué falta y se vuelve atrás.

## Decisiones

- No depende de Pi: la terminal es propia y pequeña, porque solo necesita teclas y pintar filas.
- Lo que hoy está repetido en Go (documento de trabajo, modelos, idioma, sesiones, marca) sale de los núcleos de TypeScript.
- Lo que depende de otros programas se pregunta a la vez, no uno detrás de otro.
- **Compilado sobre el Bun de n_ein** (`--no-compile-runtime`), elegido por Samu el 23 de diciembre con las medidas delante: 145 ms hasta la portada, 154 ms sin compilar, 822 ms el de Go. Lo que sale solo lo abre el Bun que lo compiló, así que se compila con el que fija `runtime.json`, el paquete lleva también el código y `bin/n-ein` recurre a él con cualquier otro Bun. `doctor --runtime` exige que abra.
- El launcher usa el paquete de su `bin/n-ein`, no `N_EIN_ROOT`: dentro de una sesión, el de un checkout enseñaba la instalación.
- Donde Go falla no se copia: buscando, el espacio no se escribía y `ctrl+c` no salía; sin versión fijada, Pi y CodeGraph decían venir de una variable que nadie había puesto. Al salir, el código es el de lo que se abrió.

## Tareas

- [x] T1 · Datos — `bun tests/launcher/parity.ts 6000`: 7 proyectos leídos igual que en Go; `tests/launcher/state.ts` (idioma, sesiones y versiones nuevas contra un GitHub local)
- [x] T2 · Portada y vistas — la misma orden: 6.020 guiones y 329.507 pantallas sin una celda distinta; `tests/launcher/screens.ts`
- [x] T3 · Órdenes, trabajadores y bloqueo del árbol — `tests/launcher/open.ts` (pseudo-terminal), `tests/launcher/worker.ts` y `tests/agents-*.ts` sobre `bin/n-ein`
- [x] T4 · Entrada y paquete — `scripts/smoke-package.sh`: el paquete instalado abre el programa compilado y, con otro Bun, su código; tests del instalador (empaquetar y `doctor`)
- [x] T5 · Retirar el de Go — `./scripts/check.sh` completo; en Linux arm64 (contenedor Ubuntu 24.04), pantallas, datos, trabajadores, órdenes y el programa compilado; 31 guiones en `tests/launcher/screens/` y 7 proyectos en `tests/launcher/data/`

## Registro

- 23 de diciembre, petición: «Después, el launcher en TypeScript, con el mismo método.» Y, con las medidas delante: «Compilado sobre el Bun de n_ein».
- Resultado: `nein` abre el launcher en TypeScript, igual que el de Go y en 0,15 s en vez de 0,82. Commits: T1–T4, `feat(launcher): el launcher en TypeScript, igual que el de Go`; T5, `refactor(launcher)!: retirar el launcher de Go`.
- Comprobación final: `./scripts/check.sh`; un candidato local con `build-release.sh` y `installer-e2e.sh` (instalar por curl, repetir, actualizar desde 0.1.0-preview.3, volver atrás y conservar los datos); 20 vistas de proyectos reales idénticas byte a byte al launcher instalado.
- En Linux, la lectura de datos encontró un Claude que no debía: `Bun.spawn` busca con el PATH con el que arrancó, no con el actual, y se saltaba las dependencias gestionadas. En macOS lo tapaba el Claude del sistema.
- Pendiente fuera del encargo: Linux x64 con el Bun *baseline* que fija `runtime.json` (aquí se probó arm64); lo hace la matriz de CI al subir la rama, y `installer-e2e.sh` exige allí que se abra el programa compilado.
