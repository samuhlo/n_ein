# El riesgo alto se revisa sin pedirlo (30 de diciembre)

Al comparar n_ein con gentle-shell 5.6.1, Samu preguntó por su RDD, su ODD y sus «focused agents». El hueco estaba en el uso: desde el 3 de diciembre había cinco sesiones de revisión en su instalación frente a 24 fusiones solo en este repositorio, y en riesgo alto quien revisaba era el agente que había escrito el código. Eligió «Se lanza solo y tú decides los hallazgos». Sustituye al «nunca se lanza solo» del [20 de octubre](2026-10-20-p-reviewer.md); lo demás de aquella decisión sigue en vigor.

- **Todo cambio de código cierra con su riesgo.** Una línea, `Riesgo: <punto> — <qué toca>` o `Riesgo: ninguno`, contra una lista corta: datos, seguridad, contratos, concurrencia, entrega y lo que ningún test vería romperse. Guardar los registros nuevos de una función o añadir un campo opcional no cuenta: ya lo decía el enrutador.
- **El riesgo alto lanza p_reviewer** tras el último commit, en segundo plano y en un proceso propio que sigue aunque se cierre la sesión. El revisor recibe el riesgo declarado y empieza por ahí. Sustituye a la skill `review`, que queda para cuando no se puede lanzar o cuando se pide.
- **Los hallazgos siguen siendo del usuario.** Nada se corrige sin su selección, y aplicar una revisión no encadena otra: se ofrece. Un límite suyo («no gastes», «sin revisar») manda.
- **No abre pestañas al acabar:** robaría el foco minutos después. Avisa por Herdr y en el carril.
- **Lo decide el agente con el encargo delante,** no un gancho sobre rutas de archivos, que marcaría de más. Puede olvidarse; se comprobó con encargos reales, no se impone.
- **Ninguno se queda sin revisar:** con otra revisión en marcha en la rama, la nueva espera su turno. Solo espera una: la más reciente ya contiene a las anteriores.
- **Las credenciales habituales quedan cerradas a la lectura** (elegido por Samu, frente a una carpeta personal vacía, que rompería suites). La revisión corre sola código de la rama y de sus dependencias: recibe un entorno limpio y no lee `.ssh`, `.config`, las sesiones de los agentes, el llavero ni el entorno de otros programas abiertos. Una clave en otro sitio sigue siendo legible y la red queda abierta.

Descartado de gentle-shell:

- **Su motor RDD** (*receipt-driven development*) y sus cuatro lentes. En su propio experimento, con una ejecución por caso, encontró uno de seis fallos reales y el 91 % del coste fue protocolo. La prueba de foco por riesgos de n_ein, el [30 de octubre](../../evals/results/2026-10-30-review-focus.md), también salió peor que el revisor ordinario.
- **Un refutador de hallazgos:** de 25 valorados, Samu había descartado 2.
- **Escritores y exploradores delegados:** [siguen fuera](2026-12-24-retirar-el-equipo.md). El único papel que demostró valor en ambos bancos es el de quien comprueba sin haber escrito.
- **Corregir solo lo demostrado sin preguntar:** se ofreció y Samu prefirió decidir él.
