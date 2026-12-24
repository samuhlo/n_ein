# `nein tui` aparece en los agentes de Herdr y se llama n_ein-tui (22 de diciembre)

Samu no veía sus sesiones de `nein tui` entre los agentes de Herdr («no aparece en agents de herdr», «que aparezca como pi y claude») y pidió otro nombre para la «sesión propia» de la portada («muy mal nombre», «algo como n_ein-tui»).

- **Causa, comprobada con Herdr 0.8.0:** Herdr solo acepta los avisos del origen oficial `herdr:pi` en un panel donde ve un proceso `pi` en el grupo en primer plano. Detrás de `nein tui`, Pi corre en su propio grupo de procesos y en primer plano solo está `n-ein`. Un panel de prueba sin Pi ignoró los avisos de `herdr:pi` en los tres estados y aceptó los de un origen propio. Algún panel sí figuraba como `pi` porque Herdr había visto pasar el `pi --version` del arranque.
- **`nein tui` informa con un origen propio:** `custom:n_ein`, agente `n_ein-tui`. Pi en su interfaz sigue con `herdr:pi`, que le da además la reanudación nativa de Herdr.
- **Se suelta al cerrar la sesión** (`pane.release_agent`). Un origen propio no depende del proceso, así que Herdr no lo retira por su cuenta. Si Pi muere sin cierre ordenado, el panel sigue contando como agente hasta abrir otra sesión en él o cerrarlo.
- **Herdr no guarda la sesión de un origen que no es suyo,** así que `nein tui` deja de enviarla. Herdr no podía reanudar esa sesión igualmente: la abriría en la interfaz de Pi.
- **Nombre:** «n_ein-tui» en la portada, la guía y Herdr. El comando sigue siendo `nein tui`. Los documentos de versiones y encargos anteriores conservan «sesión propia».
- Descartado: `HERDR_AGENT=pi` sobre el launcher. Haría que Herdr leyese la pantalla de `nein tui` con las reglas de la de Pi.
