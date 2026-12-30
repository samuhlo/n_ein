# Bun 1.5, `bun compile` y una interfaz de sesión en TypeScript

Fechas: 21 y 22 de diciembre de 2026. Preguntas de Samu: con el compilador de TypeScript a código máquina de Bun 1.5, ¿qué tal sería pasar todo n_ein de Go a Bun + TypeScript, con qué ventajas e inconvenientes, y se podría migrar sin problemas? Y después: ¿dejar el launcher en Go y pasar el resto?

Estado: investigación con dos pruebas medidas y un prototipo desechable, corregida y ampliada el 23 de diciembre ([medidas](#medidas-del-23-de-diciembre)). Ese día Samu decidió [pasar a TypeScript por fases](../decisiones/2026-12-23-de-go-a-typescript.md); lo que sigue es lo que se sabía antes de decidir.

## Respuesta corta

- **Migrar todo n_ein ahora: no.** El compilador es experimental, tiene días, y en launcher e instalador no mejora lo que Go ya da.
- **El 41 % de n_ein es TypeScript** (corregido el 23 de diciembre: el 70 % que decía aquí contaba `node_modules`). En Go hay cuatro piezas, y solo en una cambia el resultado al pasarla a TS: la interfaz de sesión (`nein tui`).
- **Esa pieza sí gana en TS, y no por el compilador.** Con el SDK de Pi dentro del proceso y `pi-tui`, una interfaz propia reutiliza los componentes de Pi y las extensiones de n_ein que hoy se repintan en Go porque no cruzan el RPC. El prototipo lo comprobó.
- **«Pasar a TS» y «usar `bun compile`» son dos decisiones.** Todo el TS de n_ein corre hoy con Bun sin compilar.

## Bun 1.5 y `bun compile`

Fuentes, consultadas el 21 de diciembre: [bun.com](https://bun.com/), [post de Bun 1.5](https://bun.com/blog/bun-v1.5), [documentación del compilador](https://bun.com/docs/compiler/aot) y su [página de compatibilidad](https://bun.com/docs/compiler/compatibility). Lo marcado como «observado» sale de ejecutar Bun 1.5.0 en esta máquina.

- Bun 1.5 se publicó el 18 de diciembre de 2026 (listado del blog).
- `bun compile` equivale a `bun build --compile --aot`. Genera código máquina para cada función alcanzable, paquetes npm incluidos, y lo añade a una copia del runtime; el ejecutable corre sin JIT (documentación).
- Estado: «Ahead-of-time compilation is experimental» (documentación). Observado: `bun compile --help` lo marca `(EXPERIMENTAL)`, igual que `--trim`.
- En producción: el post dice que Claude Code lo usa desde la 2.1.339, con un 40 % menos de memoria y CPU y un 20 % menos de arranque.
- No compila de forma cruzada: «`bun compile` only builds for the platform it runs on». Para otra plataforma hay que usar `--no-aot --target`, que da un ejecutable con JIT (documentación y compatibilidad).
- Un error de tipos detiene el build, y nada se guarda en caché entre builds (documentación). Observado en el prototipo: dos errores de tipo lo pararon.
- El código generado en tiempo de ejecución (`eval`, `new Function`, `node:vm`) se interpreta. Por eso zod 4, ajv y Elysia van lentos (compatibilidad).
- No se pueden reemplazar la mayoría de métodos nativos ni enganchar el cargador de módulos; tampoco hay breakpoints en el ejecutable por defecto (post y compatibilidad).
- `import()` solo carga código incluido en el build, salvo con `--aot-allow-code-from-disk`, que lo hace «larger and slower» (documentación).
- `--trim` quita las API de Bun y Node que el programa no llama.
- Cifras del post, Linux x64: un hola mundo ocupa 160,5 MB con `bun build --compile`, 69,5 MB con `bun compile` y 19,4 MB con `bun compile --trim`. Un servidor Express arranca en 22 ms frente a 78 ms con JIT; ya caliente, el compilado es un 11 % más lento.
- Cambios incompatibles de 1.5 que tocarían a n_ein al subir: `bun build` pasa a producción por defecto, y las aserciones asíncronas de `bun test` (`.resolves`, `.rejects`, `toThrow()`) necesitan `await` (post, «Upgrading to 1.5»).
- Hueco: la documentación no habla de TTY, modo raw ni PTY. Observado en el prototipo: una TUI compilada entra en modo raw y pantalla alterna y recibe teclas y ratón.
- OpenTUI: `@opentui/core` seguía en la 0.5.12 a primeros de diciembre, según el listado de npm visto a través de una búsqueda; no abrí la página. Es la misma 0.5 que se anotó el 29 de septiembre.

## n_ein a 21 de diciembre

Medido en el commit `e3af390`, contando líneas con `wc -l`.

| Pieza en Go | Líneas sin tests |
|---|---|
| Launcher (`go/cmd/n-ein`) | 2.534 |
| Instalador (`go/cmd/n-ein-install`) | 2.769 |
| Interfaz de sesión (`go/internal/tui`) | 7.750 |
| Motor de la sesión (`go/internal/engine`) | 1.241 |
| TUI del revisor (`go/internal/reviewer`) | 3.450 |
| Resto de `go/internal` | 1.429 |
| **Total** | **19.173**, más 12.264 de tests |

- TypeScript: 10.168 líneas en `pi-package` y 3.132 en `previewer`, contando solo archivos versionados.
- `pi-package` corre dentro de Pi y no se compilaría: `bun compile` no le aporta nada.
- Binarios de Go en macOS arm64: `n-ein` 14,7 MB y `n-ein-install` 10,6 MB.
- Bun ya es dependencia en ejecución: `bin/n-ein-work` y `bin/n-ein-previewer` hacen `exec bun archivo.ts`.
- `go/internal/tui`, `go/internal/reviewer` y `go/cmd` suman 661 usos de `tea.` y `lipgloss.` (`rg -c`): la TUI no se porta, se reescribe contra otro modelo de pintado.
- `candidate.yml` ya compila con una matriz de sistemas, así que la falta de compilación cruzada molesta poco.

## Prueba 1: compilar las CLI que ya son TypeScript

21 de diciembre, macOS arm64, Bun 1.5.0 descargado en una carpeta temporal sin tocar el Bun instalado (1.3.14). Arranque: mediana de 30 o 40 ejecuciones. Los scripts de medida eran temporales y no se conservan.

| Qué | Tamaño | Arranque |
|---|---|---|
| `n-ein` en Go, con toda la TUI | 14,7 MB | 15,4 ms (`-h`) |
| Hola mundo, `bun compile --trim` | 18,6 MB | 5,9 ms |
| `n-ein-work`, `bun compile` | 59,8 MB | sin medir |
| `n-ein-work`, `bun compile --trim` | 53,8 MB | 7,9 ms |
| `n-ein-work`, `--no-aot` | 133 MB | 10,0 ms |
| `n-ein-work` hoy (`bun archivo.ts`, 1.3.14) | sin binario | 15,9 ms |
| `n-ein-previewer`, `bun compile --trim` | 52,1 MB | sin medir |

El arranque de `n-ein-work` se midió con una opción inválida, para que solo cuente arrancar y leer argumentos.

- Las dos CLI compilaron sin cambios en menos de un segundo, y `status` dio la misma salida que hoy.
- En `status` real la diferencia se diluye (56 ms frente a 68 ms): el tiempo se va en el trabajo, no en arrancar.
- El recorte casi no actúa porque `pi-package/workspace/server.ts` llama a `Bun.build()` en ejecución, y eso obliga a dejar el empaquetador dentro.
- Memoria pico en `status`: 33,8 MB compilado, 58,5 MB con `bun archivo.ts`; 15,2 MB el binario Go con `-h`.
- El compilador avisó de tres archivos sin tipos en `n-ein-work`.

Lectura: sustituir el launcher por TS compilado daría binarios unas 3,5 veces más grandes sin ganancia visible.

## Prueba 2: prototipo de `nein tui` en TypeScript

22 de diciembre, con el Pi 1.10.0 instalado en `~/.n_ein/runtimes/pi/`. Código en la rama `prototype/tui-ts` (commit `920f33c`, salida de `fix/herdr-nein-tui`), que no se fusionó y se borró el 30 de diciembre, con la versión definitiva ya en uso. Trabaja en un proyecto y un hogar temporales con el proveedor determinista de los tests (`tests/fixtures/tui-provider.ts`): no gasta inferencia.

### Por qué esta pieza es distinta

La [investigación del 10 de diciembre](2026-12-10-pi-bajo-tui-go.md) lista lo que no cruza el RPC de Pi, y todo eso está hoy repintado en Go: recibos de herramientas, banner, TODO, paneles de modelos y acciones. Además `nein tui` duplica el tema `ein` en `go/internal/brand`, tiene su propio Markdown, resaltado y tablas, y el reconocimiento de títulos `// NNN` existe dos veces (`headings.ts` y `markdown.go`), como recoge la [decisión del 11 de diciembre](../decisiones/2026-12-11-nein-tui.md).

Pi ofrece lo necesario para no duplicarlo (fuente: paquetes de Pi 1.10.0 instalados):

- Un SDK dentro del proceso: `createAgentSession` (`pi-coding-agent/docs/sdk.md`).
- `pi-tui` con `TuiAltScreen`, `VStack`, `HStack`, `ScrollView` y ratón (`pi-tui/README.md`).
- Sus propias piezas de pantalla, exportadas desde `pi-coding-agent`: `AssistantMessageComponent`, `ToolExecutionComponent`, `UserMessageComponent`, `ExtensionSelectorComponent`, `FooterComponent`, selectores de modelo y sesión, `renderDiff`, `highlightCode` e `initTheme` (`dist/index.d.ts`).

### Qué funcionó

Observado en una terminal virtual de 140×42, sin compilar y compilado:

- Unas 270 líneas montan conversación con desplazamiento, carril a la derecha, editor, pregunta y pie.
- Cargan sin cambios `banner.ts`, `todo.ts`, `tools-view.ts` y `headings.ts`: el banner de n_ein sale como cabecera, el TODO en el carril, los recibos de una línea en la conversación y el título `// 001` en amarillo.
- Markdown, tablas, bloques de código y el panel de preguntas son los componentes de Pi.
- Un turno completo dentro del proceso: pensar, texto, `bash` con permiso previo, resultado y cierre.
- La rueda desplaza la conversación con el carril fijo; el carril se oculta a 90 columnas y vuelve a 140.

### Medidas

macOS arm64. Tiempo hasta que la pantalla está pintada con el carril y el TODO cargados, medido con una pseudo-terminal real; mediana de 8 ejecuciones.

| Variante | Pantalla pintada | Memoria pico | Tamaño |
|---|---|---|---|
| `bun main.ts` (Bun 1.3.14) | 329 ms | 201 MB | sin binario |
| `bun main.ts` (Bun 1.5) | 237 ms | 141 MB | sin binario |
| `bun compile` | 41 ms | 60 MB | 113 MB |
| `bun compile --aot-allow-code-from-disk` | 43 ms | 61 MB | 114 MB |
| `bun compile --no-aot` | 169 ms | 109 MB | 145 MB |

Referencia de hoy: `pi --mode rpc --no-session` contesta su primer `get_state` en 122 ms sin extensiones y, con el proveedor de prueba y esas cuatro extensiones, emite su primera línea en 141 ms (mediana de 6). `nein tui` le suma el arranque de Go. No es la carga completa de n_ein: vale como orden de magnitud.

### Límites vistos

- **Tamaño.** 113 MB con todo Pi dentro. `--trim` quita 0,2 MB porque Pi usa `eval` e `import()` dinámico.
- **Extensiones desde disco.** Sin `--aot-allow-code-from-disk`, `banner.ts` no carga en el binario. Las otras tres cargan por el cargador de Pi.
- **Tipos.** Los dos errores que pararon el build estaban en la copia del proveedor de prueba.
- **Interfaz de extensiones a medias.** De `ExtensionUIContext` el prototipo atiende once métodos; el resto no hace nada. Una interfaz real los escribe todos.
- **Contrato.** El SDK es la vía que Pi documenta para integrarse en TypeScript dentro del proceso (`sdk.md`). Pero el prototipo usa además `session.extensionRunner` (`resolveToolRenderers`, `getMarkdownTransformers`) y componentes que Pi exporta sin documentar ahí. Es un acoplamiento más estrecho que el RPC de hoy, fijado por una sesión grabada.
- **Raíz del paquete.** Compilado, `import.meta.dir` ya no es una carpeta del disco: la raíz tiene que llegar por argumento o entorno, como ya hace el launcher con `--root`.

### Hipótesis, sin comprobar

- **Dos copias de Pi.** El banner muestra `pi 1.0.2` sin compilar y `pi 0.0.0` compilado, en vez de 1.10.0. Apunta a que la extensión resuelve otra copia del paquete que la interfaz: en el `node_modules` de la raíz del checkout había una 1.0.2 de octubre.
- **Color.** El título `// 001` sale en color verdadero sin compilar y en amarillo de 256 colores compilado, en la misma terminal. El build avisó de que no resolvía `supports-color`; no comprobé que sea la causa.
- **Extensiones interpretadas.** En un binario sin JIT, lo que el cargador de Pi transpila al vuelo se interpreta. Con 20 extensiones pinta en 117 ms (23 de diciembre); falta medir un encargo largo.

### Sin probar

Un modelo real, interrumpir y encolar mensajes, compactación, sesiones guardadas, Linux y una sesión por SSH.

## Medidas del 23 de diciembre

macOS arm64, Bun 1.5.0 en una carpeta temporal y Pi 1.10.0. Tiempo hasta pintar en una pseudo-terminal de 140×42; mediana de 10 ejecuciones en el launcher y de 6 en la interfaz. El launcher es una pantalla mínima con `pi-tui` (título y lista), no el de n_ein.

| Qué | Hasta pintar | Memoria pico | Tamaño |
|---|---|---|---|
| Launcher mínimo, `bun archivo.ts` (1.3.14) | 47 ms | 65 MB | sin binario |
| Launcher mínimo, `bun archivo.ts` (1.5) | 36 ms | 36 MB | sin binario |
| Launcher mínimo, `bun compile --trim` | 13 ms | 21 MB | 56,8 MB |
| Launcher mínimo, `bun compile --no-compile-runtime` | 15 ms | 22 MB | 7,2 MB |
| Prototipo con 20 extensiones, Bun 1.3.14 | 388 ms | 221 MB | sin binario |
| Prototipo con 20 extensiones, Bun 1.5 | 294 ms | 156 MB | sin binario |
| Prototipo con 20 extensiones, `--aot-allow-code-from-disk` | 117 ms | 79 MB | 119 MB |

- **`--no-compile-runtime`** escribe solo el programa y lo ejecuta un Bun de la misma versión. n_ein ya instala y fija el suyo, así que el tamaño deja de pesar en el launcher.
- **Extensiones.** Las 20 que `pi-package/package.json` carga además de `team.ts` cargan sin errores sin compilar y con `--aot-allow-code-from-disk`. Sin esa opción fallan 8.
- **Arranque de hoy.** `bin/n-ein-dev --mode rpc` contesta en 681 ms en un proyecto temporal, sin preparar CodeGraph; Pi con el paquete de n_ein y sin el lanzador, en 223 ms. Queda más por ganar en el lanzador que en el compilador.
- **Peso de los runtimes.** `~/.n_ein/runtimes` ocupa 2,1 GB.
- **Trabajo doble.** Desde el 15 de octubre, 35 de los 112 commits que tocan Go tocan también TypeScript de `pi-package` o `previewer`.

## Lectura por pieza

La recomendación del 22 de diciembre, anterior a esas medidas. La decisión posterior incluye también launcher e instalador.

| Pieza | Qué ganaría en TS | Lectura |
|---|---|---|
| Launcher | Poco | Dejarlo en Go |
| Instalador | Poco: instala Bun y Pi, así que no puede depender de ellos sin llevar un binario de más de 50 MB | Dejarlo en Go |
| TUI del revisor | Desaparece el protocolo JSON entre Go y TS; TS ya es dueño de los datos | Beneficio medio, sin probar |
| Interfaz de sesión y su motor | Reutiliza componentes de Pi y extensiones de n_ein; cada arreglo visual se hace una vez | La única donde TS cambia el resultado |

Costes de mover la interfaz de sesión: 8.991 líneas escritas desde el 11 de diciembre, más sus tests, y un acoplamiento mayor a Pi. La costura `go/internal/engine`, pensada para poder cambiar de motor, habría que mantenerla a propósito.

Para herramientas nuevas y servidores, Bun + TS es una opción razonable ya: un servidor es el mejor caso del compilador y se puede compilar en la propia máquina de destino.

## Abierto para decidir

1. Si la interfaz de sesión pasa a TypeScript. Antes hace falta una prueba con un modelo real y todas las extensiones de n_ein, sin compilar.
2. Si se distribuye compilada o corre con Bun como el resto del TS. Compilada arranca en 41 ms y pesa 113 MB; depende de un compilador experimental.
3. Qué se hace con la costura del motor y con el acoplamiento a piezas de Pi sin documentar.
4. Si la TUI del revisor sigue el mismo camino.
5. Cuándo revisar launcher e instalador: cuando `bun compile` deje de ser experimental.

## Cómo repetirlo

La rama ya no existe, así que esto queda como registro: solo funciona en un clon que conserve el commit `920f33c`.

```sh
git switch prototype/tui-ts
./prototypes/tui-ts/run.sh
```

Dentro: `bash: ls -la` pide permiso antes de ejecutar, `demo` enseña título, código y tabla, `ctrl+o` abre el detalle de herramientas y `ctrl+c` sale. El veredicto del prototipo y la orden para compilarlo están en `prototypes/tui-ts/README.md` de esa rama.
