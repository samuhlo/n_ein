# cuaderno

API pequeña de notas personales. Cada persona solo ve sus notas.

    bun test

## Exportar

`POST /exports` guarda las notas de quien lo pide en `EXPORT_ROOT` y devuelve un enlace de descarga
firmado con `EXPORT_SECRET`, válido quince minutos y solo para esa persona. Sin `EXPORT_SECRET` el
servicio no arranca.
