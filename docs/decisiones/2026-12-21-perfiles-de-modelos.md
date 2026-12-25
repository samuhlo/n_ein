# Perfiles de modelos y salida por cuota (21 de diciembre)

Samu pidió «guardar perfiles de modelos para cada cosa. Por ejemplo, uno todo de claude, otro todo de chatgpt otro mixto» y que, sin cuota, pudiera «elegir aparte de esperar, cambiar de modelos».

- **Un perfil es la tabla con nombre**: el principal y las cuatro clases. `models.json` gana `profiles` y `profile` (el activo) y `agents` sigue siendo la tabla efectiva, así que el enrutador, el revisor y el launcher no cambian y una versión anterior sigue leyendo el fichero, sin migración. El esfuerzo de Claude Code queda fuera del perfil.
- **Editar con un perfil activo guarda en ese perfil** (elegido por Samu, frente a un perfil como foto fija con estado «modificado»). Si una versión anterior cambió la tabla con un perfil activo, manda la tabla y la siguiente escritura los iguala.
- **Sin perfiles de serie** (elegido por Samu): sus ids de modelo habría que mantenerlos en cada versión. «paquete» son los valores de `runtime.json` y es un nombre reservado.
- **El cambio por cuota vale solo para esa sesión** (elegido por Samu): el perfil activo del canal no se toca, y al restablecerse la cuota no hay que acordarse de volver. La sesión sigue con el perfil como si se hubiera abierto con él; con `nein/auto`, el encargo conserva su clase.
- **Sigue sin cambiarse de modelo en silencio.** La regla del 3 de noviembre se mantiene: el cambio lo elige el usuario en el selector, que avisa de que el modelo nuevo relee la conversación sin caché.
- Fuera: perfiles con pin por repositorio (ya descartados el 3 de noviembre) y `nein claude`, que tiene su propio sistema de límites.

Comprobado con Pi real por RPC y proveedores simulados; no se ha observado un corte real de cuota. Detalle en [su encargo](../work/closed/2026-12-21-perfiles-modelos.md).
