# Sol 6.2 en `nein/auto` y panel de modelos en `nein tui` (11 de diciembre)

Samu pidió actualizar el modelo de `nein/auto` («ya salio hasta 6.2 sol, creo que lo mejoraria») y «un mejor selector de modelos si este no va bien».

- **Ordinario, riesgo y abierto pasan a `openai-codex/gpt-6.2-sol`**, con el mismo esfuerzo que tenían (medium, high, high). Es el sucesor de Sol al mismo precio y Pi 1.7.0 ya lo usa como modelo por defecto de Codex. Mecánico sigue en `gpt-6-luna`: el catálogo no trae una Luna posterior.
- **Sin banco propio.** El reparto por clases sigue saliendo del [banco del 5 de octubre](../../evals/results/2026-10-05-modelos-de-trabajo.md), medido con Sol 6; que Sol 6.2 rinda igual o mejor en esos encargos es una suposición, comprobada solo con un turno real que respondió.
- **`nein/auto` sigue declarando 272K de contexto**, aunque Sol 6.2 admite 500K: Luna tiene 272K y por encima de esa cifra el precio de Sol se duplica.
- El revisor conserva su modelo fijo (`gpt-6.1-sol`), que es con el que se calibró. Sustituido el 16 de diciembre: [revisa el modelo de la clase de riesgo](2026-12-16-revisor-modelo-y-seguridad.md).
- Los ajustes guardados en `models.json` siguen mandando sobre el paquete: una instalación que fijó sus clases no cambia sola.
- **El `/modelo` de `nein tui` pasa a ser el panel de modelos entero.** El anterior eran dos listas que solo cambiaban el modelo de la sesión; la tabla de `nein/auto` no se podía tocar sin salir a la TUI de Pi, porque su panel no cruza por RPC. Ahora es la misma tabla que `/nein:models` más la fila de la sesión, y nada se aplica ni se escribe hasta guardar.
- **Go escribe `models.json` directamente**, con las reglas de `pi-package/models.ts`, en vez de pedírselo a Pi con un comando. El launcher ya lo leía en Go; así guardar no depende de que el motor siga vivo ni hay que esperar un aviso para saber si se guardó. El precio son dos escritores del mismo fichero: un ejemplo compartido por los tests de los dos lados (`tests/fixtures/models-settings.json`) fija el formato, y Go conserva los usos y las claves que no conoce.
- **El esfuerzo solo recorre los niveles que el modelo admite**, con la regla de Pi. Un nivel que Pi recortaría al usarlo no se ofrece.

Detalle en la [guía](../guia.md#n_ein-tui) y en [su encargo](../work/closed/2026-12-11-modelos-cuotas.md).
