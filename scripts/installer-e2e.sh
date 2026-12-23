#!/usr/bin/env bash
set -euo pipefail
# [CHECK] Contrato público completo desde los bytes candidatos, sin modelos ni login.
repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
assets="$(cd "${1:?directorio de assets}" && pwd -P)"
version="${2:?versión candidata}"
channel=stable
[[ "$version" != *-* ]] || channel=preview
# El índice se prueba con el CodeGraph que fija el paquete.
codegraph_version="$(sed -n '/"codegraph": {/,/}/s/^ *"version": "\([^"]*\)".*/\1/p' "$repo_dir/runtime.json")"
area="$(mktemp -d)"
server_pid=""
cleanup() { [[ -z "$server_pid" ]] || { kill "$server_pid" 2>/dev/null || true; wait "$server_pid" 2>/dev/null || true; }; rm -rf "$area"; }
trap cleanup EXIT
python3 "$repo_dir/tests/installer-server.py" "$assets" "$version" "$area/port" &
server_pid=$!
for ((attempt=0; attempt<600; attempt++)); do
  [[ ! -s "$area/port" ]] || break
  kill -0 "$server_pid" 2>/dev/null || { echo 'fixture HTTP terminó antes de arrancar' >&2; exit 1; }
  sleep 0.1
done
if [[ ! -s "$area/port" ]]; then echo 'fixture HTTP no arrancó en 60 segundos' >&2; exit 1; fi
base="http://127.0.0.1:$(cat "$area/port")"
export N_EIN_BOOTSTRAP_BASE_URL="$base" N_EIN_RELEASE_API="$base"
export N_EIN_HOME="$area/home with spaces" N_EIN_LINK_DIR="$area/links"
unset N_EIN_PI_BIN N_EIN_CODEGRAPH_BIN N_EIN_BUN_BIN N_EIN_MODELS_FILE N_EIN_AGENT_DIR N_EIN_LANG_FILE N_EIN_PREFERENCES_FILE
# Un instalador ejecutado desde un proyecto no debe escribir su package.json padre.
printf '{"name":"unrelated-parent","private":true,"dependencies":{}}\n' > "$area/package.json"
cp "$area/package.json" "$area/package-before.json"
original_path="$PATH"
# No se dejan Node ni Bun globales disponibles para esconder dependencias ausentes.
mkdir "$area/path"
for tool in bash curl uname mktemp rm chmod ln shasum sha256sum env dirname readlink git rg mkdir cat tar gzip cp cmp sed grep head; do
  resolved="$(command -v "$tool" || true)"
  [[ -z "$resolved" || "$resolved" != /* ]] || ln -s "$resolved" "$area/path/$tool"
done
export PATH="$area/path"
if command -v node >/dev/null || command -v bun >/dev/null; then echo 'el fixture no está limpio' >&2; exit 1; fi
# Sin canal: el comando corto del README debe llegar al mismo canal que la versión probada.
# Se captura antes de filtrar: grep -q cierra la tubería y pipefail convertiría el SIGPIPE en fallo.
plan="$(curl -fsS "$base/install.sh" | bash -s -- --dry-run)"
grep -q " · $channel · " <<<"$plan"
[[ ! -e "$N_EIN_HOME" ]]
curl -fsS "$base/install.sh" | bash -s -- --channel "$channel"
installer="$N_EIN_HOME/installations/$channel/bin/n-ein-install"
"$installer" doctor --channel "$channel" --runtime
cmp "$area/package-before.json" "$area/package.json"
"$N_EIN_LINK_DIR/nein" --project "$area" --view configuracion --once > "$area/launcher"
grep -q 'nein/auto' "$area/launcher"
# La instalación abre el programa compilado, no su código: es el Bun que lo compiló.
grep -q -- '--aot-program-file' <<<"$(bash -x "$N_EIN_HOME/installations/$channel/bin/n-ein" --help 2>&1)"
# El host instalado carga el paquete con un proveedor determinista y hogares sin credenciales.
export PATH="$("$installer" runtime-path --source "$N_EIN_HOME/installations/$channel")"
(cd "$area" && "$N_EIN_HOME/installations/$channel/bin/n-ein-dev" --mode json --print --session-dir "$area/pi-session" -e "$repo_dir/tests/fixtures/ordinary-provider.ts" --provider nein-test --model cheap 'Report your model and tools') > "$area/pi.jsonl"
grep -q '"role":"assistant"' "$area/pi.jsonl"
grep -q 'codegraph_explore' "$area/pi.jsonl"
mkdir -p "$area/personal" "$N_EIN_HOME/$channel/pi-agent/sessions"
printf '{"fixture":{"type":"api_key","key":"test-only"}}\n' > "$N_EIN_HOME/$channel/pi-agent/auth.json"
printf 'test session\n' > "$N_EIN_HOME/$channel/pi-agent/sessions/keep.jsonl"
printf '{"schema":1,"agents":{}}\n' > "$N_EIN_HOME/$channel/models.json"
printf 'test preference\n' > "$N_EIN_HOME/preferences.md"
cp "$N_EIN_HOME/$channel/pi-agent/auth.json" "$area/personal/auth"
cp "$N_EIN_HOME/$channel/pi-agent/sessions/keep.jsonl" "$area/personal/session"
cp "$N_EIN_HOME/$channel/models.json" "$area/personal/models"
cp "$N_EIN_HOME/preferences.md" "$area/personal/preferences"
check_personal() {
 cmp "$area/personal/auth" "$N_EIN_HOME/$channel/pi-agent/auth.json"
 cmp "$area/personal/session" "$N_EIN_HOME/$channel/pi-agent/sessions/keep.jsonl"
 cmp "$area/personal/models" "$N_EIN_HOME/$channel/models.json"
 cmp "$area/personal/preferences" "$N_EIN_HOME/preferences.md"
}
cp "$N_EIN_HOME/installations/$channel/install.json" "$area/installed-before"
printf 'corrupt' > "$area/corrupt"
if curl -fsS "$base/install.sh" | bash -s -- --channel "$channel"; then echo 'se aceptó una descarga corrupta' >&2; exit 1; fi
rm "$area/corrupt"
cmp "$area/installed-before" "$N_EIN_HOME/installations/$channel/install.json"
check_personal
curl -fsS "$base/install.sh" | bash -s -- --version "$version"
[[ ! -d "$N_EIN_HOME/installations/$channel.backups" ]]
# También se ejercita CodeGraph: ejecutar --version no prueba el binario de indexación.
mkdir "$area/project"
git -C "$area/project" init -q
printf 'export function alphaSmoke() { return 42; }\n' > "$area/project/example.ts"
DO_NOT_TRACK=1 "$N_EIN_HOME/runtimes/codegraph/$codegraph_version/bin/codegraph" init --yes "$area/project" > "$area/index.log" 2>&1
(cd "$area/project" && DO_NOT_TRACK=1 "$N_EIN_HOME/runtimes/codegraph/$codegraph_version/bin/codegraph" explore alphaSmoke --max-files 1) > "$area/explore.log"
grep -q 'alphaSmoke' "$area/explore.log"
# Actualizar desde la última preview publicada con los mismos datos de usuario.
export PATH="$("$installer" runtime-path --source "$N_EIN_HOME/installations/$channel"):$original_path"
case "$(uname -s)-$(uname -m)" in Darwin-arm64) platform=darwin-arm64 ;; Linux-x86_64) platform=linux-amd64 ;; esac
old="n-ein-0.1.0-preview.3-$platform"
curl -fsSL --retry 2 --connect-timeout 15 --max-time 180 "https://github.com/samuhlo/n_ein/releases/download/v0.1.0-preview.3/$old.tar.gz" -o "$area/old.tar.gz"
curl -fsSL --retry 2 --connect-timeout 15 --max-time 30 "https://github.com/samuhlo/n_ein/releases/download/v0.1.0-preview.3/$old.tar.gz.sha256" -o "$area/old.sha256"
expected="$(cut -d ' ' -f 1 "$area/old.sha256")"
if command -v sha256sum >/dev/null; then actual="$(sha256sum "$area/old.tar.gz")"
else actual="$(shasum -a 256 "$area/old.tar.gz")"; fi
[[ "${actual%% *}" == "$expected" ]]
tar -xzf "$area/old.tar.gz" -C "$area"
"$area/$old/bin/n-ein-install" update --source "$area/$old" --channel "$channel"
curl -fsS "$base/install.sh" | bash -s -- --channel "$channel"
"$installer" doctor --channel "$channel" --runtime
check_personal
"$installer" restore --channel "$channel"
grep -q '0.1.0-preview.3' <<<"$("$installer" doctor --channel "$channel")"
"$N_EIN_LINK_DIR/nein" --project "$area" --view configuracion --once > /dev/null
curl -fsS "$base/install.sh" | bash -s -- --channel "$channel"
"$installer" uninstall --channel "$channel"
check_personal
printf 'installer E2E: clean curl install, repeat, Pi, CodeGraph, upgrade, restore and data preservation: OK\n'
