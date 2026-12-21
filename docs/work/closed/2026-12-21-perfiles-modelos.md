# Perfiles de modelos

Estado: cerrado · Rama: feat/perfiles-modelos · Tests: scripts/check.sh
Autorización: implementar las tres entregas en una rama nueva («Implementarlo ahora», 21 de diciembre); sin push, publicación ni cambios en la instalación personal.
Objetivo: guardar juegos de modelos con nombre (todo Claude, todo ChatGPT, mixto…) y activarlos desde los paneles; si la cuota corta un turno, poder cambiar de modelos además de esperar.
Siguiente: ninguno; queda en la rama hasta que Samu pida integrarla.

## Pedidos

- «guardar perfiles de modelos para cada cosa. Por ejemplo, uno todo de claude, otro todo de chatgpt otro mixto» → `models.json` del canal (Go `internal/models` y `pi-package/models.ts`), panel `/modelos` de Pi y de `nein tui`, portada. Probar: guardar lo actual con un nombre, activar otro y ver que la tabla efectiva (`agents`) cambia; renombrar y borrar; un lector de la versión anterior (solo `schema` y `agents`) sigue entendiendo el fichero; los consumidores de la tabla (enrutador, revisor, launcher) no cambian.
- «Si me quedo sin cuota de suscripcion que me permita tambien elegir aparte de esperar, cambiar de modelos» → selector de `pi-package/extensions/usage.ts`, enrutador `nein/auto`, visible también en `nein tui` por RPC. Probar: un corte por cuota ofrece, además de esperar, cada perfil que responde con otra suscripción no agotada; elegirlo cambia el modelo de esta sesión y continúa ya; rechazar o escribir no cambia nada; sin perfil válido, la pregunta queda como hoy; sin hora conocida también se ofrece el cambio.

## Decisiones

- **Mismo fichero, mismo esquema.** `models.json` gana `profiles` (nombre → juego) y `profile` (el activo); `agents` sigue siendo la tabla efectiva. Los dos lectores conservan las claves que no conocen, así que una versión anterior no se rompe y no hay migración.
- **Editar con un perfil activo guarda en ese perfil** (elección de Samu). Si `agents` y el perfil activo difieren (lo editó una versión anterior), manda `agents` y la próxima escritura los iguala.
- **El cambio por cuota vale solo para esa sesión** (elección de Samu): el perfil activo del canal no se toca.
- **Sin perfiles de serie** (elección de Samu): solo «paquete», los valores de `runtime.json`, que no se guarda ni se edita.
- **El perfil va en el título del panel, no en una fila**: `p` pasa al siguiente (paquete, guardados y la tabla sin nombre si la hay), `g` guarda como, `n` renombra, `x` borra. Así las filas no cambian de sitio y nada se escribe hasta guardar. Al activar otro perfil se escribe la tabla entera, no solo las filas cambiadas.
- El perfil incluye el principal y las cuatro clases. El esfuerzo de Claude Code queda fuera del perfil, y `nein claude` fuera del cambio por cuota: tiene su propio sistema.
- **El perfil elegido rige la sesión como si se hubiera abierto con él**: su principal y, si es `nein/auto`, su tabla, que el enrutador recibe por `pi.events` y conserva hasta que la sesión acabe; el encargo sigue en su clase. Solo se ofrecen los perfiles que responderían con otra suscripción no agotada, tres como mucho.
- El cambio nunca es silencioso: siempre lo elige el usuario en el selector, que avisa de que el modelo nuevo relee la conversación sin caché.
- Fuera de alcance: perfiles con pin por repositorio (descartados el 3 de noviembre).

## Tareas

- [x] T1 · Perfiles en `models.json` — `go test ./internal/models` y `tests/models-profiles.ts` (rojos antes), los dos contra `tests/fixtures/models-profiles.json`; `tests/models.ts` sigue verde.
- [x] T2 · Perfiles en los paneles — `go test ./internal/tui -run TestModelsPanel` (seis pruebas nuevas, comprobadas quitando la lógica), `tests/models-profiles.ts` (colgaba antes: el panel no conocía `g`), `tests/banner.ts` y `TestConfigViewShowsModelsFromChannelData` (rojos antes).
- [x] T3 · Cambiar de perfil tras el límite — `tests/usage-resume.ts` y `tests/router.ts` (rojos antes) y `tests/usage-switch-pi.ts` con Pi real por RPC, con modelo fijo y con `nein/auto` (falla si la tabla no llega al enrutador); `TestSessionProfileIsVisible` (rojo antes).
- [x] T4 · Documentación y suite — guía, diseño, README y decisiones; `./scripts/check.sh` completo con `CHECK_EXIT=0` sobre el código final.

## Registro

Petición original (21 de diciembre): «Necesito que hagas una valoracion para agregar una mejoro que me permita guardar perfiles de modelos para cada cosa. Por ejemplo, uno todo de claude, otro todo de chatgpt otro mixto ... Asi me seria mas comodo. Si me quedo sin cuota de suscripcion que me permita tambien elegir aparte de esperar, cambiar de modelos. Hazme una valoracion de la propuesta, como encajaria y un plan para integrarla». Tras la valoración eligió: guardar en el perfil activo, cambio por cuota solo en la sesión, sin perfiles de serie e «Implementarlo ahora».

Resultado: perfiles en `models.json`, en los dos paneles y en la pregunta del límite de uso. Commits: T1 `8d1a926`, T2 `bfe2556`, T3 `678fa47`, revisión y documentación `fd240a1`, y el cierre con el doble de `tests/ordinary-pi.ts`, que no tenía `events`. Comprobado además que el código de `main` lee y escribe un fichero con perfiles sin perderlos.

Pendiente: no se ha observado un corte real de cuota (proveedores simulados y Pi real por RPC). Una sesión que pasó a otro perfil por cuota no ve los cambios guardados después en `/modelos` hasta que acaba. El pie de `nein tui` no dice el perfil activo del canal, solo el de la sesión.
