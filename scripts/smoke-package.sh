#!/usr/bin/env bash
set -euo pipefail

# [FLOW] PAQUETE INSTALADO
# Comprueba los binarios y las rutas desde una instalación fuera del checkout.
repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
test_dir="$(cd "$(mktemp -d)" && pwd -P)"
trap 'rm -rf "$test_dir"' EXIT
export N_EIN_HOME="$test_dir"
export N_EIN_MODELS_FILE="$test_dir/models.json"
export N_EIN_LANG_FILE="$test_dir/lang.json"
export N_EIN_PREFERENCES_FILE="$test_dir/preferences.md"
export N_EIN_SYSTEM_TMPDIR="$test_dir"

candidate="$test_dir/candidate"
target="$test_dir/installations/preview"
project="$test_dir/project"
mkdir -p "$project"
printf '# Smoke de paquete\n' > "$project/README.md"

"$repo_dir/dist/n-ein-install" package --source "$repo_dir" --output "$candidate" > "$test_dir/package.log"
"$candidate/bin/n-ein-install" install --source "$candidate" --target "$target" --channel preview > "$test_dir/install.log"
"$target/bin/n-ein-install" doctor --target "$target" > "$test_dir/doctor.log"
cmp "$candidate/package-manifest.json" "$target/package-manifest.json"
test ! -e "$candidate/docs"
test ! -e "$candidate/node_modules"
# El revisor instalado arranca y resuelve sus imports; sin orden responde con el uso.
test ! -e "$candidate/tests"
previewer_status=0
"$target/bin/n-ein-previewer" > /dev/null 2> "$test_dir/previewer-usage" || previewer_status=$?
test "$previewer_status" -eq 64
rg -q 'n-ein-previewer handoff' "$test_dir/previewer-usage"
# El encargo instalado compila y sirve su API sin depender del checkout.
bun -e '
  const [target, project] = process.argv.slice(1);
  const { serveWork } = await import(target + "/pi-package/workspace/server.ts");
  const live = await serveWork(target, project, {publish:false});
  try { const r = await fetch(`http://127.0.0.1:${live.state.port}/state`, {headers:{authorization:`Bearer ${live.state.token}`}}); if(!r.ok) throw new Error("installed work state unavailable"); }
  finally {live.close();}
' "$target" "$project"
"$target/bin/n-ein" --project "$project" work status --json > "$test_dir/work-status.json"
# La TUI del revisor abre, valora y sale desde la instalación, sin modelo.
N_EIN_PRODUCT_ROOT="$target" bun run "$repo_dir/tests/reviewer/open.ts" > /dev/null
# `nein previewer` llega al revisor instalado; su diagnóstico es el que muestra doctor --runtime.
"$target/bin/n-ein" --project "$project" previewer check > "$test_dir/previewer-check"
rg -q '^// 003 REVISOR · .* · TUI lista$' "$test_dir/previewer-check"
# El launcher instalado abre su portada y cada cosa, sin checkout alrededor.
N_EIN_PRODUCT_ROOT="$target" bun run "$repo_dir/tests/launcher/open.ts" > /dev/null
# Con el Bun que n_ein instala abre el programa compilado, que hace lo mismo.
bun_version="$(bun -e 'console.log((await Bun.file(process.argv[1]).json()).bun.version)' "$target/runtime.json")"
own_bun="$HOME/.n_ein/runtimes/bun/$bun_version/bin"
if [[ -x "$own_bun/bun" ]]; then
  PATH="$own_bun:$PATH" bash -x "$target/bin/n-ein" --help 2>&1 | rg -q -- '--aot-program-file .*/launcher-'
  PATH="$own_bun:$PATH" N_EIN_PRODUCT_ROOT="$target" bun run "$repo_dir/tests/launcher/open.ts" > /dev/null
else
  printf '[PEND] :: LAUNCHER_AOT :: el Bun gestionado %s no está instalado\n' "$bun_version"
fi
# `nein tui` existe en el launcher instalado y no se abre a ciegas sin una terminal delante.
if "$target/bin/n-ein" --project "$project" tui < /dev/null > /dev/null 2> "$test_dir/tui-err"; then
  printf 'nein tui debía negarse sin terminal.\n' >&2
  exit 1
fi
rg -q 'nein tui necesita una terminal' "$test_dir/tui-err"
# La interfaz de sesión abre, responde y se retoma desde el paquete instalado.
N_EIN_PRODUCT_ROOT="$target" bun run "$repo_dir/tests/session/launcher.ts" > /dev/null

# La ruta nueva también funciona desde el paquete, antes de crear sesiones o llamar al modelo.
git init -q -b main "$project"
git -C "$project" config user.name "Package smoke"
git -C "$project" config user.email "smoke@local"
git -C "$project" add README.md
git -C "$project" -c commit.gpgsign=false commit -qm base
git -C "$project" switch -qc first
printf 'first\n' > "$project/change.txt"
git -C "$project" add change.txt
git -C "$project" -c commit.gpgsign=false commit -qm first
git -C "$project" switch -qc second
printf 'second\n' > "$project/change.txt"
git -C "$project" -c commit.gpgsign=false commit -qam second
printf '%s\n' '{"name":"smoke","base":"main","steps":[{"head":"first"},{"head":"second"}]}' > "$test_dir/chain.json"
"$target/bin/n-ein" --project "$project" previewer chain --file "$test_dir/chain.json" --plan > "$test_dir/chain-plan.json"
bun -e 'const p=await Bun.file(process.argv[1]).json(); if(p.stages.length!==3 || p.stages[2].kind!=="integration") throw new Error("missing installed chain integration");' "$test_dir/chain-plan.json"

"$target/bin/n-ein" --project "$project" --view configuracion --once > "$test_dir/config-view"
rg -Fq 'openai-codex/gpt-6.2-sol' "$test_dir/config-view"
rg -q 'openai-codex/gpt-6-luna' "$test_dir/config-view"
rg -q 'preview' "$test_dir/config-view"
N_EIN_HOME="$test_dir" N_EIN_LINK_DIR="$test_dir/local-bin" \
  "$target/bin/n-ein-install" activate --target "$target" --channel preview --dry-run > "$test_dir/activate-plan"
test ! -e "$test_dir/local-bin/nein"
N_EIN_HOME="$test_dir" N_EIN_LINK_DIR="$test_dir/local-bin" \
  "$target/bin/n-ein-install" activate --target "$target" --channel preview > "$test_dir/activate"
N_EIN_HOME="$test_dir" N_EIN_CHANNEL=dev "$test_dir/local-bin/nein" --project "$project" --view configuracion --once > "$test_dir/nein-view"
rg -q 'preview' "$test_dir/nein-view"

pi_version="$(bun -e 'console.log((await Bun.file(process.argv[1]).json()).pi.version)' "$target/runtime.json")"
export N_EIN_TEST_PI_VERSION="$pi_version"
cat > "$test_dir/pi" <<'FAKE_PI'
#!/usr/bin/env bash
if [[ "${1:-}" == "--version" ]]; then printf '%s\n' "$N_EIN_TEST_PI_VERSION"; exit 0; fi
{
  printf 'cwd=%s\n' "$PWD"
  printf 'home=%s\n' "$PI_CODING_AGENT_DIR"
  printf 'arg=%s\n' "$@"
} > "$N_EIN_CAPTURE"
# Como la extensión resume.ts: el Pi hijo del lanzador deja su sesión.
if [[ -n "${N_EIN_FAKE_SESSION:-}" && "$PPID" == "${N_EIN_RESUME_OWNER:-}" ]]; then
  printf '019a-smoke\n%s\n' "$N_EIN_FAKE_SESSION" > "$N_EIN_RESUME_FILE"
fi
FAKE_PI
chmod +x "$test_dir/pi"
(
  cd "$project"
  N_EIN_PI_BIN="$test_dir/pi" \
  N_EIN_AGENT_DIR="$test_dir/pi-home" \
  N_EIN_CAPTURE="$test_dir/pi-capture" \
    "$target/bin/n-ein-dev" --print 'consulta de prueba'
)
rg -Fxq "cwd=$project" "$test_dir/pi-capture"
rg -Fxq "home=$test_dir/pi-home" "$test_dir/pi-capture"
rg -Fxq "arg=$target/pi-package" "$test_dir/pi-capture"
rg -Fxq 'arg=nein/auto' "$test_dir/pi-capture"
rg -Fxq 'arg=medium' "$test_dir/pi-capture"
rg -Fxq 'arg=consulta de prueba' "$test_dir/pi-capture"
# [FLOW] La pista para volver de una instalación usa `nein` si el del PATH es ella, y si no su bin/nein.
# `script` da la terminal donde se imprime (BSD en macOS, util-linux en la CI).
in_tty() {
  if script --version >/dev/null 2>&1; then script -qec "$(printf '%q ' "$@")" /dev/null < /dev/null
  else script -q /dev/null "$@" < /dev/null; fi | tr -d '\r'
}
printf '{}\n' > "$test_dir/session.jsonl"
(
  cd "$project"
  export N_EIN_PI_BIN="$test_dir/pi" N_EIN_AGENT_DIR="$test_dir/pi-home" N_EIN_CAPTURE="$test_dir/pi-capture"
  export N_EIN_FAKE_SESSION="$test_dir/session.jsonl"
  PATH="$test_dir/local-bin:$PATH" in_tty "$target/bin/n-ein-dev" > "$test_dir/resume-linked"
  in_tty "$target/bin/n-ein-dev" > "$test_dir/resume-own"
)
rg -Fxq "nein --project $project --runtime pi -- --session 019a-smoke" "$test_dir/resume-linked"
rg -Fxq "$target/bin/nein --project $project --runtime pi -- --session 019a-smoke" "$test_dir/resume-own"
codegraph_version="$(bun -e 'console.log((await Bun.file(process.argv[1]).json()).codegraph.version)' "$target/runtime.json")"
printf '#!/bin/sh\nprintf "%s\\n"\n' "$codegraph_version" > "$test_dir/codegraph"
chmod +x "$test_dir/codegraph"
# El diagnóstico de dependencias reales se comprueba desde un hogar limpio en installer-e2e.sh.
# Este smoke conserva el arranque simulado y la integridad del paquete sin descargar runtimes.
"$target/bin/n-ein-install" doctor --target "$target" > "$test_dir/runtime-doctor"

printf 'paquete instalado: OK\n'
