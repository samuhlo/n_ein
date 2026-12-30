# Distribución y versiones

## Contrato aprobado el 9 de octubre

Samu pidió preparar la alpha para revisar antes de publicarla. Base `ed9f7c9`: incluye README/skill y estética Claude. `VERSION` identifica la próxima entrega; `runtime.json` fija las dependencias. Estado/evidencia de esta entrega en WORK.md.

| Tipo | Ejemplo | Canal |
|---|---|---|
| Alpha | 0.2.0-alpha.1 | preview |
| Siguiente alpha, también para hotfix | 0.2.0-alpha.2 | preview |
| Candidata de release | 0.2.0-rc.1 | preview |
| Entrega estable | 0.2.0 | stable |
| Parche estable | 0.2.1 | stable |
| Build local | 0.2.0-alpha.1+hotfix.abcdef1 | preview, instalación explícita |

`v` se usa en tags; el número SemVer completo tiene tres componentes. 0.x sigue siendo desarrollo inicial, aunque distribuido por el canal stable. Empezar en 0.2.0 evita retroceder desde 0.1.0-preview.3 al ordenar versiones. Tags y adjuntos publicados son inmutables. Se soporta la lectura de versiones antiguas, incluido `.hotfix.N`; no se crean nuevas series de ese tipo.

Una corrección urgente parte del tag afectado en `hotfix/*`, recibe el siguiente alpha.N o parche estable, y se incorpora a main. `scripts/verify-hotfix-branch.sh <tag-nuevo> <tag-base>` verifica la base explícita; la forma legacy sigue infiriéndola del nombre. El script local `hotfix-preview.sh` mantiene plan/apply/rollback y acepta alphas.

## Instalación

`install.sh` descarga un instalador de una release fijada y verifica SHA-256 antes de ejecutarlo. Su única labor de producto es invocar `n-ein-install fetch` con los argumentos originales. Go consulta las releases publicadas, descarta drafts/incompletas y versiones de otro canal, ordena SemVer y comprueba el paquete antes de ejecutar el instalador incluido en él. Una selección por canal no retrocede de versión; `--version` permite elegir explícitamente una anterior. No se usa `/releases/latest` para preview.

Aviso en el launcher, desde el 18 de octubre: la portada consulta las releases de su canal sin bloquear (caché de diez minutos en `cache/update-<canal>.json`, seis horas hasta la 0.13.0-alpha.1; un fallo de red no avisa ni se guarda) y ofrece `u Actualizar`, que ejecuta `n-ein-install fetch --channel <canal>` del paquete instalado y reabre el launcher nuevo. Los checkouts de desarrollo no consultan. Desde el 14 de diciembre, `enter` sobre «actualizaciones» en Sistema ignora esa caché y pregunta en el momento: una versión publicada hace menos de seis horas no aparecía hasta que caducaba.

Desde el 19 de noviembre el aviso también lee el `runtime.json` de esa versión (raw de GitHub, en la misma caché) y dice qué runtimes trae, con la versión instalada y la nueva (`Claude Code 2.1.326 → 2.1.331`), partidos en líneas que caben; Sistema marca cada uno que cambia. Desde el 2 de diciembre lee además la marca `n_ein-release` de sus notas: si el código de n_ein que lleva ya está instalado, el aviso dice «solo programas base». `n` (Novedades, en la portada) imprime fuera de la TUI las notas de cada versión publicada desde la instalada, hasta diez, con el resumen y el enlace oficial de cada programa que escribe el vigía, y vuelve a la portada con enter. Con la misma caché lee los issues abiertos del vigía y enseña en Sistema lo que no publicó: «necesita adaptar n_ein» o «espera tu revisión del código»; eso no se ofrece con `u`. `setup` restaura la instalación anterior si la nueva no pasa `doctor`, y Sistema ofrece «versión anterior», que pide confirmación fuera de la TUI y avisa de que las sesiones creadas con un Pi más nuevo pueden no abrirse. Tras un `setup` correcto se conservan los runtimes de cada instalación y de su backup más reciente, solo se borran carpetas con marcador de n_ein y quedan los tres backups más nuevos.

Comando corto, decidido el 17 de octubre: `curl -fsSL https://samuhlo.github.io/n_ein/install.sh | bash`. Sin canal ni versión, `fetch` busca stable y, solo si la API confirma que no hay ninguna completa para la plataforma, usa preview y lo anuncia (`// 000 SIN STABLE`). Un error de red o HTTP no activa esa sustitución, ni tampoco un `--channel` explícito. Al publicarse la primera stable, el mismo comando pasa a instalarla. El job `pages` de `publish.yml`, que usan `release.yml` y el vigía de runtimes, despliega en GitHub Pages el `install.sh` verificado de la release recién publicada; requiere Pages activado con origen «GitHub Actions». Homebrew tap, AUR y mise quedan valorados para más adelante como envoltorios del mismo instalador; .deb/.rpm y Nix no encajan con la instalación de usuario y los runtimes gestionados.

El bootstrap de cada release fija su propio tag. Al preparar VERSION, actualizar también la referencia del bootstrap de la raíz; el build genera el adjunto con la versión recibida. Esto permite conservar un bootstrap versionado y comprobarlo contra los mismos assets antes de publicar. El instalador no necesita gh ni jq. `N_EIN_BOOTSTRAP_BASE_URL` y `N_EIN_RELEASE_API` se reservan a pruebas locales con un servidor de fixtures; no aparecen en el recorrido normal.

Node y Bun se descargan con URL/hash fijados y se extrae solo el ejecutable declarado. Se comprueba la versión antes de promover el stage. El marcador registra también el hash del binario para diagnosticar corrupción; una reparación conserva backup. Pi tiene su package.json privado y se instala con `bun install --frozen-lockfile` desde `pi-runtime/bun.lock`: Pi 1.0.2 declara rangos `^` para sus paquetes `@earendil-works/*`, y pi-codemode 1.3.0 (15 de octubre) rompió instalaciones limpias de la misma versión de Pi. Al cambiar de Pi, `scripts/runtimes/cli.ts apply` regenera ese lockfile y la matriz lo comprueba. Claude Code sigue el mismo modelo desde el 18 de octubre: `@anthropic-ai/claude-code` fijado en `runtime.json`, `claude-runtime/bun.lock` congelado e instalación en `runtimes/claude/<versión>` por `nein-setup` y `n-ein-install runtime`. n_ein usa siempre esa copia (`n-ein-install claude-path` aplica la regla para el Panel y el lanzador), con su autoactualizador desactivado y la configuración en el hogar del canal; el `claude` del sistema no se toca y solo se usa donde no hay copia propia, como en desarrollo. El lockfile contiene las variantes nativas de todas las plataformas; Bun instala las de la máquina. El launcher y los scripts del paquete encuentran Node/Bun gestionados sin alterar instalaciones globales ni archivos de configuración del shell.

Requisitos externos comprobados: Bash, curl, certificados CA, Git y ripgrep; SHA-256 mediante `shasum` o `sha256sum`. Ubuntu: paquetes `curl ca-certificates git ripgrep`; Arch: mismos nombres mediante pacman, tras actualizar el sistema. El programa se instala como usuario, sin sudo. El contenedor usa privilegios solo para preparar esos requisitos y ejecuta n_ein con un usuario sin privilegios. No se ejecuta pacman/apt sobre la máquina del usuario de forma implícita.

## Comprobaciones

- `scripts/check.sh`: suite de Go/TS/shell, Pi determinista, tipos y smoke. `N_EIN_REQUIRE_CLAUDE=1` convierte un host Claude ausente en fallo explícito, y `N_EIN_REQUIRE_SANDBOX=1` hace lo mismo si el aislamiento del revisor (`sandbox-exec` o `bwrap`) no se puede usar; localmente, la omisión se registra como pendiente. En Ubuntu 24.04 no basta con instalar `bubblewrap`: AppArmor lo bloquea a usuarios normales, y la CI lo permite con `kernel.apparmor_restrict_unprivileged_userns=0`.
- `scripts/build-release.sh <versión> [salida]`: binarios nativos, manifiesto, instalación desde tarball, bootstrap y ejecutable de instalación con hashes. `build-preview.sh` continúa como entrada compatible.
- `scripts/installer-e2e.sh <assets> <versión>`: servidor local con el contrato de releases; el curl real descarga esos bytes. El PATH inicial no contiene Node ni Bun. Instala, arranca Pi con proveedor determinista, crea/consulta índice CodeGraph, repite, rechaza una descarga corrupta, actualiza desde preview.3, restaura y desinstala. Comprueba auth/sesiones/modelos/preferencias con fixtures propios, sin credenciales reales.
- `scripts/verify-release-assets.py <assets> <versión> <commit>`: compara manifiestos de ambas plataformas, todo el contenido declarado, modos y hashes, y que los instaladores del bootstrap sean los mismos del paquete. Entre plataformas solo cambian el instalador y el launcher compilado.

GitHub `check.yml` llama a `candidate.yml`, que también acepta otra ref y otro prefijo de artefactos para el vigía: macOS-15 arm64 y Ubuntu-24.04 amd64; después contenedores limpios Ubuntu 24.04 y Arch actual con el mismo tarball Linux y comparación de assets. Desde el 24 de diciembre las PR pasan sin macOS ni esa comparación: van en el push a main, en el disparo semanal, en el vigía y en el manual, que prueba cualquier rama (`gh workflow run check.yml --ref <rama>`). Hay disparo manual y semanal para detectar cambios de Arch/red/dependencias externas. La imagen usada queda registrada por digest. No se ejecuta Omarchy gráfico dentro de ese contenedor: su recorrido interactivo es una comprobación separada.

## Publicación tras revisión

1. Revisar la rama, notas, checks y el candidato instalado; completar el recorrido Omarchy cuando esté disponible.
2. Integrar en main. Ajustar VERSION y bootstrap si se cambia el número. Eliminar de las notas el estado de candidata pendiente.
3. Crear el tag inmutable en el commit aprobado. `release.yml` exige coincidencia de VERSION y tag, rechaza metadata local y falla si algún runtime baja respecto al tag anterior.
4. La matriz construye y verifica los paquetes una vez por commit. Si `check.yml` ya pasó en verde sobre ese mismo commit por un push (el de main tras el merge) y sus paquetes siguen disponibles (14 días), `release.yml` publica esos bytes sin repetirla; si no, la corre entera. Conviene, por tanto, poner el tag cuando la matriz de main esté en verde. Ninguna release se publica si falla uno de los jobs requeridos.
5. El job de publicación (`publish.yml`) descarga esos mismos bytes, vuelve a verificar los hashes/manifest contra el commit del tag y genera attestation. Publica los assets comprobados, sin reconstruirlos en ese job. Alpha/rc son prereleases; solo stable puede ser latest.
6. Actualización personal con sesiones cerradas, backup y doctor. Las instalaciones de revisión tienen otro hogar y no sustituyen la preview personal.

Desde el 23 de diciembre, `retry.yml` relanza solo los jobs fallidos de `check.yml` y `release.yml` cuando lo único que falló es un job que GitHub canceló tras 15 minutos en cola sin máquina (macOS arm64, por capacidad), hasta 8 intentos por run. Un fallo real, o una cancelación a mano o por concurrencia, no se relanza. El vigía de runtimes queda fuera. Las dos reglas viven en `scripts/ci/cli.ts` (`retry` y `reuse`) y las prueba `tests/ci.ts`.

Una revisión de candidato no autoriza por sí sola publicar. La publicación requiere la petición explícita del usuario; actualizar su hogar personal es una operación separada. La excepción, autorizada el 19 de noviembre, son las previews de mantenimiento del [vigía de runtimes](05-despliegue.md#runtimes-al-día): se publican solas cuando pasa la matriz.
