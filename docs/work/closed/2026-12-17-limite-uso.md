# Continuar tras el límite de uso

Estado: cerrado · Rama: feat/permisos-012 · Tests: scripts/check.sh
Autorización: implementar, probar y volver a empaquetar 0.12.0-alpha.1 en local; sin publicar ni actualizar la instalación personal.
Objetivo: que la cuenta atrás de la cuota no se quede congelada y que, si el límite corta un turno, n_ein pregunte si debe seguir solo al restablecerse.
Siguiente: ninguno; se publica con la release 0.12.0-alpha.1.

## Pedidos

- «si salta el limite de uso, que pregunte si quiero continuar cuando se restablezca automaticamente o no» → extensión de cuotas de Pi, selector en Pi y `nein tui`. Probar: corte por límite con hora conocida pregunta una vez; aceptar envía la continuación al llegar la hora; rechazar, escribir o cerrar no envía nada; sin hora conocida solo avisa; el semanal muestra día y hora; un error que no es de cuota no pregunta.
- «refrescar lo del tiempo que le queda a las 5h» → línea de estado de Pi y carril de `nein tui`. Probar que la cuenta atrás cambia sin respuestas nuevas y que una ventana reiniciada baja a 0 %.

## Decisiones

- Al aceptar, se envía «Continúa donde lo dejaste» con el mismo modelo; los avisos de Herdr y Moshi llegan por el final del turno. Se pregunta solo cuando el límite corta un turno. El semanal también se ofrece, con día y hora.
- La hora sale del mensaje de error si la trae y, si no, de la última lectura de cuota de ese proveedor, más un minuto de margen. El reloj se consulta cada 30 s, así que la suspensión del equipo no descuadra la hora.
- Claude Code queda fuera: tiene su propio sistema.

## Tareas

- [x] T1 · Cuenta atrás que se refresca — tests/usage-resume.ts con reloj simulado (rojo antes) y TestScheduledResumeIsVisible (rojo antes).
- [x] T2 · Preguntar y continuar tras el límite — tests/usage-resume.ts (aceptar, rechazar, escribir, ocupada, sin hora, otro error, nuevo corte), tests/usage-pi.ts con Pi real por RPC y tipos contra Pi 1.10.0.
- [x] T3 · Suite y paquete — `./scripts/check.sh` completo en `4400991` y paquete macOS arm64 desde una copia limpia de ese commit, con instalación de prueba y SHA-256 correctos.

## Registro

T1 y T2 `6fb1cbe`; `4400991` evita que un rechazo de Claude sin cuota agotada ofrezca esperar, detectado al revisar el cambio. Comprobado con reloj simulado y Pi real por RPC; no se ha observado un corte real de cuota tras el cambio. Claude Code sigue con su propio sistema.
