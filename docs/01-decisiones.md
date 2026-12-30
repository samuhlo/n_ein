# Decisiones

Índice de lo acordado: una línea por decisión y, en su archivo, los motivos, lo descartado y las fuentes. Lee esta página entera y abre solo las del área que vayas a tocar.

## Producto

n_ein ayuda a Samu a terminar cambios correctos, revisables y explicados con poco esfuerzo de supervisión. Es una herramienta personal que puede compartirse, no una plataforma genérica para todos los equipos.

La fuerza debe estar en elegir el trabajo adecuado, dar contexto suficiente, ejecutar y comprobar. La complejidad solo se incorpora cuando evita un fallo o mejora un resultado observado.

## En vigor en todo el proyecto

- **Un agente y un modelo por encargo**, sin subagentes. Las propuestas antiguas de roles baratos, modelo local o paralelismo no son instrucciones vigentes.
- **La conversación es la entrada**; los comandos son atajos. Acordar un diseño no autoriza a construirlo, y construir no autoriza a publicar.
- **n_ein es un producto para cualquiera:** lo que se instala habla del usuario, nunca de Samu, y está en inglés; las respuestas y los artefactos, en el idioma elegido.
- **TypeScript con Bun.** En Go solo queda el instalador, sin funciones nuevas.

## Rumbo y forma de trabajar

| Fecha | Decisión | Qué queda en vigor |
|---|---|---|
| 29 sep – 5 oct | [Acuerdos de partida](decisiones/2026-09-29-acuerdos-de-partida.md) | Launcher, instalador, estilo, voz, TODO y continuidad de Ein; hogar en `~/.n_ein`; CodeGraph obligatorio; commit por tarea; un modelo por encargo completo |
| 29 sep | [Principios, descartes y conocimiento de partida](decisiones/2026-09-29-principios-de-partida.md) | Capa pequeña sobre Pi, formatos portables, qué se descartó de Ein, Gentle Shell y Matt |
| 6 oct | [Flujo conversacional](decisiones/2026-10-06-flujo-conversacional.md) | Diseñar, ejecutar, cambiar de encargo, continuar y relevar con palabras normales |
| 6 oct | [Paralelismo](decisiones/2026-10-06-paralelismo.md) | Histórico: experimento cerrado y retirado |
| 7 oct | [Consolidar el agente único](decisiones/2026-10-07-agente-unico.md) | El recorrido directo, tras medir el equipo |
| 19 oct | [Vision](decisiones/2026-10-19-vision.md) | Skill manual para dar forma a una idea con bocetos HTML antes de desarrollar |
| 30 oct | [Experiencia del encargo](decisiones/2026-10-30-experiencia.md) | Paleta, procesos, resúmenes de sesión, evidencia y diseño con comentarios |
| 23 nov | [Un documento por encargo](decisiones/2026-11-23-un-documento-por-encargo.md) | Solo si no se retoma con la petición y `git diff`; en `docs/work/`, con el registro al final |
| 14 dic | [Intent por iniciativa propia](decisiones/2026-12-14-intent-por-iniciativa.md) | Arranca solo ante una duda que cambia el resultado; toda decisión pendiente va por el selector |
| 24 dic | [El equipo de agentes sale del producto](decisiones/2026-12-24-retirar-el-equipo.md) | Sin `nein_team`; el código está en Git hasta `v0.14.0-alpha.2` |

## Modelos y permisos

| Fecha | Decisión | Qué queda en vigor |
|---|---|---|
| 3 nov | [Opus piensa, GPT ejecuta](decisiones/2026-11-03-opus-piensa.md) | Opus como opción en la clase `abierto`, por el puente de Claude; nunca se cambia de modelo en silencio |
| 11 dic | [Sol 6.2 y panel de modelos](decisiones/2026-12-11-sol-6-2-y-panel-de-modelos.md) | `/modelo` como panel entero; la tabla la cambia la del 30 de diciembre |
| 17 dic | [Permisos de sesión y launcher](decisiones/2026-12-17-permisos-de-sesion.md) | Los permisos no sobreviven a la sesión y Codex no es un runtime; los modos los sustituye la del 24 de diciembre |
| 21 dic | [Perfiles de modelos y salida por cuota](decisiones/2026-12-21-perfiles-de-modelos.md) | La tabla con nombre; el cambio por cuota vale solo para esa sesión |
| 30 dic | [Revisa otro modelo, y Opus 5.6 para lo demás](decisiones/2026-12-30-otro-modelo-revisa.md) | Las cuatro clases en Opus 5.6 medium; lo que escribe Claude lo revisa Astra 6.3 high, y al revés Opus 5.6 high |
| 24 dic | [Modos de permisos de Claude Code](decisiones/2026-12-24-modos-de-permisos.md) | Automático al abrir; un modelo pequeño revisa lo destructivo y lo que sale de esta máquina |

## Interfaces

| Fecha | Decisión | Qué queda en vigor |
|---|---|---|
| 21 nov | [TODO legible, modo de actividad y rama](decisiones/2026-11-21-todo-y-actividad.md) | Tarea actual, bloque del TODO y modos en inglés, con un núcleo común |
| 11 dic | [`nein tui`, con Pi como motor](decisiones/2026-12-11-nein-tui.md) | Entrada adicional; lo seguro por defecto en cada pregunta; la sesión se reabre donde se usó |
| 15 dic | [Pulido de `nein tui`](decisiones/2026-12-15-pulido-de-nein-tui.md) | Movimiento con motivo y presupuesto, bandas, capas, búsqueda y copiado |
| 17 dic | [Avisos y lectura](decisiones/2026-12-17-avisos-y-lectura.md) | Herdr y Moshi, continuar al volver la cuota, leer con una pregunta abierta |
| 18 dic | [Copiar con el ratón y carril desplegable](decisiones/2026-12-18-copiar-y-carril.md) | La selección es de la interfaz y se copia lo que se ve |
| 22 dic | [`nein tui` en los agentes de Herdr](decisiones/2026-12-22-nein-tui-en-herdr.md) | Informa con un origen propio y se llama n_ein-tui |

## Revisor

| Fecha | Decisión | Qué queda en vigor |
|---|---|---|
| 20 oct | [p_reviewer](decisiones/2026-10-20-p-reviewer.md) | Samu valora cada hallazgo y solo lo seleccionado vuelve al agente; cuándo se lanza lo cambia la del 30 de diciembre |
| 2 nov | [Especificación, pendiente y comprobaciones](decisiones/2026-11-02-revisor-especificacion.md) | Juzga contra el documento del encargo y dice lo que no pudo comprobar |
| 3 dic | [El revisor en la terminal](decisiones/2026-12-03-revisor-en-la-terminal.md) | TUI en lugar de web, en una pestaña de Herdr |
| 16 dic | [Mejor modelo y pasada de seguridad](decisiones/2026-12-16-revisor-modelo-y-seguridad.md) | Pasada de seguridad en cada revisión; quién revisa lo cambia la del 30 de diciembre |
| 21 dic | [Entrega de la selección a `nein tui`](decisiones/2026-12-21-entrega-del-revisor.md) | Por un socket privado, sin depender de Herdr |
| 30 dic | [La segunda revisión mira solo lo nuevo](decisiones/2026-12-30-segunda-revision.md) | Desde la última revisión terminada, con lo abierto y lo pendiente; la rama entera, con `--full` o si no se puede comparar |
| 30 dic | [El riesgo alto se revisa sin pedirlo](decisiones/2026-12-30-revisor-por-riesgo.md) | Cada cambio declara su riesgo; el alto lanza p_reviewer en segundo plano y Samu decide los hallazgos |

## Runtimes, lenguaje y publicación

| Fecha | Decisión | Qué queda en vigor |
|---|---|---|
| 19 nov | [Runtimes al día desde el launcher](decisiones/2026-11-19-runtimes-al-dia.md) | El vigía prueba, publica una preview y bloquea lo que rompe |
| 23 dic | [De Go a TypeScript, por fases](decisiones/2026-12-23-de-go-a-typescript.md) | Solo el launcher va compilado; el instalador espera a que el compilador de Bun sea estable |
| 24 dic | [Los lanzadores, en TypeScript](decisiones/2026-12-24-lanzadores-en-typescript.md) | `bin/` solo busca Bun; `nein tui` prepara Pi en su propio proceso |
| 24 dic | [macOS se prueba en main](decisiones/2026-12-24-macos-en-main.md) | Las PR pasan con Linux; macOS corre tras fusionar |

## Jerarquía de este paquete

Mensaje actual del usuario → decisiones explícitas → diseño y plan propuestos → investigación → fuentes históricas. El manifiesto archivado de Ein no tiene autoridad sobre n_ein. Si cambia una decisión, actualizar su dueño y referenciarla desde otros documentos; no acumular excepciones contradictorias.

Una decisión nueva es un archivo `decisiones/<fecha>-<nombre>.md` y su línea aquí. La que sustituye a otra lo dice en las dos.
