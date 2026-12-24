# Runtimes al día desde el launcher (19 de noviembre)

Samu vio que Pi y Claude Code se quedaban atrás (Pi 1.0.2 frente a 1.5.2, Claude Code 2.1.302 frente a 2.1.311) y que usar un modelo nuevo exige subir esa base. Rechazó el aviso solo informativo: quiere que se compruebe si la actualización rompe algo y, si no, actualizar desde el launcher. Aprobó el plan con «hazlo» y «autorizo todo». Decisiones:

- **Una subida de runtimes es una versión normal de n_ein.** Reutiliza matriz, attestation y `u` en el launcher. Descartados: comprobar en la máquina del usuario (el paquete no lleva los tests) y conjuntos de runtimes aparte del paquete (otra vía de instalación).
- **El vigía (`runtimes.yml`) publica preview sin aprobación previa;** la puerta es pulsar `u`. La estable no se publica sola. Su PR a main lleva el mismo commit, y `release.yml` rechaza una release que baje runtimes ya publicados.
- **Selección:** cuarentena de 3 días; Pi y puente juntos según el peer del puente; Claude Code por su etiqueta `stable`, que ya va con retraso; CodeGraph con el SHA-256 que publica GitHub.
- **Grupos y memoria en issues:** si la matriz falla, cada grupo se prueba por separado, lo que rompe queda bloqueado en un issue `runtimes` y el resto se publica en otra vuelta. Cerrar el issue desbloquea esas versiones.
- **Puente revisado:** una versión del puente con llamadas de red nuevas espera a que Samu cierre su issue de revisión como completado; la revisión de 0.9.3 no se hereda.
- **En la máquina:** `doctor` arranca Pi con las extensiones de n_ein sin red, una actualización que no lo pasa se revierte sola, Sistema ofrece volver a la versión anterior y la limpieza conserva los runtimes de la instalación y de su backup más reciente.

La primera subida siguió la propia regla: Pi 1.5.2, puente 0.12.0, Claude Code 2.1.311 y CodeGraph 1.6.2; el puente 0.13.0 y CodeGraph 1.6.3 seguían en cuarentena. Detalle en [despliegue](../05-despliegue.md#runtimes-al-día).
