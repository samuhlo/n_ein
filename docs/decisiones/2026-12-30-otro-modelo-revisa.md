# Revisa otro modelo, y Opus 5.6 para lo demás (30 de diciembre)

Samu, tras ver una revisión: «siempre deberia ser con otro modelo, por ejemplo, si se hace con claude, deberia pasar a chatgpt. Opus 5.6 en high y luego Astra 6.3 high serian los modelos para las revisiones. Y realmente luego por lo que vi con opus 5.6 en medium para todo el resto va genial, asiq ponlo por defecto».

- **Lo que escribe Claude lo revisa Astra 6.3 high; lo que escribe ChatGPT, Opus 5.6 high.** Sustituye al modelo de la clase `riesgo` del [16 de diciembre](2026-12-16-revisor-modelo-y-seguridad.md): con una tabla de una sola familia, el revisor era el mismo modelo que había escrito el código.
- **El autor es el modelo de la sesión que lanza la revisión.** Pi lo deja en el entorno con cada respuesta, también con `nein/auto`; Claude Code se identifica solo. Desde una terminal suelta cuenta el autor de la revisión anterior de la rama y, sin ella, el modelo de la clase ordinaria. Una rama escrita por varios modelos cuenta como del que la cierra.
- **Si el otro no está disponible, revisa el de la misma familia y lo dice** (elegido por Samu, frente a no revisar). La cabecera avisa de que es la familia que escribió el código.
- **Las cuatro clases van a Opus 5.6 medium,** en el paquete y en la instalación de Samu. El principal del paquete sigue siendo `nein/auto`. La clase mecánica también elige quién revisa los permisos en automático y quién resume la conversación, así que las dos cosas pasan a Opus.
- **El paquete pide ahora una suscripción de Claude.** Quien solo tenga ChatGPT verá un error que dice cómo seguir y puede elegir su tabla en `/nein:models`.
- **`[luna]`, `[sol]` y `[sol high]` llevan a esos modelos** diga lo que diga la tabla. Antes eran alias de clase y, con todo en Opus, habrían dejado sin salida el aviso de cuota agotada, que recomienda `[sol high]`.

Sin banco propio: que Opus 5.6 medium baste en todas las clases es la experiencia de Samu, no una medición. El [reparto anterior](2026-12-11-sol-6-2-y-panel-de-modelos.md) salía del banco del 5 de octubre, y el [banco de seguridad](../../evals/results/2026-12-16-revisor-seguridad.md) del revisor se midió con Fable 5.2 y Sol 6.2, no con esta pareja.
