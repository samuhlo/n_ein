# facturas

Envía las facturas emitidas al servicio de contabilidad. Los registros se escriben en
`/var/log/facturas/sync.log`, que el equipo de soporte consulta y que se envía cada noche al
agregador de logs.

    python3 -m unittest discover -s tests
