# Guía de uso de n_ein

Referencia completa de lo que el [README](../README.md) resume: conversación, modelos, continuidad, relevo, instalación, hotfix y launcher. Cada afirmación verificada enlaza su evidencia en `evals/results/`.

## // 001. Usarlo conversando

Abre `nein`, elige Pi o Claude y cuenta qué necesitas. El agente selecciona las skills, organiza el encargo, comprueba los cambios y conserva lo necesario para continuar.

| Puedes decir | Qué ocurre |
|---|---|
| «Ayúdame a pensar esta idea» | Investiga y plantea las decisiones necesarias con recomendación. |
| «Corrige este fallo» | Trabaja directamente si el encargo está claro. |
| «Vale, hazlo» | Usa el acuerdo y construye dentro del alcance autorizado. |
| «Otra cosa: …» | Inicia otro encargo y elige de nuevo el modelo. |
| «Sigue donde lo dejamos» | Recupera decisiones, evidencia y pendiente antes de continuar. |
| «Quiero continuar con Claude» / «Sigamos con Pi» | Prepara el relevo. Claude muestra la acción de salida que exige su interfaz. |

Los comandos siguen como atajos; el recorrido ordinario no requiere conocer nombres de skills. El cierre de un cambio pequeño muestra resultado, comprobación y commit. Para un trabajo importante añade el detalle que permita revisarlo.

## // 002. Arrancar

Con Bun y Go 1.27.1, instala una vez el Pi fijado dentro de `~/.n_ein` y arranca:

```sh
(cd go && go build -o ../dist/n-ein-install ./cmd/n-ein-install)
./dist/n-ein-install runtime --source .
./bin/n-ein-dev
```

Para usar otro binario de Pi, define `N_EIN_PI_BIN`.

El lanzador conserva el directorio de trabajo actual y pasa los argumentos a Pi. Usa `~/.n_ein/dev/pi-agent` para configuración, autenticación y sesiones. No copia credenciales de Pi normal, Codex CLI ni Ein legado. Si quieres probar con otro hogar aislado, define `N_EIN_AGENT_DIR` antes de arrancar.

### Modelos por encargo

Por defecto el principal es `nein/auto`, un modelo virtual de Pi que elige el modelo con la primera petición de cada encargo y lo mantiene hasta el final, para no perder la caché: **mecánico** (documentación, textos, estilos, cambios de interfaz sin lógica) **ordinario** (comportamiento acotado), **riesgo** (datos y migraciones, usuarios y permisos, contratos que otros usan, concurrencia, despliegue) y **abierto** (decisiones sin cerrar). En el paquete las cuatro van a `claude-opus-5-6` medium por el puente de Claude; en la tabla puedes dar a cada una el suyo. Dentro del encargo solo sube de clase, nunca baja sola. Para empezar otro puedes decir «Otra cosa: …» o «Nuevo encargo: …»; conserva la conversación y elige de nuevo el modelo. Una corrección del mismo encargo mantiene su clase. Al autorizar un diseño acordado, el agente puede ajustar la capacidad a la implementación concreta; los cambios de riesgo durante el trabajo solo suben de clase. `/nein:nuevo <petición>` sigue como atajo. Las peticiones mixtas que incluyen cambios de permisos o autenticación no se tratan como solo documentación. El pie de Pi enseña el modelo elegido. Para cambiarlo: un prefijo en el mensaje (`[luna]`, `[sol]` o `[sol high]`, que llevan a ese modelo aunque la tabla diga otro, o el nombre de la clase), `/nein:modo <clase>` durante el encargo, o la herramienta `nein_escalate`, que el agente usa cuando descubre un riesgo. `/nein:models` abre el panel con el principal, el modelo de cada clase y el esfuerzo de Claude, como el de Ein: enter busca en el catálogo (o admite un id personalizado), `e` cicla el esfuerzo, `r` vuelve al valor del paquete y nada se escribe hasta guardar. Se guarda en `~/.n_ein/<canal>/models.json`, fuera del código gestionado. La tabla se puede guardar con un nombre, como **perfil**, para tener varias (todo Claude, todo ChatGPT, mixto) y cambiar de una a otra: el título del panel dice cuál está activo, `p` pasa al siguiente (el paquete, los guardados y, si la hay, la tabla sin nombre), `g` guarda la tabla como perfil, `n` renombra el activo y `x` lo borra, dejando la tabla como está. Con un perfil activo, cambiar una fila cambia ese perfil. El siguiente encargo o elección explícita carga la tabla nueva; una continuación o reanudación conserva el modelo físico ya elegido. Una configuración inválida se informa al elegir, sin sustituirla silenciosamente por otra. Claude usa el modelo de Claude Code y recibe `--effort`. Configuración muestra el valor efectivo y su origen. Al abrir Pi, el banner enseña la marca Panel, la rama, el índice de CodeGraph, la tarea en curso de `WORK.md` y la tabla de modelos. Un modelo inaccesible da un error visible, sin cambiar de proveedor. Para usar la suscripción, inicia sesión en ese hogar en el proveedor que usa tu tabla: `nein claude` una vez para los valores del paquete, y `/login openai-codex` para los modelos de ChatGPT, que también revisan lo que escribe Claude. Pi 1.0 también ofrece `/login openai` (ChatGPT subscription): es otro flujo OAuth y no renueva el token de `openai-codex`; para usarlo, selecciona sus modelos (`openai/…`) en las clases de `/nein:models`. La elección queda visible y no se copian credenciales ni se cambia de proveedor como fallback. Que todas las clases vayan al mismo modelo es una elección del [30 de diciembre](decisiones/2026-12-30-otro-modelo-revisa.md), sin banco propio.

La línea de estado de Pi enseña la cuota de cada suscripción: `Codex 5h 23% (1h 5m) · sem 40% (5d 3h) │ Claude 5h 82% (2h 0m)`. Cada ventana dice cuánto falta para su reinicio cuando el proveedor lo informa. La última lectura de cada suscripción se guarda en `usage.json` del canal: una sesión nueva la enseña al abrir, antes de la primera respuesta, y una sesión abierta recoge la que otra deje, así que se ven las dos aunque en esta solo responda una. La cuenta atrás se actualiza cada 30 s aunque no lleguen respuestas, y una ventana reiniciada baja a 0 %; el carril de `nein tui` muestra lo mismo y, cuando no se ve (menos de 110 columnas u oculto con `ctrl+b`), la cuota va en una línea propia bajo el resumen del pie. Si el límite corta un turno, n_ein pregunta cómo seguir: continuar cuando la cuota se restablezca, si se conoce la hora, o pasar ya a otro perfil de modelos. Solo ofrece los perfiles que responderían con otra suscripción que no esté agotada también, tres como mucho. Al elegir uno, esa sesión sigue con él como si se hubiera abierto así (su principal y, con `nein/auto`, su tabla, en la misma clase de encargo) y recibe «Continúa donde lo dejaste»; el modelo nuevo relee la conversación sin caché. El perfil activo no cambia: las demás sesiones y las nuevas siguen con él, y la barra recuerda el perfil de la sesión. Si el modelo no está en el catálogo lo dice y no cambia nada. Si aceptas esperar, la barra indica la hora y, un minuto después del reinicio, envía «Continúa donde lo dejaste» con el mismo modelo. Si el límite es semanal, indica también el día. Escribir algo, `/clear`, cerrar la sesión o seguir trabajando a esa hora cancela la continuación; sin hora conocida y sin otro perfil al que pasar, solo te lo dice. Si se agota una ventana, avisa una vez con la salida (`[sol high]` o `/nein:models`); no cambia de modelo por su cuenta. Si Claude sigue respondiendo con uso extra de pago, la línea añade «uso extra» y el aviso lo dice.

**El puente de Claude.** `nein-setup` instala el puente (`pi-claude-bridge`), que ofrece en Pi los modelos `claude-bridge/…` con tu suscripción. Usa el Claude fijado por n_ein y el hogar y login de `nein claude`; si no hay sesión o ha caducado, entra en ese Claude (`nein --runtime claude` y dentro `/login`; desde un checkout, el aviso da la ruta del suyo) y reenvía el mensaje; `claude auth login` a secas no sirve, porque abre la sesión de tu `~/.claude`. `[sol high]` u otra tabla en `/nein:models` siguen sin él. El Claude del puente arranca sin `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` ni `ANTHROPIC_BASE_URL` (los quita `bin/n-ein-claude-bridge`) para no pasar a la API de pago; los comandos de tus proyectos en Pi las conservan. Si tu tabla mezcla Claude y ChatGPT, el cambio de uno a otro no ocurre a mitad de un turno: Claude cierra su mensaje y la obra sigue en un turno nuevo.

### Diseñar juntos y comprobaciones

Puedes decir «ayúdame a pensar esta idea» o «diseñémoslo juntos»: el agente usa `intent`, investiga los hechos y plantea pocas decisiones con recomendación. También lo arranca él antes de construir, si le queda abierta una decisión que cambia el resultado o te ve dudar. Las preguntas llegan como un selector con opciones, la recomendada primero, y el título dice cuál es y cuántas quedan (`// 002  DECISIÓN · 2 de 4 · quedan 2`); eliges una o escribes otra respuesta. En peticiones claras y pequeñas trabaja directamente. «Vale, hazlo» ejecuta el acuerdo dentro del alcance autorizado; el agente prepara la guía y las tareas necesarias. `/skill:intent` y las demás skills siguen disponibles como atajos. Si todavía no sabes bien qué quieres crear ni hasta dónde, lanza `/skill:vision`: da forma a la idea de un proyecto nuevo o una feature con rondas de preguntas y wireframes en HTML, y deja un brief en `docs/design/` antes de desarrollar. Cuando el agente de Pi necesita una decisión tuya con opciones cerradas, te la plantea como una lista (`nein_ask`), con su recomendación marcada: eliges con las flechas, «Otra respuesta» te deja escribir la tuya y Esc la deja sin contestar. Las preguntas abiertas y sus explicaciones siguen en texto. Las consultas no requieren tests; los cambios de documentación reciben comprobaciones de contenido y los cambios de código conservan aceptación, suite y tipos, reutilizando resultados vigentes.

El [ensayo de cierre de intent](../evals/results/2026-09-29-intent.md) comprobó varias rondas sin escrituras, síntesis confirmada y un único `WORK.md` posterior sin implementar código.

El contexto de origen y el plan están en [docs/START_HERE.md](START_HERE.md). Las fuentes de `docs/archive/` y `docs/sources/` son referencias históricas; el lanzador solo carga `pi-package/` y las [extensiones que tú listes](#extensiones-propias-de-pi).

### Checks locales y evaluaciones

`./scripts/check.sh` instala las dependencias de `bun.lock`, ejecuta los checks locales deterministas de shell, Bun y Go (incluida una sesión entera de `nein tui` contra el Pi fijado, con un proveedor de prueba y sin modelo), compila el instalador y el launcher y prueba un paquete instalado fuera del checkout; las evaluaciones con modelos reales se lanzan por separado. Las pruebas van varias a la vez (seis como mucho, según los núcleos) y de la que falla se enseña su salida entera al final; `N_EIN_CHECK_JOBS=1 ./scripts/check.sh` las pone en fila, útil si una solo falla acompañada. El [workflow de GitHub](../.github/workflows/check.yml) ejecuta ese mismo recorrido sin credenciales ni llamadas a modelos.

El [primer caso de regresión](../evals/results/2026-09-29-first-session.md) ya pasó con Sol high y, en una sesión directa separada, con Luna high.
La [continuación SQLSTATE](../evals/results/2026-09-29-sqlstate.md) probó TDD ya elegido, delegación a Luna, regresión roja y verde, y un arreglo posterior en sesión nueva sin repetir la entrevista.

Hasta el 5 de octubre el agente delegaba en roles con otro modelo (`nein-scout`, `nein-worker`, `nein-reviewer`). El banco mostró que eran entre el 45 y el 63 % del coste sin mejorar el resultado, y se retiraron el 6 de octubre.

La [primera evaluación con código real](../evals/results/2026-09-29-planificador.md) reprodujo y corrigió en una copia aislada una regresión histórica de `planificador-didactico`. El árbol habitual del proyecto no se tocó.

### Documento de trabajo, TODO y memoria

Un encargo que no se puede retomar con la petición y `git diff` (varias sesiones, esperas externas, entregas que quieres por separado) tiene su propio documento, `docs/work/<fecha>-<nombre>.md`. Arriba lleva lo estable: estado, rama, autorización, objetivo y siguiente paso, tus pedidos con sus palabras y cómo se comprueba cada uno, las decisiones vigentes y una línea por tarea; abajo, el registro, que es lo único que crece. Una tarea que espera a alguien termina en `— espera: …` y una que se abandona en `— descartada: …`. Al cerrar el encargo, el agente lo resume y lo mueve a `docs/work/closed/`: queda como registro del producto y el detalle sigue en Git. El activo es el abierto cuya cabecera nombra la rama actual, así que dos encargos en ramas distintas no se pisan; un `WORK.md` en la raíz de proyectos anteriores sigue valiendo, y `N_EIN_WORK_DOC` puede apuntar a otro archivo. Al retomar, el agente lee el documento hasta su registro (`nein_work status` lo resume), y el TODO avisa cuando pasa de 25 KB. Pi muestra debajo del editor el título del encargo, su avance, lo último hecho, la tarea actual y las siguientes; la actual es la primera abierta tras la última hecha, y las abiertas que quedaron atrás se señalan aparte. Claude enseña el mismo bloque sobre el prompt desde la primera petición, y la tarea actual con el avance en su barra de estado. `/todo done N` y `/todo add texto` actualizan el mismo markdown. Al terminar, el encargo sigue a la vista con su `✓`, también si cambias de rama o la fusionas, hasta que empieza otro; `/todo` ya no lo edita. En un proyecto sin ningún documento, el TODO no aparece.

La memoria duradera del proyecto vive en su glosario, decisiones y referencias de `AGENTS.md`; al iniciar una sesión se recupera solo lo pertinente. Antes de sustituir un `WORK.md` terminado, el agente conserva las decisiones reutilizables con su razón y referencia al commit. Las preferencias que pides recordar viven en `~/.n_ein/preferences.md`, común a Pi y Claude y fuera de los canales reemplazables; `N_EIN_PREFERENCES_FILE` permite otro archivo explícito. No se importa la configuración global de otros agentes, tampoco tu `~/.claude/CLAUDE.md` en las sesiones de Claude, no se crea el archivo al leerlo y las preferencias no autorizan operaciones. El idioma elegido y las convenciones explícitas del proyecto prevalecen.

### Al hacer commit

En Pi y en `nein tui`, un commit que añade marcas de conflicto (`<<<<<<<`, `=======`, `>>>>>>>`) no se hace, y ein recibe el fichero y la línea. Si la misma orden ejecuta antes algo que podría quitarlas, el commit se hace y, si siguen ahí, ein lo sabe después para corregirlo. Un fichero que las lleva a propósito, como un caso de prueba, se declara en `.gitattributes` con `conflict-marker-size`.

Cuando una rama se hace grande se revisa peor. Al pasar de 777 líneas cambiadas, sin contar documentación ni lockfiles, sale un aviso, una sola vez, y ein te propone cerrar ahí o llevar lo que falta a otra rama. Tú decides: no bloquea nada. `/limite 500` cambia el número, `/limite no` lo apaga y `/limite` dice cómo está. En la rama principal no se cuenta. En Claude Code no hay avisos al hacer commit.

### Contexto recortado

Para reducir la relectura del contexto, Pi sustituye búsquedas recuperables por una nota tras la primera edición y lecturas de código tras un commit con tareas pendientes. Conserva documentación Markdown y referencias de skills, también leídas por shell, errores y resultados de comprobaciones. Los comandos mixtos o dinámicos y los scripts sin llamadas conocidas se conservan; consultar el historial de Git no activa el recorte. Este mecanismo reduce contexto, pero su ahorro y calidad se miden por encargos completos, no por el tamaño retirado.

### Varias sesiones en el mismo proyecto

Puedes abrir varias conversaciones de Pi o Claude con `nein` en el mismo proyecto, desde terminales distintas. También puedes abrirlas directamente: `nein --project <proyecto> --runtime pi -- <argumentos de Pi>` (o `--runtime claude`). Cada relevo espera a que termine su propia sesión de origen; las otras conversaciones pueden seguir abiertas. Las sesiones comparten los archivos del proyecto: coordina los cambios que se solapen o usa worktrees para trabajos independientes.

Al salir, Pi y Claude imprimen su propio comando para retomar la sesión (`pi --session …`, `claude --resume …`), que abre el runtime sin n_ein. Debajo, n_ein imprime el suyo, con el proyecto incluido para copiarlo desde cualquier carpeta: `nein --project <proyecto> --runtime pi -- --session <id>` (o `--runtime claude -- --resume <id>`); desde un checkout de desarrollo, `cd <proyecto> && <checkout>/bin/n-ein-dev --session <id>`. Apunta a la sesión vigente: tras `/clear` en Pi o Claude, a la nueva. En Pi y `nein tui`, `/clear` abre una conversación sin los mensajes anteriores; puedes retomar la anterior desde el launcher. También valen `/new` en Pi y `/nuevo` en la interfaz propia. En Pi, `/modelos` abre el mismo panel que `/nein:models`. Solo aparece al salir de una sesión interactiva en una terminal (no tras `-p`), cuando la sesión quedó guardada y si no saliste con un relevo.

`Ctrl+Z` suspende un proceso; no lo cierra. `fg` permite recuperarlo desde la terminal que lo suspendió, pero no desde otra. Esa suspensión no impide abrir una conversación nueva. Para continuar la conversación suspendida, vuelve a su terminal y recupérala, o termina ese proceso antes de retomar su historial en otra sesión.

### Relevo Pi ↔ Claude

En Pi puedes decir «quiero continuar con Claude»: el agente prepara el estado y el relevo se ejecuta al terminar su respuesta y sus herramientas. Una cancelación o una indicación nueva cancela el cambio pendiente. `/handoff claude` conserva el mismo recorrido como atajo: espera a que termine el trabajo activo, guarda un resumen markdown con objetivo, decisiones, límites, criterios completos, tareas y estado Git (títulos en español o inglés), cierra Pi y abre Claude con ese resumen como primer mensaje. Claude usa `~/.n_ein/dev/claude`, separado de la instalación habitual y de Ein legado; cada skill apunta al catálogo único de `pi-package/skills` mientras la caché propia queda en su hogar. El [ensayo de relevo](../evals/results/2026-09-29-handoff.md) verificó el cierre, la continuación de solo lectura y la salida en la TUI real de Claude. Una instalación nueva de Claude pide completar su primer arranque. El lanzador espera a que salga el proceso de origen; antes del relevo deben detenerse los escritores externos al runtime. El resumen conserva la autorización como decisión del usuario y considera desconocida la vigencia de los checks hasta contrastarla.

Para volver desde Claude, di «sigamos con Pi». El agente carga `to-pi` y conserva el resultado en el documento de trabajo, prepara un resumen con Git y muestra la única acción que exige el host: cerrar Claude con `/exit`. No necesitas recordar el comando de relevo; `/to-pi` sigue disponible como atajo. El lanzador espera la salida de Claude antes de abrir Pi con el resumen. El [relevo inverso](../evals/results/2026-09-29-handoff.md) pasó tanto con procesos simulados como en las TUI reales de Claude y Pi; Pi recuperó el pendiente sin reabrir decisiones ya fijadas.

## // 003. Instalación local de prueba

La [preview 0.1.0-preview.3](https://github.com/samuhlo/n_ein/releases/tag/v0.1.0-preview.3) distribuye un candidato para macOS arm64 y otro para Linux amd64. La preview.3 requiere Bun y Node ≥22.19.0: `nein-setup` instala Pi y CodeGraph fijados dentro de `~/.n_ein`.

```sh
gh release download v0.1.0-preview.3 -R samuhlo/n_ein --pattern 'n-ein-0.1.0-preview.3-darwin-arm64.tar.gz*'
shasum -a 256 -c n-ein-0.1.0-preview.3-darwin-arm64.tar.gz.sha256
tar -xzf n-ein-0.1.0-preview.3-darwin-arm64.tar.gz
./n-ein-0.1.0-preview.3-darwin-arm64/bin/nein-setup --dry-run
./n-ein-0.1.0-preview.3-darwin-arm64/bin/nein-setup
nein
```

El primer arranque de Pi en preview requiere `/login` en `~/.n_ein/preview/pi-agent`; esa autenticación no se copia desde desarrollo ni desde Ein. Sobre una preview anterior, `nein-setup` actualiza con backup y `n-ein-install restore --channel preview` vuelve al anterior. Al abrir, el launcher consulta en segundo plano la última release de su canal (como mucho una vez cada seis horas). Si hay una más nueva, un aviso parpadea dos veces en la portada, se queda fijo y aparece `u Actualizar`: descarga y verifica la release como el curl, instala con backup y vuelve a abrir la portada. Cierra antes las sesiones de n_ein abiertas en otras terminales. Notas de cada versión en [docs/releases](releases/).

### Entrada `nein` con Pi gestionado

Un candidato extraído se instala completo con un solo comando, con Bun y Node disponibles para preview.3:

```sh
./<candidato>/bin/nein-setup --dry-run
./<candidato>/bin/nein-setup            # --channel stable para el canal estable
nein
```

La preview `0.1.0-preview.3` instala Pi 1.0.2 en `~/.n_ein/runtimes/pi/1.0.2` y usa un agente con selección de modelo por encargo. `runtime.json` declara las versiones del candidato. También instalan CodeGraph 1.6.1 en `~/.n_ein/runtimes/codegraph/1.6.1`, el código en `~/.n_ein/installations/<canal>` y enlaza `~/.local/bin/nein`. El `pi` global y Ein legado no se modifican; la autenticación no se copia. Repetirlo no reinstala lo que ya está bien. La [estructura del hogar](05-despliegue.md#hogar-gestionado-y-entrada-nein) detalla cada pieza.

### Flujo, skills e idioma

El agente principal sigue el flujo de n_ein (`pi-package/flow.md`): pide permiso para construir, mira antes de tocar (CodeGraph primero), resuelve dudas con una pregunta o con `intent`, registra en `WORK.md` el trabajo sustancial, construye tarea a tarea con TDD cuando aplica y un commit por tarea en una rama, trabaja directamente por defecto y puede repartir frentes independientes con la capacidad experimental, lanza una revisión independiente de los cambios de riesgo alto y cierra con lo verificado petición por petición (petición original → consumidores afectados → prueba de aceptación), dónde mirar, cómo comprobarlo y una línea de riesgo. Las skills que usa el agente cuando tocan: `intent`, `tdd`, `diagnose`, `review`, `design`, `glossary`, `research`, `prototype`, `pr`, `agent-docs`, `comments`, `logs` y `readme`; el agente también organiza la guía y las tareas con `spec` y `tasks` cuando hacen falta. `retro`, `tell-again`, `vision` y `commit` siguen siendo atajos manuales (`commit` reparte en commits convencionales lo que tocaste a mano y pregunta si hacer solo el commit, subirlo también o abrir una rama; el agente te la sugiere cuando ve cambios tuyos sueltos que no son del encargo); el relevo se explica en su sección. Todo lo que lee el agente está en inglés; te responde en el idioma que elijas. `WORK.md` admite sus títulos en castellano o en inglés. En Configuración del launcher, Enter cambia el idioma de la conversación (español o inglés) y el de los artefactos (el del proyecto, español o inglés). [Detalle](02-diseno.md#recorrido-ordinario).

### CodeGraph en cada proyecto

Al abrir Pi o Claude desde n_ein en un repositorio git, el índice de CodeGraph se crea si falta y se rehace si una versión nueva lo pide; si ya existe, se pone al día al consultarlo y abrir no espera. Pi lo consulta con `codegraph_explore` y Claude con su MCP y el hook de prompt, configurados solo en su hogar aislado. Estado muestra si el proyecto tiene índice y Sistema la versión. Un fallo avisa con `CODEGRAPH_SKIP` y no impide trabajar. El índice queda fuera de Git: si el proyecto no ignora ya `.codegraph/`, n_ein lo añade a su exclude local, sin tocar `.gitignore`. [Detalle](02-diseno.md#codegraph-obligatorio).

### Conectores de claude.ai

Claude Code carga en cada sesión los conectores de tu cuenta de claude.ai (Gmail, Drive, Figma, Neon, Vercel…), y cada uno declara sus herramientas en todos los turnos aunque no se usen. En `nein claude`, n_ein deja Context7 para consultar documentación y apaga el resto. Para usar uno en un proyecto, escribe su nombre, uno por línea, en `.n_ein/connectors` en la raíz del repositorio y abre una sesión nueva:

```text
# Base de datos y despliegue de este proyecto
Neon
Vercel
```

El agente sabe cuáles están apagados y te lo dice si le pides algo que necesite uno. Tu cuenta de claude.ai y el resto de tus hogares de Claude no cambian; Pi no los carga.

### Extensiones propias de Pi

Pi arranca en n_ein con su propio hogar y sin cargar automáticamente las extensiones de `~/.pi/agent`. Para añadir una, escribe su ruta en `~/.n_ein/<canal>/pi-extensions`, una por línea, y abre una sesión nueva. Usa rutas absolutas o que empiecen por `~/`; `#` comenta una línea.

Las extensiones se cargan desde donde están, salvo las dos rutas de avisos anteriores: `~/.pi/agent/extensions/herdr-agent-state.ts` y `~/.pi/agent/extensions/moshi-hooks.ts`. Si siguen en la lista, las atiende la [integración de n_ein](#procesos-y-avisos) en lugar de arrancar dos emisores. Una ruta que no existe avisa con `PI_EXT_SKIP` y Pi arranca igual. Si una extensión no carga, Pi no arranca y dice cuál; coméntala con `#` en la lista (la pista `pi -ne` que da Pi no sirve aquí). `doctor` y los tests no leen la lista, y Claude no la usa. `N_EIN_PI_EXTENSIONS_FILE` apunta a otra lista.

### Carpeta temporal de cada sesión de Pi

Cada vez que abres Pi, n_ein le da una carpeta propia en el temporal del sistema (`n-ein-pi.XXXXXX`) como `TMPDIR`, y el agente sabe que sus pruebas y scripts desechables van ahí y no al proyecto ni a `/tmp`, como hace Claude con la suya. Al cerrar Pi la carpeta se queda para que puedas revisarla; la borra un arranque posterior de Pi cuando la sesión que la creó ya no vive. La guarda de comandos sigue tratando todo el temporal del sistema como temporal, y un relevo a Claude le devuelve el temporal original.

### Hotfix local de preview

Cada release publicada es una base inmutable. Para aplicar al canal preview un commit posterior comprobado sin publicar otra prerelease, desde un checkout limpio de n_ein:

```sh
./scripts/hotfix-preview.sh plan
./scripts/hotfix-preview.sh apply
./scripts/hotfix-preview.sh rollback
```

`plan` ejecuta los checks, compila un candidato nativo con versión `<preview instalada>+hotfix.<commit>` y muestra el update sin sustituir la instalación. `apply` verifica el candidato, conserva un backup y ejecuta `doctor`; `rollback` recupera el último backup. Si desde el hotfix instalado solo cambiaron docs o herramientas de desarrollo, `apply` no reinstala el runtime. El archivo de modelos, la autenticación y las sesiones siguen fuera del árbol reemplazado. Hazlo con las sesiones de ese canal cerradas. El hotfix no publica un tag ni modifica la release original.

También hay una **release de hotfix desde rama** para compartir una corrección sin arrastrar lo que esté en `main`: se crea `hotfix/<nombre>` desde el tag publicado, se incorporan solo la corrección y el soporte de build, y se etiqueta `v<base>.hotfix.N`. `scripts/verify-hotfix-branch.sh <tag>` rechaza una rama nacida de `main`, un árbol sucio o un tag sin cambio de runtime. El tag pasa CI y genera el paquete Linux; el paquete macOS se construye nativamente con `scripts/build-preview.sh <versión>`. Ambos adjuntos se publican como prerelease con `gh release create --verify-tag`, conservando `main` y el hotfix local como vías independientes. La [primera release de rama, 0.1.0-preview.1.hotfix.1](https://github.com/samuhlo/n_ein/releases/tag/v0.1.0-preview.1.hotfix.1), contiene el selector `/models`. El [procedimiento](05-despliegue.md#hotfix-desde-rama) y su [evidencia](../evals/results/2026-10-01-branch-release.md) documentan el recorrido.

### Desde el checkout

Con Go 1.27.1, construye el instalador y, con el Bun que instala, compila el launcher; mira el plan antes de escribir:

```sh
mkdir -p dist
(cd go && go build -o ../dist/n-ein-install ./cmd/n-ein-install)
./dist/n-ein-install runtime --source .
./scripts/compile-launcher.sh
./dist/n-ein-install install --source . --channel preview --dry-run
./dist/n-ein-install install --source . --channel preview
./dist/n-ein-install doctor --channel preview --runtime
./bin/n-ein --project . --once
```

La instalación directa desde `.` sirve para desarrollo. Para probar y promover exactamente el mismo paquete local, crea un candidato nuevo y úsalo como fuente en ambos canales:

```sh
./dist/n-ein-install package --source . --output dist/candidato-1
./dist/candidato-1/bin/n-ein-install install --source dist/candidato-1 --channel preview
./dist/candidato-1/bin/n-ein-install install --source dist/candidato-1 --channel stable
```

El código va a `~/.n_ein/installations/<canal>`; Pi y Claude guardan credenciales y sesiones en `~/.n_ein/<canal>/`, fuera del árbol gestionado. `doctor` comprueba hashes y modos; con `--runtime` comprueba además que Bun está disponible, que el launcher abre con él, que el Pi gestionado (o `N_EIN_PI_BIN`) tiene la versión de `runtime.json` y que arranca con las extensiones de n_ein y un proveedor local, sin red y sin probar la autenticación; también pregunta al revisor instalado qué aislamiento tendrían sus sondas y si su TUI está lista (su vista responde y carga con este Pi). La vista Sistema usa ese diagnóstico ampliado. `install` y `update` rechazan directorios existentes que no sean instalaciones n_ein; una instalación identificada se puede reparar aunque un archivo esté dañado. `update --source`, `restore` y `uninstall` crean o conservan backups del código sin borrar esos datos. El [ensayo del instalador](../evals/results/2026-09-29-installer.md) verificó la promoción de un candidato en destinos temporales; las releases remotas se distribuyen en el canal preview.

`nein` (o `n-ein`) abre la portada: la marca 004 Panel, el contexto del proyecto y el menú para abrir Pi (`p`), Claude Code (`c`), n_ein-tui (`t`), el revisor (`r`), elegir una sesión (`s`) o ver el estado (`e`). `tab` recorre Estado, Configuración, Sesiones y Sistema; `j/k`, `g/G`, `f` o `/`, `enter` y `q` conservan los atajos de Ein; el menú responde desde el primer instante, mientras la marca se asienta; cualquier tecla la asienta y `--no-intro` la omite. `--once` o una salida sin TTY pintan una vez y salen con 0; `--view sesiones` permite inspeccionar otra vista en scripts. En la TUI, la portada abre Pi, Claude o n_ein-tui, Sesiones reanuda una sesión del proyecto y Sistema ejecuta `doctor --runtime` sobre el paquete instalado. Una sesión de Pi se reabre donde se usó por última vez: las que abrió `nein tui` aparecen como `tui` y `enter` las reabre ahí; las demás, en Pi. `t` la abre en `nein tui` y `p` en Pi, se usase donde se usase. En Sistema, `enter` sobre «actualizaciones» pregunta ahora mismo si hay versión nueva, sin esperar a la comprobación automática, que se hace como mucho cada diez minutos. La portada y Sistema respetan `N_EIN_PI_BIN` y `N_EIN_CLAUDE_BIN`; la portada no ofrece abrir Pi si su versión difiere de la fijada. La [prueba del launcher](../evals/results/2026-09-29-launcher.md) incluye el binario instalado fuera del checkout y sesiones reales de Pi y Claude abiertas y reanudadas desde el launcher de entonces, en Go. Configuración cambia el idioma sin salir de la TUI; los modelos se eligen en Pi con `/nein:models`. Con versión nueva, la portada ofrece `u Actualizar` y dice qué runtimes trae; Sistema marca cada runtime que cambia y ofrece volver a la versión anterior con confirmación.

El revisor (p_reviewer) revisa la rama actual contra su base y enseña el resultado en una TUI con la estética del launcher: el recorrido del cambio, los hallazgos demostrados y el diff. En la portada, «Revisor» abre la revisión si el head ya está revisado y propone revisar si no lo está o si la última no terminó, y dice cuándo hay una en marcha; desde ahí nunca revisa sin que se elija, porque cuesta modelo y unos minutos. Desde la terminal, `nein previewer` abre la revisión de la rama (`--chain NOMBRE`, la de una cadena) y `nein previewer review` la hace; `nein previewer --once` la escribe una vez, sin color, para un script o una terminal sin TUI. Cuando lo pide el agente o un comando de Pi o Claude, que no tienen una terminal libre, el revisor se abre en una pestaña nueva de Herdr con foco, o enfoca la que ya enseñaba esa rama; fuera de Herdr dice qué escribir. Nunca abre ventanas: por SSH aparecerían en la otra máquina.

Revisa siempre una familia de modelo distinta de la que escribió el código: lo que escribe Claude lo revisa Astra 6.3 high (ChatGPT) y lo que escribe ChatGPT, Opus 5.6 high. El autor es el modelo de la sesión que la lanza; desde una terminal suelta, el que constaba en la revisión anterior de la rama o, si no hay, el de la clase ordinaria. La cabecera nombra quién revisó. Un modelo de Claude llega por el mismo puente que usa Pi. Si el que toca no arranca (falta el puente, no hay sesión o no queda cuota), revisa el otro y la cabecera dice cuál faltó, por qué y que es de la misma familia que escribió el código; `nein claude` o `/login openai-codex` recuperan la sesión. Para cambiar la pareja, añade a `models.json` `"reviewers": { "claude": { "model": "…", "thinking": "high" }, "gpt": { … } }`: cada clave es la familia que revisa. Un fallo con la revisión ya empezada no cambia de modelo: la revisión falla y lo cuenta. El consumo que enseña la cabecera es una estimación con los precios del catálogo de Pi; Claude por el puente no tiene precio ahí (gasta cuota de la suscripción) y sale como «consumo desconocido».

Además de comprobar que el cambio hace lo que dice, en cada revisión hace una pasada de seguridad: sigue cada dato que no controla el dueño del programa (parámetros, cabeceras, nombres y contenido de archivos, filas de otras personas) hasta donde surte efecto (una consulta, un comando, una ruta, una página, un log) y comprueba que en ese camino hay una defensa. Lo que encuentra sale marcado «seguridad», en amarillo, y filtrar por «seguridad» (`/`) deja solo esos hallazgos. También avisa de las vulnerabilidades que ya estaban en las funciones y archivos que la rama toca, marcadas «ya estaba antes de la rama» para no culparla; el resto del repositorio queda fuera. El resumen dice qué entradas y qué destinos cubrió, y lo que no pudo seguir hasta el final va a «pendiente».

Juzga el cambio contra el `WORK.md` del encargo: si está versionado lo lee en su copia y, si el proyecto lo ignora, lo toma del árbol de trabajo (solo cuando está en la rama revisada) como dato con su fecha; sin él, la revisión dice «sin especificación». Las entregas que ese documento sitúa fuera del repositorio se nombran como no revisadas. «Pendiente» reúne solo lo que conviene comprobar todavía, con su motivo; las pruebas que la suite omite a propósito (otra plataforma, opcionales) se listan aparte como omisiones esperadas. Con aislamiento, ejecuta en su copia las comprobaciones que el proyecto documenta para los archivos tocados, también las de navegador: reconstruye dentro lo que git ignora (un entorno virtual, un driver) y da un `HOME` temporal a lo que registraría algo en el tuyo, que queda en solo lectura. Las capturas de esas pruebas, sobre todo si cambia CSS, se guardan con la revisión y la TUI dice dónde están; lo que no pudo ejecutar figura como pendiente con el comando y el bloqueo concreto. Lo que se marque «enviar a n_ein» lo trabaja el agente cuando se le dice «aplica la revisión», a mano o con `a` desde el revisor. Sin aislamiento del sistema (`sandbox-exec` en macOS, `bwrap` en Linux) la revisión es solo de lectura: lee el código pero no ejecuta tests ni sondas. Si el puente de Claude no apunta al envoltorio de esta instalación, se usa el respaldo indicado arriba. Abre Pi con `nein` una vez para restaurar la configuración.

En la TUI, `tab` cambia entre «qué cambia», «hallazgos», «cambios» y, si la hay, «cadena»; `j/k`, `g/G`, `ctrl+d/ctrl+u`, `/` (filtrar) y `q` son las del launcher. La rueda y `mayús+↑/↓` desplazan la página y el cursor sigue a lo que se ve; un clic enfoca un elemento o abre una vista. `j` y `k` enseñan entero el elemento enfocado antes de pasar al siguiente y siguen hasta el final de la página, también por lo que va tras el último hallazgo; el pie dice cuántas líneas quedan arriba y abajo. Con el ratón pedido, seleccionar texto exige `mayús`; `N_EIN_TUI_MOUSE=0` lo devuelve a la terminal, como en `nein tui`. En un hallazgo, `1`, `2` y `3` lo valoran (vale, descartar, investigar), `m` escribe el motivo, espacio lo marca para enviar a n_ein, `enter` despliega el detalle técnico y `c` salta a la línea citada del diff; `n/N` recorren las marcas del diff, `]`/`[` los archivos, `enter` sobre una marca vuelve a su hallazgo y `ctrl+o` al sitio anterior. `o` abre en `$VISUAL` o `$EDITOR` la línea citada o la del diff (y avisa si el archivo ya no es el revisado), `y` copia la sonda, la cita o la ruta al portapapeles del portátil, también por SSH, si la terminal lo admite, y `R` vuelve a revisar la rama en segundo plano tras confirmar, con aviso de Herdr al acabar; salir la cancela. `?` enseña todas. La vista se relee sola cuando termina una revisión o cambia una decisión, y mientras una revisión está en curso dice cuánto lleva y qué está haciendo.

Todo cambio de código cierra con dos líneas. `Añadidos:` dice lo que ein hizo sin que lo pidieras y por qué, o `ninguno`; las pruebas, la documentación y lo que tu petición necesita para funcionar no cuentan. La otra es la de riesgo: `Riesgo: ninguno`, o qué toca de lo que cuesta ver o deshacer (datos que ya existen, seguridad, contratos que otros consumen, concurrencia, entrega o algo que ningún test vería romperse). Con riesgo alto y el trabajo en commits, el agente lanza la revisión sin preguntar, con `review --background --risk "…"`: la orden vuelve en cuanto está en marcha y la revisión sigue en su propio proceso aunque cierres la sesión. El revisor empieza por el riesgo declarado, que se ve en «qué cambia». Mientras corre, la línea de estado de Pi y el carril de `nein tui` dicen cuánto lleva (`revisor · 6 min`); al acabar, cuántos hallazgos quedan por valorar, con un aviso en la conversación y otro por Herdr. No abre nada; ábrela con `nein previewer`. En Claude Code no hay contador: solo el aviso de Herdr y la portada. No corrige nada: valoras y seleccionas tú, y aplicar una revisión no lanza otra. El mismo commit no se revisa dos veces por esta vía, aunque lo pidan dos sesiones a la vez, salvo que se pida la rama entera y solo se hubiera mirado lo nuevo. Si no quieres gastar en ella, dilo en el encargo. Lo que la revisión en segundo plano escribe queda en `~/.n_ein/<canal>/previewer/background.log`.

Una rama ya revisada se vuelve a revisar desde donde se quedó: el revisor recibe los commits posteriores a la última revisión terminada, los hallazgos abiertos y lo que quedó pendiente, y sigue lo nuevo hasta quien lo usa. La suite pasa entera. La cabecera lo dice (`solo lo nuevo desde …`), y «qué cambia» enseña primero lo nuevo y detrás el resto de la rama, como lo contó la revisión anterior. Cuesta menos y, si lo nuevo es poco, tarda menos; tras un cambio grande tarda casi lo mismo. No busca lo que aquella pasó por alto: para eso, `nein previewer review --full` mira la rama entera. También es entera si se repiten los mismos commits, si la base cambió (por ejemplo, al traer `main`) o si ninguna revisión anterior sigue dentro de la rama.

Antes del modelo, el motor ejecuta la suite del proyecto en una copia limpia de la rama y, si falla, en otra de la base: así la revisión dice si pasa, si la rompió la rama o si ya venía rota, y el revisor dedica su tiempo a lo que los tests no miran. El comando es el primero entre comillas invertidas de `Tests:` en el documento del encargo o, sin él, el script `test` de `package.json`; con lockfile, instala antes las dependencias en la copia. Tiene diez minutos en total y no recibe las variables de tu sesión, claves incluidas, solo las que hacen falta para encontrar las herramientas; una suite que necesite otra tiene que ponerla ella. Lo mismo vale para las sondas y los comandos del revisor. El aislamiento solo deja escribir en la copia, los temporales y las cachés de las revisiones (Bun, npm, Go y demás), en `~/.n_ein/cache/previewer`, una carpeta por proyecto: se pueden borrar, y la siguiente revisión descarga lo que necesite. Las tuyas no las toca. Lo que una rama altere en ellas puede llegar a otras revisiones del mismo proyecto, no a las de otros. Tampoco deja leer los sitios habituales de credenciales: `.ssh`, `.aws`, `.config` (salvo la de Git, sin sus contraseñas guardadas), las sesiones de los agentes (también si las tienes enlazadas desde otra carpeta, como el resto de `.config`, o en `N_EIN_AGENT_DIR` o `N_EIN_CLAUDE_DIR`) y de `gh`, el historial de la terminal, el llavero de macOS y los `.env` de la raíz del proyecto; el revisor tampoco puede buscar en una carpeta que los contenga, ni escribir fuera de su copia, escriba la ruta como la escriba. Tampoco se ve el entorno de los demás programas que tengas abiertos, ni con las herramientas de leer del modelo. Una clave guardada en otro sitio sigue siendo legible y la red queda abierta, porque hace falta para instalar; una suite que necesite un registro privado no podrá usar tu `.npmrc`. Si el proyecto no declara su comando, no hay aislamiento o no se puede ejecutar, la revisión lo dice y sigue. En una cadena pasa una vez, en la integración.

Una rama tiene una sola revisión en marcha. Si otro encargo de riesgo se cierra mientras tanto, la suya queda en cola y empieza sola al acabar la primera; si se pide una tercera, ocupa el sitio de la que esperaba, que ya va dentro, y conserva los dos riesgos; manda cuándo se pidió cada una, aunque su proceso tarde en arrancar. Pedir otra a mano se rechaza si hay una en marcha, y dice sobre qué commit va, o si otra espera su turno. `nein previewer stop` la para desde cualquier terminal, borra su copia, la deja cancelada y vacía la cola; si no puede confirmar qué proceso la lleva, no toca ninguna de las dos cosas. Si el proceso que revisaba murió (un reinicio, un cierre a la fuerza), la revisión sale como «interrumpida» en cuanto alguien la mira y se puede repetir.

Con lo marcado, `a` se lo pasa al agente que pidió abrir el revisor: tras confirmar, le entrega «aplica la revisión» y enfoca su pestaña. A una sesión de `nein tui` se la entrega directamente, por un canal privado de esa terminal, aunque Herdr no la reconozca como agente; a Pi en su propia interfaz y a Claude, escribiéndola en su panel de Herdr. Solo lo hace si ese panel sigue teniendo un agente, está libre y trabaja en el mismo repositorio y en la rama revisada; con `nein tui`, además, si sigue en la conversación que pidió la revisión y no hay un mensaje a medio escribir. Si no, dice por qué y deja la frase copiada (si la terminal admite copiar) para decirla a mano. Una sesión de `nein tui` abierta con una versión anterior no tiene ese canal hasta que se vuelve a abrir. Fuera de Herdr, `a` solo copia la frase.

## Alpha y distribución nueva

La candidata 0.2.0-alpha.1 incorpora dependencias gestionadas, curl y matriz de instalación. Conserva el hogar preview. El [contrato de distribución](11-distribucion.md) describe versionado, instalación, hotfixes, pruebas y publicación; las [notas](releases/0.2.0-alpha.1.md) distinguen los comandos futuros de la preview pública.

## Buscar acciones

En Pi, `Alt+K` o `/nein:comandos` abre el buscador de acciones propias: nombre, explicación y términos como «retomar», «modelo» o «revisar». `N_EIN_COMMANDS_KEY` cambia el atajo; `off` lo desactiva. Esc cierra conservando el borrador. Las acciones que usan modelo o necesitan argumentos se preparan en el editor y no se envían automáticamente. Las vistas disponibles se abren directamente; `/nein:revisor` abre una revisión guardada sin volver a revisar.

En Claude, `/nein-comandos` abre un panel nativo con buscador y botones. El host gestiona el foco y conserva el borrador; no se modifica su configuración global de teclas. La lista solo ofrece comandos disponibles en esa sesión.

## Procesos y avisos

En Pi y en `nein tui`, **Herdr** recibe el estado del panel al trabajar, esperar una pregunta o permiso y terminar. En su lista de agentes, Pi aparece como `pi` y `nein tui` como `n_ein-tui`; al cerrar la sesión el panel deja de contar como agente. Si estás en otro panel, n_ein pide además un aviso dentro de Herdr al necesitar respuesta y al cerrar el turno. Por SSH, abre n_ein **dentro de Herdr en la máquina remota**: necesita el socket y el identificador de ese panel, no las notificaciones de escritorio del servidor. Plegar una pregunta con `tab` no la contesta ni cambia su estado.

**Moshi es opcional.** Con `moshi-hook` disponible y el servicio emparejado en esa máquina, abre `N_EIN_MOSHI=1 nein tui` o `N_EIN_MOSHI=1 nein --runtime pi`. También se activa si ya habías añadido la ruta de `moshi-hooks.ts` a la lista del canal y el archivo existe. `N_EIN_MOSHI=0` tiene prioridad para apagarlo. El servicio recibe el identificador de sesión, el directorio de trabajo y eventos breves, no el chat, el comando ni la transcripción. La respuesta se da en la terminal, no en el móvil. Si un receptor local falla, n_ein avisa una vez por sesión y sigue trabajando. Que el servicio local reciba el evento no garantiza que el móvil lo muestre.

En Pi, pide «ejecuta el build en segundo plano» o abre `/nein:procesos` desde la paleta. Los comandos atraviesan también los hooks y permisos nativos de bash. El agente recibe un resultado al terminar; la vista conserva estado, salida final y ruta del log privado. Puedes detener el árbol de procesos. Los monitores filtran eventos con un máximo de 120 líneas/minuto; cada proceso tiene un plazo explícito de hasta 30 minutos y 16 MiB de salida. Los logs se conservan en el hogar del canal para diagnóstico. Cerrar o relevar la sesión detiene sus procesos. En print/JSON se usa bash síncrono.

Claude conserva sus tareas en segundo plano y avisos nativos; la paleta expone `/tasks` cuando está disponible. No se crean ejecutores paralelos al host.

## n_ein-tui

`nein tui` (o `t` en la portada) abre la interfaz de sesión de n_ein: la misma sesión de Pi, con sus modelos, herramientas y extensiones, pintada por n_ein. `nein tui --continue` sigue la última sesión del proyecto y `nein tui --session ID` abre una concreta; lo que hagas aquí se continúa desde la TUI de Pi y al revés. Necesita una terminal de al menos 40×10. Es una entrada más: `nein` sigue abriendo Pi y Claude.

Está escrita en TypeScript y lleva Pi dentro del proceso ([decisión](decisiones/2026-12-23-de-go-a-typescript.md)). El carril sigue al **worktree** donde trabaja el agente: si edita un fichero de otro worktree del repositorio, o ejecuta allí (`cd`, `git -C`), el encargo, la rama, los cambios y el diff pasan a ser los de allí, y la fila `worktree` dice cuál es; leer un fichero de otro worktree no cuenta. En el árbol principal no se nombra ninguno.

ENCARGO dice cuántas tareas van (`3 de 4`) y, al acabar, `✓ terminado`. No se vacía al cerrar el encargo ni al cambiar de rama: cede el sitio cuando la rama tiene otro abierto, o cuando pides algo nuevo y ein edita un fichero. Preguntar o publicar no lo quita. Lo pequeño, que no lleva documento, sale con tus palabras: lo último que pediste.

| Tecla | Qué hace |
|---|---|
| `enter` | envía el encargo; con ein trabajando, lo encola para cuando acabe sus herramientas |
| `alt+enter`, `shift+enter`, `ctrl+j` | salto de línea |
| `↑` `↓` | mueven el cursor en el borrador; en la primera o última fila desplazan la conversación una línea |
| `ctrl+p` `ctrl+n` | recorren lo ya enviado y recuperan el borrador al volver al final; con un menú abierto eligen opción |
| `esc` | interrumpe el turno y devuelve al editor lo que esperaba en la cola |
| `/` | lista lo que se puede ejecutar: `/nuevo`, `/clear`, `/modelos`, `/permisos`, `/compactar`, `/movimiento`, `/sesiones`, `/salir` y los comandos, skills y plantillas de Pi |
| `@` | completa un fichero del proyecto |
| `tab` | da la vuelta al foco: editor, bloques y cambios. En los bloques, `j/k` recorre respuestas y recibos empezando por lo último, `y` copia el elegido, `c` copia solo su código, `enter` despliega la salida de un recibo o abre una racha plegada y `←` la vuelve a plegar |
| rueda del ratón, `mayús+↑` `mayús+↓` | desplazan la conversación tres líneas; `alt+↑` `alt+↓` hacen lo mismo. Con el puntero sobre el carril, la rueda lo desplaza a él si no cabe entero |
| `re pág` `av pág` `inicio` `fin` | la desplazan media pantalla, o al principio y al final |
| `ctrl+↑` `ctrl+↓` | saltan al encargo anterior o al siguiente, que queda arriba del todo; con el foco en los bloques, `[` y `]` |
| `ctrl+f` | busca un texto en lo que se ve de la conversación, de lo más reciente a lo más antiguo: marca la línea y dice cuántas hay; `enter` pasa a la anterior, `↑` `↓` las recorren y `esc` cierra dejando la lectura donde quedó. Lo plegado no se busca: `ctrl+o` lo despliega antes |
| `ctrl+o` | despliega la salida de todos los recibos, o la pliega |
| `ctrl+t` | oculta el razonamiento, o lo enseña; se conserva entre sesiones |
| `ctrl+b` | oculta o muestra el carril |
| `alt+t` | despliega las tareas del carril, todas y con el título entero, o las vuelve a plegar; con el carril oculto, lo trae |
| `alt+c` | abre todos los pasos de CAMBIOS, o los pliega; con el carril oculto, lo trae |
| `?` | con la entrada vacía, todas las teclas en el sitio de la conversación; `esc` vuelve. `f1` hace lo mismo con algo escrito |
| `shift+tab` | pasa al siguiente [modo de permisos](#modos-de-permisos), que se ve bajo la entrada; `alt+p` los enseña en una lista |
| `alt+k` | lista de acciones: los comandos propios, lo que hacen las teclas de la sesión y los comandos de Pi. Se escribe para filtrar; `enter` ejecuta una acción propia y deja un comando de Pi preparado en la entrada, sin enviarlo |
| `ctrl+c` | dos veces, sale y espera a que Pi termine. La primera, con algo escrito, lo guarda en el historial (`ctrl+p` lo recupera) y vacía la entrada; sin nada escrito, avisa, y la segunda sale si llega antes de dos segundos. `/salir`, y `ctrl+d` con la entrada vacía, salen a la primera |
| clic | en un recibo, enseña su salida o abre su racha, como `enter` con el foco en él; en un fichero del carril, abre su diff; en sus tareas, las despliega o las pliega; en un paso de CAMBIOS, lo abre o lo pliega, y en su cabecera, lo mismo que `alt+c` |

La respuesta se lee con los colores del tema de Pi: títulos, código en línea y viñetas en amarillo, bloques de código resaltados según su lenguaje, que dicen en la línea que los abre (`┌─ go`), y tablas con las columnas alineadas, que parten sus celdas cuando no caben. Desplegado, un recibo enseña lo que hizo la herramienta: el diff de una edición en verde y rojo, o el fichero leído con su resaltado. `ctrl+o` y `ctrl+t` son las mismas teclas que en Pi.

Antes del primer encargo, la sesión enseña la marca y las teclas que no se adivinan (`/`, `@`, `ctrl+t`, `ctrl+o`); en una terminal baja o estrecha la marca cede y quedan las teclas. Al reanudar una sesión, la línea sobre la entrada dice `recuperando la sesión…` con el tiempo que lleva hasta que Pi está listo, igual que al cambiar con `/sesiones` o reabrir con `r`; la pala avanza a saltos porque Pi carga en el mismo proceso. Lo que envíes entretanto queda en cola y entra detrás de la conversación; `esc` lo devuelve a la entrada. Después se pinta directamente su conversación.

Cada turno se encuentra de un vistazo: tu encargo va sobre una banda que cruza la conversación y, cuando ein termina, una línea lo cierra con lo que tardó, las herramientas que usó y el contexto que lleva la sesión (`✓ 42 s · 6 herramientas · ctx 38%`). Un turno interrumpido o que acaba en error no lleva ese cierre: ya dice cómo terminó.

El amarillo sigue a lo que está vivo: en reposo lo lleva la marca de la entrada y, con ein trabajando, el recibo en marcha y la pala. En el carril, los medidores de contexto y de cuota avisan con su color: amarillo desde el 75 % y rojo desde el 90 %.

Mientras ein trabaja, la línea sobre la entrada dice qué hace con las palabras de Pi y de Claude (`thinking`, `writing` y, con una herramienta en marcha, su modo de actividad: `testing`, `exploring`, `coding`…), cuánto lleva y los tokens que el modelo ha escrito en el turno (`↓ 1,2k`, al día tras cada herramienta). Con todo el movimiento, un brillo recorre esa palabra y la marca se asienta al abrir una sesión vacía; además, la marca de un recibo que termina gira de `▸` a `✓`, el texto que llega a ráfagas se enseña a ritmo con una marca `▍` donde se escribe, el medidor de contexto avanza hasta su valor, la tarea que se cierra en el carril gira a su visto, el número del título de una pregunta gira al abrirse y un aviso pasajero se apaga antes de irse. En calma y apagado todo eso aparece ya asentado.

`/sesiones` lista las sesiones de Pi guardadas para el proyecto, la más reciente arriba, con lo último que se pidió en cada una; la abierta lo dice. Se escribe para filtrar y `enter` cambia a la elegida sin salir ni reiniciar Pi: la conversación pasa a ser la suya y se pinta desde su historia. Con ein trabajando no se cambia. Las sesiones de Claude siguen en el launcher.

Copiar va por el portapapeles de la terminal (OSC 52), que es el que llega a tu máquina por SSH. Con el ratón, arrastra sobre la conversación o sobre la vista abierta: lo elegido se marca mientras arrastras y al soltar queda copiado tal como se ve, con su aviso, sin el carril de al lado y sin la barra `│` del código o de la salida de un recibo. Arrastrar por encima o por debajo desplaza la conversación para elegir más de lo que cabe. El carril, el pie y una pregunta abierta no se seleccionan. Lo copiado así lleva los saltos de línea de la pantalla; para el texto original de una respuesta está el foco: `tab` lo deja en lo último, que suele ser la respuesta, así que `tab y` la copia tal como la escribió el modelo y `tab c`, solo sus bloques de código, uno tras otro. De un recibo se copia su salida. Si tu terminal no deja pasar OSC 52 (`nein tui --demo` lo comprueba al salir), `N_EIN_TUI_COPY=file` lleva lo copiado a `n-ein-copiado.txt` en la carpeta temporal y la interfaz dice la ruta.

El título de la pestaña dice el estado de la sesión, para leerlo sin entrar: `▸ n_ein · proyecto · testing` mientras ein trabaja, `? n_ein · proyecto` cuando pregunta, `✓ n_ein · proyecto` si terminó sin que lo mirases y `× …` si Pi se cayó. Si la terminal avisa de que la interfaz perdió el foco (otra pestaña de Herdr, otra ventana), el fin de un turno y cada pregunta envían además una notificación (OSC 9), sin sonido; `N_EIN_TUI_NOTIFY=0` las calla y deja el título. Una terminal que no informa del foco nunca recibe notificaciones.

`nein tui --demo` abre la misma interfaz con un guion en lugar de Pi: cualquier encargo reproduce un turno entero (razonamiento, cinco herramientas, una pregunta y una respuesta con código y tabla) sin gastar inferencia. Sirve para ver cómo se mueve en tu terminal, por SSH o dentro de Herdr. Al salir envía un texto al portapapeles (OSC 52) y una notificación (OSC 9) y dice cómo comprobar si la terminal los dejó pasar.

`/movimiento` elige cuánto se mueve la interfaz y lo recuerda: **completo**, **calmado** (la pala gira despacio y nada más se anima) o **apagado** (solo corre el contador de segundos). Sin nombre pasa al siguiente; `/movimiento apagado` va directo. Lo que confirma algo que acabas de hacer (el modelo fijado, el nivel de movimiento) sale un momento sobre la entrada y se va, sin quedarse en la conversación.

Mientras ein trabaja se ve cada recibo. Al cerrarse el turno, tres o más recibos seguidos que salieron bien quedan en una fila (`✓ 5 herramientas   2 lee · 2 edita · 1 ejecuta  · 14 s`); el que falló sigue a la vista. Con el razonamiento oculto, sus líneas no parten la racha. Una sesión reanudada llega ya plegada, sin tiempos. `ctrl+o` lo despliega todo.

Al final del carril, o en su resumen si está plegado, sale lo que sigue por su cuenta: la revisión de la rama y los procesos de la sesión.

La interfaz ocupa la pantalla entera, así que la terminal no guarda su propio historial: lo anterior se lee desplazando la conversación. Cuando hay más arriba, la regla sobre la entrada lo dice (`↑ rueda o re pág`), y al subir enseña cuántas líneas quedan debajo. La regla que separa el carril engorda (`┃`) en el tramo que corresponde a lo que tienes en pantalla; sin carril, ese tramo va en la última columna. El pie lleva solo las teclas del momento y `? ayuda`; en una terminal estrecha ceden enteras por el final en vez de cortarse. Lo que llega mientras lees más arriba no mueve la lectura. Como la interfaz recibe el ratón, la selección también es suya (arrastrar copia); la de la terminal sigue disponible manteniendo `mayús` (`option` en algunas terminales de macOS), y `N_EIN_TUI_MOUSE=0` devuelve el ratón a la terminal y deja el desplazamiento a las teclas. En la vista de cambios la rueda mueve la línea elegida y en el panel de modelos, la fila. Las tareas del carril van plegadas: una fila por tarea con el título cortado y, si no caben, la que está en curso y cuántas faltan (`… 5 más · alt+t`). `alt+t`, o un clic en ellas, las despliega todas con el título entero en las líneas que haga falta, y deja a la vista la que está en curso; la última fila (`alt+t pliega`) dice cómo volver. El carril se desplaza por su cuenta: si no cabe en el alto de la terminal, su última fila dice cuánto queda debajo (`↓ 4 más`), la rueda con el puntero sobre él lo recorre sin mover la conversación y, al bajar, la primera fila dice cuánto queda arriba. Si cabe entero, la rueda sobre él sigue moviendo la conversación.

CAMBIOS se lee por pasos. Arriba, abierto, lo que está sin guardar; debajo, cada commit de la rama con su título en palabras (sin `feat(…):`) y sus cifras, el más reciente primero. Plegado ocupa nueve filas como mucho, y la última cuenta los pasos que faltan (`3 pasos más · alt+c`). Un clic en un paso enseña cuándo se hizo y sus ficheros, con las pruebas y la documentación en una sola línea. El diff de un fichero es el de su paso.

Al fusionar la rama los pasos siguen ahí, con «ya en main», hasta que la siguiente tiene commits propios o su encargo abierto. En la principal se ve lo último que entró en ella: su última fusión o, si no hay ninguna que lo delimite, los commits del último día de trabajo.

En la vista de cambios, `j/k` cambia de fichero y pasa de un paso al siguiente, las flechas eligen línea (`re pág` y `av pág`, media pantalla de diff), `enter` abre `$EDITOR` en ella y `c` la lleva al borrador para comentársela a ein. Una pregunta de una extensión (un permiso, `nein_ask`, un selector) ocupa el sitio de la entrada: flechas (también `j/k` en las listas), `enter` y `esc`, que siempre es la respuesta segura. `tab` pliega la pregunta en una línea para leer con `↑/↓`. Otro `tab` la abre con la opción y el texto que tenías. Plegada, `enter` no contesta, `esc` sigue cancelando y el plazo no se detiene. Lo anterior se sigue leyendo también con la pregunta abierta: la rueda y las teclas de desplazar mueven la conversación, y mientras lees más arriba la pregunta se encoge hasta media pantalla, con la opción elegida a la vista; al volver al final (`fin`) recupera su tamaño. Contestar no mueve la lectura, por si la siguiente pregunta de la ronda pide el mismo texto. En un permiso o una confirmación solo mueven las flechas y las teclas no cuentan durante el primer instante, para que lo que venías escribiendo no la conteste. Si Pi se cae, se enseña la causa y `r` reabre la sesión guardada. El relevo a Claude funciona igual que desde Pi: la interfaz se cierra y Claude recibe la terminal. Iniciar sesión en un proveedor sigue siendo cosa de `nein-setup` o de la TUI de Pi.

`/modelos` abre el panel de modelos en el sitio de la conversación, con la misma tabla que `/nein:models` en Pi y una fila más:

| Fila | Qué cambia | Cuándo vale |
|---|---|---|
| **sesión** | el modelo y el esfuerzo de esta conversación; no se guarda | al guardar |
| **principal** | el modelo con el que se abre una sesión (`nein/auto` por defecto) | al abrir la siguiente |
| **mecánico**, **ordinario**, **riesgo**, **abierto** | el modelo al que `nein/auto` manda cada clase de encargo | desde el próximo encargo |
| **claude** | solo el esfuerzo; el modelo es el de Claude Code | al abrir Claude |

`↑` `↓` eligen fila, `enter` abre el catálogo de Pi (escribe para estrecharlo, con varias palabras si hace falta; enseña el contexto de cada modelo y cuál tiene ya la fila), `e` o `←` `→` cambian el esfuerzo entre los niveles que ese modelo admite, `r` devuelve la fila al valor del paquete y `s` guarda. El título dice el perfil activo; `p` pasa al siguiente con sus modelos en las filas, `g` guarda la tabla con un nombre, `n` renombra el activo y `x` lo borra. Cambiar de perfil no toca la fila de la sesión: el encargo en curso conserva su modelo. Nada se aplica ni se escribe hasta guardar; `•` marca lo cambiado y `esc` avisa una vez antes de descartarlo. Un id con forma `proveedor/modelo` que Pi no liste se puede usar tal cual. Las filas guardadas van al mismo `~/.n_ein/<canal>/models.json` que escribe `/nein:models`. Si ese fichero no se entiende, el panel lo dice y deja solo la fila de la sesión.

El resto de comandos de Pi que dependen de un panel de su TUI (`/nein:comandos`, `/nein:contexto`, `/todo`) no se ofrecen aquí: el encargo y el contexto están en el carril. Quien escribe `/nein:models` llega a `/modelo`.

## Modos de permisos

Pi y `nein tui` tienen los modos de Claude Code. El activo se ve bajo la entrada de `nein tui` y en la línea de estado de Pi: con las barras en amarillo avanza solo en lo que cubre, apagado se detiene a preguntar o a planificar, y en rojo no hay permisos. `shift+tab` pasa al siguiente, también con ein trabajando: vale desde su próxima acción. `Alt+P` o `/permisos` abre la lista con lo que hace cada uno, y `/permisos plan` va directo. Es independiente del modelo `nein/auto`. Claude Code (`nein claude`) conserva sus modos nativos.

| Modo | Qué hace sin preguntar | Qué pregunta o detiene |
|---|---|---|
| `// AUTOMÁTICO` | todo, salvo lo que marca la guarda, que lo decide un modelo pequeño | lo que nadie puede revisar, y tras tres bloqueos seguidos o veinte en total |
| `// MANUAL` | leer: ficheros, búsquedas y comandos que solo leen (`ls`, `rg`, `git status`…) | cada edición y cada comando |
| `// ACEPTAR EDICIONES` | además, editar y usar `mkdir`, `touch`, `mv`, `cp`, `rm` y `sed` sobre rutas del proyecto | los demás comandos, lo de fuera del proyecto y los ficheros protegidos |
| `// PLAN` | leer, y los comandos que el modelo pequeño considere que no cambian nada | las ediciones se rechazan; al terminar, ein presenta el plan y eliges si se construye en automático, en manual o se sigue planificando |

Cada sesión, nueva, retomada o tras `/clear`, empieza en **automático** y sin permisos recordados. Para abrirla en otro modo: `nein tui --permission-mode plan`, o `nein --runtime pi -- --permission-mode plan` en Pi. Valen los nombres de Claude Code (`auto`, `manual`, `acceptEdits`, `plan`, `dontAsk`, que deniega lo que habría que aprobar, y `bypassPermissions`). `--dangerously-skip-permissions` abre la sesión **sin permisos** ni revisión, y solo entonces ese modo entra en la vuelta de `shift+tab`: es para contenedores y máquinas aisladas.

**Qué marca la guarda.** En bash y `nein_job`: push forzado o que borra ramas remotas, `reset --hard`, `clean -f`, borrar ramas, descartar cambios con `checkout`/`restore`, `stash drop`/`clear`, reescribir la historia, `rm` recursivo, `find` que borra y SQL o clientes que borran datos, también dentro de `bash -c`. También las ediciones de ficheros que cambian cómo trabajan Git, la terminal o los agentes (`.git/`, `.claude/`, `.zshrc`, `.npmrc`…). No marca lo que se regenera y Git no registra (`node_modules`, `dist`, `build`… y lo que hay dentro) ni lo que está en el temporal, aunque la carpeta vaya en una variable de la misma orden (`D=$(mktemp -d); rm -rf $D/x`).

También marca **lo que sale de esta máquina**: desplegar, publicar un paquete o una imagen, fusionar una PR, crear o borrar en GitHub (`gh`) y en las nubes (`vercel`, `neonctl`, `wrangler`, `aws`, `kubectl`…), empujar a `main` o una etiqueta de versión, aplicar migraciones con `drizzle-kit` o `prisma`, copiar a otra máquina o ejecutar en ella por SSH algo que no solo lea, y las peticiones `DELETE`, `PUT` o `PATCH` a un servidor ajeno. Consultar pasa sin esperar (`gh pr view`, `vercel ls`, `ssh servidor docker ps`), igual que `--dry-run`, abrir una PR y empujar una rama de trabajo. Haber pedido el cambio no autoriza a entregarlo: quien revisa busca que lo hayas pedido. Una petición `POST` con `curl` no se marca.

Reconoce formas directas: no abre los scripts que se ejecutan ni sigue lo que un comando escribe con `>`.

**Quién revisa.** El modelo de la clase mecánica de tu tabla o, si no contesta, los siguientes. Ve lo que has dicho, tus respuestas a las preguntas de ein, sus últimas acciones y el comando; nunca lo que devolvieron las herramientas. Si lo aprueba, sigue; si lo bloquea, ein recibe el motivo y busca otra vía, y verás un aviso. Reduce las preguntas, no garantiza que acierte siempre.

**Lo que se pregunta en todos los modos,** también sin permisos: borrar la raíz, tu carpeta personal, el proyecto entero o lo que los contiene. En una pregunta, `esc` es siempre «no». «Sí, siempre» recuerda ese comando exacto en esa carpeta hasta cerrar la sesión; si contiene variables cuyo valor cambia, elige solo «Sí». Sin interfaz (`--print`) no hay a quién preguntar: lo que marca la guarda se bloquea, también desplegar o publicar.

En Pi, el esfuerzo del modelo, que estaba en `shift+tab`, pasa a `alt+e`; si ya le habías puesto otra tecla en `keybindings.json`, se respeta.

## Encontrar y retomar trabajo

`/nein:sesiones` en Pi, `/nein-sesiones búsqueda` en Claude y `nein work sessions --query texto` buscan resúmenes publicados del proyecto. Añade `--all` en la CLI para buscar otros proyectos del mismo canal. Cada resumen conserva objetivo, avance, siguiente paso, bloqueos y fecha. Una nota de más de cinco minutos se marca antigua: no acredita actividad actual ni propiedad de archivos. El Panel muestra hasta cien sesiones recientes del proyecto (antes cinco) y enriquece las que puede reanudar con sus resúmenes; su buscador habitual también encuentra esos textos.

La conversación usa la skill `workspace` para publicar y consultar. Los hooks actualizan las casillas y el cierre; no copian prompts automáticamente. `nein work status` consulta el encargo sin abrir un modelo.

## Encargo y evidencia

La entrada «Encargo y evidencia» del Panel (`w`), `/nein:estado` en Pi, `/nein-estado` en Claude y `nein work open` devuelven una vista local del trabajo. Muestra las peticiones, el TODO del documento, las comprobaciones y las sesiones. No lanza modelos ni cambia casillas desde la web.

El agente puede comprobar un criterio con `nein work check --criterion T1 -- bun test`: se ejecuta realmente el comando y se guardan salida, código de salida y código antes/después. Si cambia un archivo rastreado o nuevo, la evidencia queda obsoleta. Un error queda fallido y un árbol imposible de identificar queda desconocido. Marcar una casilla no equivale a verificarla. El alcance de la prueba es declarado: una salida cero no prueba por sí sola que cubra toda la petición. Archivos ignorados, servicios externos y cambios de entorno no declarados requieren su comprobación correspondiente.

El servidor escucha solo en loopback y exige el token del enlace; el token se retira de la barra. Se apaga tras dos horas sin uso. La vista actualiza al pulsar «Actualizar».

## Diseños y comprobación visual

Pide variantes de una pantalla, abre «Ver diseños» en la paleta y elige una dirección. El visor conserva las alternativas, permite señalar un elemento y añadir comentarios con captura PNG/JPEG. «Preparar implementación / comentarios» ofrece el encargo para llevarlo a la conversación; elegir una variante no ejecuta código.

El agente usa la skill `canvas`, registra avance y enlaza la aplicación local. La vista muestra diseño y aplicación, con enlace aparte cuando la app no admite iframe. «Registrar comprobación visual» exige describir lo observado; implementación y aceptación son estados distintos. Cambiar el código o el HTML convierte la aceptación en histórica. La aplicación externa puede corresponder a otros bytes: el registro no certifica ese despliegue.

Los archivos viven en `docs/design/<slug>/`: HTML autocontenido, `design.json`, `comments.json` y capturas. El HTML se sirve aislado, sin acceso al padre ni red externa. Comentarios ilegibles no se sobrescriben. `nein work design list` y `design show --slug nombre` permiten consultar desde ambos runtimes.

## Contexto y continuación

`/nein:contexto` muestra el uso que Pi reporta, modelo y esfuerzo. El aviso al 60 % es informativo, configurable con `N_EIN_CONTEXT_NOTICE` (fracción entre 0 y 1); nunca delega ni cambia el modelo. `/nein:continuar` espera al turno, detiene procesos propios y abre una sesión nueva enlazada con la anterior, conservando ruta/modelo/esfuerzo y borrador. Requiere objetivo, autorización y siguiente paso en WORK.md. El destino contrasta la guía y la evidencia; no recibe permisos adicionales. En Claude, la paleta conserva `/context` y prepara `/compact`, sus capacidades nativas.
