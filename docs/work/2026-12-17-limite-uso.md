# Continuar tras el límite de uso

Estado: activo · Rama: feat/permisos-012 · Tests: scripts/check.sh
Autorización: implementar, probar y volver a empaquetar 0.12.0-alpha.1 en local; sin publicar ni actualizar la instalación personal.
Objetivo: que la cuenta atrás de la cuota no se quede congelada y que, si el límite corta un turno, n_ein pregunte si debe seguir solo al restablecerse.
Siguiente: suite y paquete.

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
- [ ] T3 · Suite y paquete. Blocked by: T2.

## Registro

Dime todos los cambios implementados, esta el clear y el cambio de modelo a modelos?? Luego tengo un par de cosas mas antes de sacar la nueva version : si salta el limite de uso, que pregunte si quiero continuar cuando se restablezca automaticamente o no. Mirar de refrescar lo del tiempo que le queda a las 5h para que vuelva a funcionar.
