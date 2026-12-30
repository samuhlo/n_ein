<div align="center">
  <br />
  <h1><code>./N_EIN.sh</code></h1>

**El mismo Ein por fuera, más simple por dentro: un entorno de programación sobre Pi que conversa, elige un modelo por encargo y deja el trabajo listo para revisar.**
<br /><br />

  <img src="https://img.shields.io/badge/STATUS-PREVIEW-FFCA40?style=for-the-badge&labelColor=000000" alt="Status" />
  <br/>
  <img src="https://img.shields.io/badge/Pi-0C0011?style=for-the-badge&labelColor=000000" alt="Pi" />
  <img src="https://img.shields.io/badge/CodeGraph-0C0011?style=for-the-badge&labelColor=000000" alt="CodeGraph" />
  <br/>
  <img src="https://img.shields.io/badge/Go-0C0011?style=for-the-badge&logo=go&logoColor=FFCA40&labelColor=000000" alt="Go" />
  <img src="https://img.shields.io/badge/TypeScript-0C0011?style=for-the-badge&logo=typescript&logoColor=FFCA40&labelColor=000000" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Bun-0C0011?style=for-the-badge&logo=bun&logoColor=FFCA40&labelColor=000000" alt="Bun" />
  <br/><br/>

[Releases](https://github.com/samuhlo/n_ein/releases) ·
[Guía de uso](docs/guia.md) ·
[Presentación](docs/00-presentacion.md) ·
[Decisiones](docs/01-decisiones.md)

  <code style="color:#737373;">// no hace falta tanto //</code>

  <br /><br />
  <img src="docs/assets/pi.png" alt="Pi abierto con n_ein: marca Panel, estado del proyecto y tabla de modelos" width="820" />

  <br />
</div>

---

## // 00_ QUICK_START

```bash
curl -fsSL https://samuhlo.github.io/n_ein/install.sh | bash
nein
```

<div align="center">
  <img src="docs/assets/nein-setup.png" alt="Plan de nein-setup --dry-run" width="720" />
</div>

macOS arm64 y Linux amd64 (Ubuntu, Arch). Requisitos: Bash, curl, Git y ripgrep. El instalador verifica SHA-256 antes de ejecutar nada e instala como usuario, sin sudo, dentro de `~/.n_ein`: Node, Bun, Pi, Claude Code, el puente de Claude para Pi y CodeGraph fijados, sin tocar el `pi` ni el `claude` globales ni Ein legado. El primer arranque pide `/login` en el hogar aislado; ninguna credencial se copia. Mientras no haya release estable se instala la alpha del canal preview; [notas de 0.15.0-alpha.1](docs/releases/0.15.0-alpha.1.md).

> _note: `curl -fsSL https://samuhlo.github.io/n_ein/install.sh | bash -s -- --dry-run` enseña el plan sin escribir. Sobre una preview anterior se actualiza con backup y `n-ein-install restore --channel preview` vuelve atrás. Desde el launcher, `u` actualiza cuando hay versión nueva (también las que solo suben Pi, Claude Code, el puente o CodeGraph, comprobadas antes en CI) y Sistema → «versión anterior» vuelve atrás._

---

## // 01_ LA_FRICCIÓN

Ein organizaba el trabajo en siete fases, con subagentes por fase y un padre que no podía escribir código. Funcionaba, pero un cambio pequeño pedía demasiada ceremonia y demasiado mantenimiento.

n_ein (*new Ein* y *nein*) conserva lo que hacía agradable trabajar con Ein —launcher, instalador, la marca, la voz que enseña, el TODO y el relevo entre agentes— y retira el resto. Un agente trabaja directamente, con un modelo elegido para el encargo completo, y cierra con lo que comprobó y lo que queda pendiente.

---

## // 02_ CONVERSACIÓN

Abre `nein`, entra en Pi y cuenta qué necesitas. El agente elige las skills y no hace falta memorizar comandos.

| PUEDES DECIR | QUÉ OCURRE |
| :--- | :--- |
| «Ayúdame a pensar esta idea», o una duda antes de construir | Investiga y plantea pocas decisiones como opciones para elegir, con recomendación (`intent`). |
| `/skill:vision` | Da forma a una idea difusa con preguntas y wireframes en HTML, y deja un brief antes de desarrollar. |
| «Corrige este fallo» | Trabaja directamente si el encargo está claro. |
| «Vale, hazlo» | Construye el acuerdo dentro del alcance autorizado. |
| «Otra cosa: …» | Empieza otro encargo y elige de nuevo el modelo. |
| «Sigue donde lo dejamos» | Recupera decisiones, evidencia y pendiente antes de continuar. |

---

## // 03_ UN_MODELO_POR_ENCARGO

`nein/auto` clasifica la primera petición y mantiene el modelo hasta el final del encargo, para no perder la caché. Dentro del encargo solo sube de clase.

| CLASE | CUÁNDO | MODELO |
| :--- | :--- | :--- |
| **mecánico** | Textos, estilos, interfaz sin lógica | `claude-opus-5-6` · medium |
| **ordinario** | Comportamiento acotado | `claude-opus-5-6` · medium |
| **riesgo** | Datos, permisos, contratos, concurrencia, despliegue | `claude-opus-5-6` · medium |
| **abierto** | Diseño sin cerrar | `claude-opus-5-6` · medium |

Por defecto todas van a Opus 5.6 medium con tu suscripción de Claude (`nein claude` una vez para entrar); `/nein:models` abre el panel de la tabla para dar a cada clase el suyo y guardarla como perfil con nombre. Un prefijo (`[luna]`, `[sol]`, `[sol high]`) o `/nein:modo` pide otro modelo o clase para ese encargo; si la cuota corta un turno, n_ein ofrece pasar a otro perfil además de esperar. Las revisiones las hace otra familia: lo que escribe Claude lo revisa Astra 6.3 high, y lo que escribe ChatGPT, Opus 5.6 high. La línea de estado de Pi enseña la cuota de Codex y de Claude. [Decisión](docs/decisiones/2026-12-30-otro-modelo-revisa.md). [Guía](docs/guia.md#modelos-por-encargo).

---

## // 04_ RUNTIME_SURFACE

| PAPEL | ENTRADA | HOGAR DE N_EIN | RUNTIME VANILLA |
| :--- | :--- | :--- | :--- |
| **Launcher** | `nein` | `~/.n_ein/installations/<canal>` | — |
| **Principal · Pi** | `nein` → `p` | `~/.n_ein/<canal>/pi-agent` | `pi` → `~/.pi/agent` |

El paquete de Pi lleva el catálogo de skills, la voz y el TODO del documento de trabajo de cada encargo (`docs/work/`). CodeGraph indexa cada proyecto al abrirlo y el agente lo consulta antes de leer archivos.

---

## // 05_ COMMAND_DECK

```bash
nein                                  # portada: estado del proyecto, sesiones y sistema
nein --project . --runtime pi         # abre directamente, con el bloqueo del árbol
nein tui [--continue | --session ID]  # n_ein-tui: la interfaz de n_ein, con Pi como motor
nein tui --demo                       # la misma interfaz con un guion, sin inferencia
nein work open                       # encargo, evidencia, sesiones y diseños
nein work sessions --query texto     # recuperar trabajo publicado sin modelo
nein previewer [review]               # abre (o hace) la revisión de la rama actual
nein previewer review --background     # la revisa en segundo plano y avisa al acabar
nein previewer review --full           # la rama entera, aunque ya se haya revisado
nein previewer stop                   # para la revisión en marcha de la rama
nein previewer chain --file serie.json # revisa los tramos y después su integración
nein previewer open --chain nombre    # vuelve al balance de una cadena
n-ein-install doctor --channel preview --runtime   # diagnostica la instalación
n-ein-install restore --channel preview            # vuelve al backup anterior
./scripts/hotfix-preview.sh plan|apply|rollback    # aplica un commit comprobado a la preview
```

El revisor distingue un fallo reproducido, una comprobación superada y un escenario que ya no aplica. Una sonda que no permite concluir deja el hallazgo sin comprobar y conserva tu selección. Al revisar después de un arreglo, indica si lo confirmó una sonda o la inspección del código con citas actuales.

Puedes pedirle al agente «revisa esta cadena de PR»: prepara las referencias y valida el orden antes de iniciar las revisiones. La cadena conserva un único hilo por problema identificado, sus decisiones y el historial de comprobaciones; al terminar revisa el conjunto integrado. La vista distingue el balance actual de los informes históricos y señala si las ramas se han movido. [Formato y funcionamiento](docs/12-cadenas-revisor.md).

Dentro de Pi:

| ATAJO | PARA QUÉ |
| :--- | :--- |
| `Alt+K` · `/nein:comandos` | Buscar acciones propias y ver qué hacen |
| `/nein:procesos` | Ver y detener comandos de esta sesión |
| `/nein:estado` · `/nein:sesiones` | Encargo y continuidad publicada |
| `/nein:disenos` | Variantes, comentarios y comparación visual |
| `/nein:contexto` · `/nein:continuar` | Medir contexto y continuar con guía y modelo conservados |
| `/modelos` · `/nein:models` | Tabla de modelos y esfuerzo |
| `Shift+Tab` · `Alt+P` · `/permisos` | Modo de permisos, los de Claude Code: automático, manual, aceptar ediciones y plan |
| `/clear` | Conversación nueva sin borrar la anterior |
| `/nein:modo <clase>` · `/nein:nuevo` | Fijar la clase o empezar otro encargo |
| `/todo done N` · `/todo add …` | Marcar o añadir tareas del documento de trabajo |
| `Ctrl+O` | Detalle completo de las herramientas |

---

En Claude, `/nein-comandos` ofrece el buscador nativo; `/nein-estado`, `/nein-sesiones` y `/nein-disenos` acceden al mismo estado. Sus tareas y compactación siguen siendo nativas. [Uso y límites](docs/guia.md#buscar-acciones).

## // 06_ BLUEPRINT

```text
n_ein/
├── bin/          # nein, nein-setup y lanzadores de desarrollo
├── go/           # instalador (n-ein-install)
├── launcher/     # la portada (nein) y cómo se abren Pi y Claude
├── session/      # la interfaz de sesión (nein tui)
├── previewer/    # el revisor (nein previewer)
├── pi-package/   # lo que corre en Pi: extensiones, flujo, persona, tema y skills
├── scripts/      # checks, build de candidatos y hotfix
├── tests/        # pruebas deterministas de shell, Bun y Go
├── evals/        # bancos con modelos reales y sus resultados
└── docs/         # decisiones, diseño, plan, despliegue y guía
```

| LAYER | TECH |
| :--- | :--- |
| **Runtime** | Pi Coding Agent |
| **Launcher, sesión, revisor y dentro de Pi** | TypeScript + Bun |
| **Instalador** | Go 1.27 |
| **Índice de código** | CodeGraph |
| **Delivery** | GitHub Actions · releases preview |

---

## // 07_ DESARROLLO

```bash
(cd go && go build -o ../dist/n-ein-install ./cmd/n-ein-install)
./dist/n-ein-install runtime --source .
./bin/n-ein-dev
```

`./scripts/check.sh` ejecuta los checks deterministas de shell, Bun y Go y prueba un paquete instalado fuera del checkout, sin llamadas a modelos; el [workflow](.github/workflows/check.yml) repite ese recorrido. Las evaluaciones con modelos se lanzan aparte.

---

## // 08_ DOCS

| | |
| :--- | :--- |
| [Guía de uso](docs/guia.md) | todo el detalle: modelos, relevo, memoria, instalación, hotfix y launcher |
| [Empieza aquí](docs/START_HERE.md) | contexto del proyecto y estado de cada corte |
| [Decisiones](docs/01-decisiones.md) | índice de lo acordado, con un archivo por decisión |
| [Diseño](docs/02-diseno.md) | recorrido, skills, continuidad, voz y estilo |
| [Despliegue](docs/05-despliegue.md) | canales, hogar gestionado y releases |
| [Evidencia](evals/results/) | qué se ha comprobado y con qué resultado |

---

## // 09_ ESTADO

Preview. La versión de esta entrega es [0.15.0-alpha.1](https://github.com/samuhlo/n_ein/releases/tag/v0.15.0-alpha.1); las notas de cada versión están en [docs/releases](docs/releases/). Pendientes: promoción a estable y aceptación gráfica de Omarchy. El modelo local sigue descartado.

---

<div align="center">
<br />

<code>DESIGNED & CODED BY <a href="https://github.com/samuhlo">samuhlo</a></code>

<small>Lugo, Galicia</small>

</div>
