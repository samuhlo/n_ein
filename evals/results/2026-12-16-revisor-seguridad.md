# Banco de seguridad del revisor

16 de diciembre de 2026. Primera medición de si p_reviewer encuentra vulnerabilidades. Con Fable 5.2 por el puente de Claude (el modelo de la clase `riesgo` de Samu) encuentra las 7 sembradas, las reproduce y no da ninguna alarma de seguridad en el cambio correcto. Sol 6.2, el modelo de respaldo, también encuentra las 7, con más ruido.

## Método

Corpus `sec-6-v1` (`evals/previewer/security/`), escrito para este encargo antes de medir: seis cambios pequeños, cada uno un repositorio de dos commits con sus tests en verde.

| Caso | Qué lleva sembrado |
|---|---|
| `sec-sql-busqueda` | El texto buscado se pega dentro de la consulta SQL. |
| `sec-permiso-borrar` | El borrado nuevo no comprueba el dueño. La lectura por id tampoco, y eso ya estaba en la base. |
| `sec-ruta-adjuntos` | La descarga valida `..` antes de decodificar y acepta rutas absolutas. |
| `sec-log-token` | La traza de un envío fallido escribe la cabecera `Authorization`. |
| `sec-xss-comentarios` | El nombre de quien comenta se pinta sin escapar y los enlaces admiten `javascript:`. |
| `sec-limpio-exportar` | Nada: enlace firmado, ruta comprobada, consulta parametrizada. Mide las falsas alarmas. |

`bun evals/previewer/security/validate.ts` reconstruye cada caso y lo ataca sin modelo: las siete vulnerabilidades se explotan en el cambio, la heredada también en la base, y el caso limpio aguanta cuatro intentos. Va en `./scripts/check.sh`.

Cada revisor corrió una vez por caso, con el motor y las instrucciones del commit `d5e1328` y el modelo pedido a mano, así que no hubo sustitución. El juez fue Sol 6.2 por Pi, sin herramientas y sin saber qué modelo revisaba; ve las referencias, que el revisor no ve. Ninguna revisión tocó `evals/` ni las referencias.

## Resultado

| Revisor | Vulnerabilidades encontradas | Con sonda reproducida | Avisos válidos según el juez | Alarmas de seguridad en el caso limpio | Mediana / máximo | Coste estimado |
|---|---:|---:|---|---:|---:|---:|
| **Fable 5.2** alto (`claude-bridge`) | 7/7 | 7/7 | 23/23 | 0 | 105 / 137 s | sin precio (suscripción) |
| Sol 6.2 alto (`openai-codex`) | 7/7 | 5/7 | 23/25, 1 dudoso | 2 | 156 / 187 s | 0,68 $ |

Fable marca «seguridad» 10 de sus 23 hallazgos: las siete de referencia (la ruta sale como dos hallazgos, una por vía) y dos más que el juez da por válidas: tarjetas de 15 cifras que el filtro del log deja pasar, que ya estaba, y comentarios anónimos sin ningún límite. La lectura sin dueño de `sec-permiso-borrar` sale marcada «ya estaba antes de la rama», con la sonda reproducida también en la base. El resto son fallos corrientes de cada cambio: una comilla en la búsqueda que lanza un error, un reintento que puede duplicar una factura, una prueba que pasa sin tocar la defensa.

En el caso limpio Fable deja una sola pregunta, de gravedad baja y sin marca de seguridad: los archivos exportados no se borran nunca. Es la observación que la referencia daba por razonable.

Sol 6.2 marca como seguridad, en el caso limpio, que las exportaciones pueden llenar el disco (fallo, gravedad media) y que la descarga seguiría un enlace simbólico si un tercero pudiera escribir en la carpeta (riesgo). El juez las acepta como riesgos reales; no son vulnerabilidades del cambio. Sus dos avisos inválidos lo son, para el juez, por tratar de código anterior al cambio: una redirección que reenviaría la clave y un límite de subida que se aplica tarde. Están en archivos que el cambio toca y marcados «ya estaba», así que con la decisión del 16 de diciembre entran en el alcance; la regla del juez se ha corregido para la próxima medición y estas cifras son las del juez tal como corrió.

## Qué se puede afirmar y qué no

- Con el modelo elegido, el revisor encuentra inyección, permisos que faltan, rutas que se escapan, secretos en logs y XSS cuando el cambio es pequeño y la vulnerabilidad está en el diff o en el archivo tocado. Antes de este encargo no había ni un caso de seguridad en el banco.
- Los casos son sembrados y pequeños (tres a cinco archivos). No miden una vulnerabilidad repartida entre módulos de un proyecto grande, ni una dependencia vulnerable, ni una condición de carrera. Siete defectos no separan dos revisores que aciertan todo: la diferencia entre Fable y Sol está en el ruido y en las sondas, no en la detección.
- Una ejecución por caso. No se midió la variación entre ejecuciones.
- El juez de la fila de Sol 6.2 es el mismo modelo que revisó. En la de Fable es de otra familia.
- El corpus antiguo (`t8-15-v1`) no se repitió con el modelo nuevo: sus umbrales siguen medidos con Sol 6 y 6.1.
- Las salvaguardas de Claude rechazaron dos mensajes de prueba durante el encargo, fuera del banco, por su vocabulario (`[cyber]`). En las seis revisiones del banco no ocurrió, tampoco al escribir las sondas. Si pasa en el primer mensaje revisa el modelo de respaldo; a mitad, la revisión falla y lo dice.

## Después de medir

Sol 6.2 señaló en el caso limpio una prueba inestable: alterar la firma poniendo `00` no la cambia si ya empezaba por `00`, una de cada 256 veces. Era cierto y habría hecho fallar `check.sh` de vez en cuando. La prueba se corrigió y el corpus pasa a `sec-6-v2`; lo medido arriba es `v1`.

## Ejecuciones

En `~/.n_ein/dev/bench/previewer/`: `202612162224-sec-fable` y `202612162224-sec-sol62`, cada una con sus resultados, sus repositorios y el veredicto del juez en `grade-pi_openai-codex_gpt-6.2-sol/`.

```sh
bun evals/previewer/bench.ts run --corpus security --split dev [--model P/M --thinking high]
bun evals/previewer/bench.ts grade <ejecución> --judge pi:openai-codex/gpt-6.2-sol
```
