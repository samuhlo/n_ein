#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
test_dir="$(mktemp -d)"
trap 'rm -rf "$test_dir"' EXIT
# Hogar propio: lo instalado en el hogar real (como el puente de Claude) no cambia lo esperado.
export N_EIN_HOME="$test_dir/n_ein"
unset CLAUDE_CONFIG_DIR ANTHROPIC_API_KEY NODE_COMPILE_CACHE N_EIN_BRIDGE_CLAUDE_BIN
# La versión de Pi la marca runtime.json: el Pi falso la repite para no tocar los tests en cada subida.
# El modelo principal por defecto también sale de runtime.json (desde el 5 de octubre, nein/auto).
export N_EIN_TEST_PI_MODEL="$(bun -e 'console.log((await Bun.file(process.argv[1]).json()).pi.model)' "$repo_dir/runtime.json")"
export N_EIN_TEST_PI_THINKING="$(bun -e 'console.log((await Bun.file(process.argv[1]).json()).pi.thinking)' "$repo_dir/runtime.json")"
export N_EIN_TEST_PI_VERSION="$(bun -e 'console.log((await Bun.file(process.argv[1]).json()).pi.version)' "$repo_dir/runtime.json")"

# `! rg` no para el script: set -e ignora los comandos negados. Esta comprobación sí falla.
absent() { if rg -q "$@"; then printf 'No debía aparecer: %s\n' "$*" >&2; exit 1; fi; }

cat > "$test_dir/pi" <<'FAKE_PI'
#!/usr/bin/env bash
if [[ "${1:-}" == "--version" ]]; then
  printf '%s\n' "${N_EIN_FAKE_VERSION:-$N_EIN_TEST_PI_VERSION}"
  exit 0
fi
{
  printf '%s\n' "$PI_CODING_AGENT_DIR" "$PI_CODING_AGENT_SESSION_DIR" "$PWD"
  printf '%s\n' "$@"
} > "$N_EIN_CAPTURE"
printf '%s\n' "${N_EIN_CODEGRAPH_BIN:-}" > "$N_EIN_CAPTURE.codegraph"
printf '%s|%s\n' "${N_EIN_SESSION_UI:-}" "${N_EIN_MOSHI:-}" > "$N_EIN_CAPTURE.ui"
printf '%s\n' "${TMPDIR:-}" "$PPID" "${NODE_COMPILE_CACHE:-}" > "$N_EIN_CAPTURE.tmp"
printf '%s\n' "${CLAUDE_CONFIG_DIR:-}" "${ANTHROPIC_API_KEY:-}" "${N_EIN_BRIDGE_CLAUDE_BIN:-}" > "$N_EIN_CAPTURE.env"
# Como la extensión resume.ts: solo el Pi hijo del lanzador deja su sesión.
if [[ "$PPID" == "${N_EIN_RESUME_OWNER:-}" && -n "${N_EIN_FAKE_SESSION:-}" ]]; then
  printf '019a-test\n%s\n' "$N_EIN_FAKE_SESSION" > "$N_EIN_RESUME_FILE"
fi
exit "${N_EIN_FAKE_EXIT:-0}"
FAKE_PI
chmod +x "$test_dir/pi"

# CodeGraph falso: registra cada orden y crea la base de .codegraph/ en init, como el real.
cat > "$test_dir/codegraph" <<'FAKE_CODEGRAPH'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$N_EIN_CODEGRAPH_LOG"
case "$1" in
  --version) printf '1.6.1\n' ;;
  status) if [[ -d "$3/.codegraph" ]]; then printf '{"initialized":true,"projectPath":"%s","index":{"reindexRecommended":false}}\n' "$3";
    elif [[ -n "${N_EIN_TEST_PARENT_INDEX:-}" ]]; then printf '{"initialized":true,"projectPath":"%s"}\n' "$N_EIN_TEST_PARENT_INDEX";
    else printf '{"initialized":false}\n'; fi ;;
  init) mkdir -p "$3/.codegraph"; : > "$3/.codegraph/codegraph.db" ;;
esac
FAKE_CODEGRAPH
chmod +x "$test_dir/codegraph"
export N_EIN_CODEGRAPH_BIN="$test_dir/codegraph"
export N_EIN_CODEGRAPH_LOG="$test_dir/codegraph.log"

export N_EIN_PI_BIN="$test_dir/pi"
export N_EIN_AGENT_DIR="$test_dir/home with spaces"
export N_EIN_MODELS_FILE="$test_dir/models.json"
export N_EIN_LANG_FILE="$test_dir/lang.json"
export N_EIN_PREFERENCES_FILE="$test_dir/preferences.md"
printf 'Keep artifacts in the project language.\n' > "$N_EIN_PREFERENCES_FILE"
export N_EIN_CAPTURE="$test_dir/captured"
# El temporal «del sistema» de la prueba: la limpieza de carpetas huérfanas no toca el real.
export N_EIN_SYSTEM_TMPDIR="$test_dir/tmp"
mkdir -p "$N_EIN_SYSTEM_TMPDIR"
mkdir -p "$test_dir/project"
cd "$test_dir/project"
"$repo_dir/bin/n-ein-dev" --print 'cambia este texto'

cat > "$test_dir/expected" <<EOF
$N_EIN_AGENT_DIR
$N_EIN_AGENT_DIR/sessions
$test_dir/project
--no-extensions
--no-skills
--no-prompt-templates
--no-themes
-e
$repo_dir/pi-package
--append-system-prompt
$repo_dir/pi-package/persona.md
--append-system-prompt
$repo_dir/pi-package/pi-only.md
--append-system-prompt
$repo_dir/pi-package/flow.md
--append-system-prompt
Language: talk with the user in Spanish. Write code, comments, identifiers, commit messages, PRs, the work document and repository docs in the language the project already uses; in a project with no convention yet, use Spanish.
--append-system-prompt
Shared user preferences: "$N_EIN_PREFERENCES_FILE". These are defaults, not authorization; the current request, selected language instruction and explicit project conventions take precedence.

Keep artifacts in the project language.
--append-system-prompt
Scratch directory for this session: $(sed -n 1p "$N_EIN_CAPTURE.tmp") (also \$TMPDIR). Put temporary files, throwaway scripts and test output there instead of the project or /tmp. It stays after the session for review.
--use-theme
ein
--model
$N_EIN_TEST_PI_MODEL
--thinking
$N_EIN_TEST_PI_THINKING
--print
cambia este texto
EOF
diff -u "$test_dir/expected" "$N_EIN_CAPTURE"

cat > "$N_EIN_MODELS_FILE" <<'MODELS'
{"schema":1,"agents":{"principal":{"model":"openai-codex/gpt-6-luna","thinking":"medium"}}}
MODELS
"$repo_dir/bin/n-ein-dev" --print 'modelo elegido'
rg -Fxq 'openai-codex/gpt-6-luna' "$N_EIN_CAPTURE"
rg -Fxq 'medium' "$N_EIN_CAPTURE"

printf '%s\n' '{"schema":1,"agents":{"principal":{"model":"bad model","thinking":"high"}}}' > "$N_EIN_MODELS_FILE"
rm -f "$N_EIN_CAPTURE"
if "$repo_dir/bin/n-ein-dev" --print 'no ejecutar' > "$test_dir/out" 2> "$test_dir/err"; then
  printf 'Una selección inválida no debe arrancar Pi.\n' >&2
  exit 1
fi
rg -q 'MODELS_BAD' "$test_dir/err"
test ! -e "$N_EIN_CAPTURE"
rm -f "$N_EIN_MODELS_FILE"

# El idioma del launcher llega a Pi como instrucción; uno ilegible no arranca Pi con un idioma inventado.
printf '{"chat":"en","artifacts":"es"}\n' > "$N_EIN_LANG_FILE"
"$repo_dir/bin/n-ein-dev" --print 'idioma'
rg -Fxq 'Language: talk with the user in English. Write code comments, commit messages, PRs, the work document and repository docs in Spanish, whatever the conversation language.' "$N_EIN_CAPTURE"
printf '{"chat":"fr","artifacts":"es"}\n' > "$N_EIN_LANG_FILE"
rm -f "$N_EIN_CAPTURE"
if "$repo_dir/bin/n-ein-dev" --print 'no' 2> "$test_dir/err"; then printf 'Un lang.json inválido no debe arrancar Pi.\n' >&2; exit 1; fi
rg -q 'LANG_BAD' "$test_dir/err"
test ! -e "$N_EIN_CAPTURE"
rm -f "$N_EIN_LANG_FILE"

# [FLOW] Las extensiones de la lista del usuario llegan como -e, en su orden y desde su ruta original.
# Las rutas que no sirven avisan y Pi arranca igual; sin lista, los argumentos no cambian (arriba).
mkdir -p "$N_EIN_HOME/dev" "$test_dir/ext dir" "$test_dir/home/.pi/agent/extensions"
printf 'export default function () {}\n' > "$test_dir/ext dir/herdr.ts"
printf 'export default function () {}\n' > "$test_dir/home/.pi/agent/extensions/moshi.ts"
cat > "$N_EIN_HOME/dev/pi-extensions" <<EOF
# Avisos de Herdr y Moshi
$test_dir/ext dir/herdr.ts

  ~/.pi/agent/extensions/moshi.ts
$test_dir/no-existe.ts
relativa/ext.ts
$test_dir/ext dir
EOF
HOME="$test_dir/home" "$repo_dir/bin/n-ein-dev" --print 'extensiones' 2> "$test_dir/err"
awk 'previous == "-e" { print } { previous = $0 }' "$N_EIN_CAPTURE" > "$test_dir/extensions"
printf '%s\n' "$repo_dir/pi-package" "$test_dir/ext dir/herdr.ts" "$test_dir/home/.pi/agent/extensions/moshi.ts" "$test_dir/ext dir" \
  | diff -u - "$test_dir/extensions"
rg -Fq "PI_EXT_SKIP :: reason: no existe | path: $test_dir/no-existe.ts" "$test_dir/err"
rg -Fq 'PI_EXT_SKIP :: reason: ruta relativa | path: relativa/ext.ts' "$test_dir/err"
rg -Fxq 'extensiones' "$N_EIN_CAPTURE"
absent 'PI_EXT_CHECK' "$test_dir/err"
# Si Pi falla con extensiones propias, el aviso señala la lista: la pista de Pi (`pi -ne`) no aplica a n_ein.
if HOME="$test_dir/home" N_EIN_FAKE_EXIT=1 "$repo_dir/bin/n-ein-dev" --print 'falla' 2> "$test_dir/err"; then exit 1; fi
rg -Fq "PI_EXT_CHECK :: list: $N_EIN_HOME/dev/pi-extensions" "$test_dir/err"
# doctor y los tests apuntan la lista a su temporal: lo personal no entra en sus arranques.
N_EIN_PI_EXTENSIONS_FILE="$test_dir/sin-lista" "$repo_dir/bin/n-ein-dev" --print 'doctor'
awk 'previous == "-e" { print } { previous = $0 }' "$N_EIN_CAPTURE" > "$test_dir/extensions"
printf '%s\n' "$repo_dir/pi-package" | diff -u - "$test_dir/extensions"
# Un Pi sin terminal no avisa por ninguno, ni siquiera heredando la variable de una sesión, y las rutas
# de los dos hooks oficiales no se cargan nunca: con terminal las atiende n_ein (tests/session/launcher.ts).
unset N_EIN_MOSHI
touch "$test_dir/home/.pi/agent/extensions/"{herdr-agent-state,moshi-hooks}.ts
printf '%s\n' '~/.pi/agent/extensions/herdr-agent-state.ts' '~/.pi/agent/extensions/moshi-hooks.ts' > "$N_EIN_HOME/dev/pi-extensions"
HOME="$test_dir/home" N_EIN_SESSION_UI=rpc "$repo_dir/bin/n-ein-dev" --mode rpc
rg -Fxq '|' "$N_EIN_CAPTURE.ui"
absent 'herdr-agent-state.ts|moshi-hooks.ts' "$N_EIN_CAPTURE"
rm "$N_EIN_HOME/dev/pi-extensions"

# [FLOW] Al salir en una terminal, debajo de la pista de Pi va la de n_ein; sin terminal o sin sesión
# guardada, nada. `script` da la terminal (BSD en macOS, util-linux en la CI).
in_tty() {
  if script --version >/dev/null 2>&1; then script -qec "$(printf '%q ' "$@")" /dev/null < /dev/null
  else script -q /dev/null "$@" < /dev/null; fi | tr -d '\r'
}
mkdir -p "$test_dir/sessions"
printf '{}\n' > "$test_dir/sessions/019a-test.jsonl"
export N_EIN_FAKE_SESSION="$test_dir/sessions/019a-test.jsonl"
in_tty "$repo_dir/bin/n-ein-dev" > "$test_dir/tty"
rg -Fxq 'tui|' "$N_EIN_CAPTURE.ui"
rg -Fq 'Para volver con n_ein (el comando de arriba abre Pi sin n_ein):' "$test_dir/tty"
rg -Fxq "cd $test_dir/project && $repo_dir/bin/n-ein-dev --session 019a-test" "$test_dir/tty"
"$repo_dir/bin/n-ein-dev" --print 'sin terminal' > "$test_dir/out"
absent 'Para volver' "$test_dir/out"
# En print, JSON o RPC Pi no imprime su pista: la de n_ein tampoco, y la salida queda limpia.
in_tty "$repo_dir/bin/n-ein-dev" --print 'modo print' > "$test_dir/tty"
absent 'Para volver' "$test_dir/tty"
in_tty "$repo_dir/bin/n-ein-dev" --mode json 'modo json' > "$test_dir/tty"
absent 'Para volver' "$test_dir/tty"
export N_EIN_FAKE_SESSION="$test_dir/sessions/sin-guardar.jsonl"
in_tty "$repo_dir/bin/n-ein-dev" > "$test_dir/tty"
absent 'Para volver' "$test_dir/tty"
unset N_EIN_FAKE_SESSION

# [FLOW] Cada arranque da a Pi su carpeta temporal y limpia las de lanzadores que ya no viven; las
# de uno vivo, las que no dicen su dueño y lo ajeno se quedan.
sys_tmp="$N_EIN_SYSTEM_TMPDIR"
mkdir -p "$sys_tmp/n-ein-pi.muerta" "$sys_tmp/n-ein-pi.viva" "$sys_tmp/n-ein-pi.sin-dueno" "$sys_tmp/otra"
sh -c 'exit 0' &
dead_pid=$!
wait "$dead_pid" || true
printf '%s\n' "$dead_pid" > "$sys_tmp/n-ein-pi.muerta/.owner"
printf '%s\n' "$$" > "$sys_tmp/n-ein-pi.viva/.owner"
"$repo_dir/bin/n-ein-dev" --print 'temporal propio'
session_tmp="$(sed -n 1p "$N_EIN_CAPTURE.tmp")"
case "$session_tmp" in "$sys_tmp"/n-ein-pi.*) ;; *) printf 'TMPDIR fuera del temporal del sistema: %s\n' "$session_tmp" >&2; exit 1 ;; esac
test -d "$session_tmp"
test "$(< "$session_tmp/.owner")" == "$(sed -n 2p "$N_EIN_CAPTURE.tmp")"
test ! -e "$sys_tmp/n-ein-pi.muerta"
test -d "$sys_tmp/n-ein-pi.viva"
test -d "$sys_tmp/n-ein-pi.sin-dueno"
test -d "$sys_tmp/otra"
rg -Fq "Scratch directory for this session: $session_tmp " "$N_EIN_CAPTURE"
# Las cachés de compilación de Pi (jiti y Node) siguen en el temporal del sistema: una carpeta nueva
# por sesión no debe hacer que cada arranque compile en frío.
test "$(readlink "$session_tmp/jiti")" == "$sys_tmp/jiti"
test -d "$sys_tmp/jiti"
test "$(sed -n 3p "$N_EIN_CAPTURE.tmp")" == "$sys_tmp/node-compile-cache"

# [FLOW] doctor --runtime arranca el lanzador instalado con el PATH mínimo del e2e del instalador:
# una herramienta nueva del lanzador que falte en esa lista solo fallaba en CI.
minimal_path="$test_dir/minimal-path"
mkdir -p "$minimal_path/bun"
for tool in $(sed -n 's/^for tool in \(.*\); do$/\1/p' "$repo_dir/scripts/installer-e2e.sh"); do
  resolved="$(command -v "$tool" || true)"
  [[ -z "$resolved" || "$resolved" != /* ]] || ln -s "$resolved" "$minimal_path/$tool"
done
ln -s "$(command -v bun)" "$minimal_path/bun/bun"
PATH="$minimal_path:$minimal_path/bun" "$repo_dir/bin/n-ein-dev" --print 'path mínimo'
rg -Fxq 'path mínimo' "$N_EIN_CAPTURE"

# [FLOW] El Pi gestionado dice su versión en su manifiesto, sin arrancarlo; uno que no coincide se rechaza igual.
managed_pi="$test_dir/gestionado"
manifest="$managed_pi/global/node_modules/@earendil-works/pi-coding-agent/package.json"
mkdir -p "$managed_pi/bin" "$(dirname "$manifest")"
printf '#!/usr/bin/env bash\nif [[ "${1:-}" == --version ]]; then : > "%s"; fi\nexec "%s" "$@"\n' "$test_dir/preguntado" "$test_dir/pi" > "$managed_pi/bin/pi"
chmod +x "$managed_pi/bin/pi"
printf '{\n  "name": "x",\n\t"version": "%s"\n}\n' "$N_EIN_TEST_PI_VERSION" > "$manifest"
N_EIN_PI_BIN="$managed_pi/bin/pi" "$repo_dir/bin/n-ein-dev" --print 'versión del manifiesto'
rg -Fxq 'versión del manifiesto' "$N_EIN_CAPTURE"
test ! -e "$test_dir/preguntado"
printf '{\n  "version": "0.88.0"\n}\n' > "$manifest"
if N_EIN_PI_BIN="$managed_pi/bin/pi" "$repo_dir/bin/n-ein-dev" 2> "$test_dir/err"; then exit 1; fi
rg -q 'PI_VERSION :: .* actual: 0.88.0' "$test_dir/err"

export N_EIN_FAKE_VERSION=0.88.0
if "$repo_dir/bin/n-ein-dev" > "$test_dir/out" 2> "$test_dir/err"; then
  printf 'Versiones incompatibles deben fallar.\n' >&2
  exit 1
fi
rg -q "PI_VERSION :: expected: $N_EIN_TEST_PI_VERSION" "$test_dir/err"

unset N_EIN_FAKE_VERSION
export N_EIN_AGENT_DIR="$HOME/.pi-ein/agent"
if "$repo_dir/bin/n-ein-dev" > "$test_dir/out" 2> "$test_dir/err"; then
  printf 'El hogar de Ein legado debe rechazarse.\n' >&2
  exit 1
fi
rg -q 'HOME_INVALID' "$test_dir/err"

# [FLOW] El índice se crea en la primera apertura. Las siguientes no esperan a CodeGraph: la herramienta
# de Pi sincroniza en cada consulta. Con otro CodeGraph se vuelve a mirar si toca reindexar.
unset N_EIN_AGENT_DIR
export N_EIN_AGENT_DIR="$test_dir/agent"
git init -q "$test_dir/repo"
cd "$test_dir/repo"
rm -f "$N_EIN_CODEGRAPH_LOG"
N_EIN_CODEGRAPH_ALLOW_TEMP=1 "$repo_dir/bin/n-ein-dev" --print 'primera' 2> "$test_dir/err"
rg -q '^init --yes ' "$N_EIN_CODEGRAPH_LOG"
rg -q 'CODEGRAPH · creando índice' "$test_dir/err"
test "$(< "$N_EIN_CAPTURE.codegraph")" == "$N_EIN_CODEGRAPH_BIN"
rm "$N_EIN_CODEGRAPH_LOG"
N_EIN_CODEGRAPH_ALLOW_TEMP=1 "$repo_dir/bin/n-ein-dev" --print 'segunda'
test ! -e "$N_EIN_CODEGRAPH_LOG"
test "$(< "$N_EIN_CAPTURE.codegraph")" == "$N_EIN_CODEGRAPH_BIN"
cp "$N_EIN_CODEGRAPH_BIN" "$test_dir/codegraph-nuevo"
N_EIN_CODEGRAPH_BIN="$test_dir/codegraph-nuevo" N_EIN_CODEGRAPH_ALLOW_TEMP=1 "$repo_dir/bin/n-ein-dev" --print 'tras actualizar'
rg -q '^status ' "$N_EIN_CODEGRAPH_LOG"
rg -q '^sync --quiet ' "$N_EIN_CODEGRAPH_LOG"
# Un repo anidado todavía sin índice no debe sincronizar el del padre.
mkdir nested
git init -q nested
export N_EIN_TEST_PARENT_INDEX="$test_dir/repo"
cd nested
rm -f "$N_EIN_CODEGRAPH_LOG"
N_EIN_CODEGRAPH_ALLOW_TEMP=1 "$repo_dir/bin/n-ein-dev" --print 'anidado'
rg -q '^init --yes .*/nested$' "$N_EIN_CODEGRAPH_LOG"
if rg -q '^sync ' "$N_EIN_CODEGRAPH_LOG"; then exit 1; fi
unset N_EIN_TEST_PARENT_INDEX
# Sin permiso explícito, un temporal no se indexa, pero Pi arranca igual.
"$repo_dir/bin/n-ein-dev" --print 'temporal' 2> "$test_dir/err"
rg -q 'CODEGRAPH_SKIP :: reason: no se indexan temporales' "$test_dir/err"
rg -Fxq 'temporal' "$N_EIN_CAPTURE"

# [FLOW] Con el puente instalado, Pi lo carga con el hogar de Claude de n_ein y sin claves de Anthropic.
cd "$test_dir/project"
IFS=$'\t' read -r bridge_version claude_version < <(bun -e 'const c = await Bun.file(process.argv[1]).json(); console.log(c.claudeBridge.version + "\t" + c.claude.version)' "$repo_dir/runtime.json")
bridge_dir="$N_EIN_HOME/runtimes/claude-bridge/$bridge_version/global/node_modules/pi-claude-bridge"
"$repo_dir/bin/n-ein-dev" --print 'sin puente'
absent 'pi-claude-bridge' "$N_EIN_CAPTURE"
test -z "$(sed -n 1p "$N_EIN_CAPTURE.env")"
mkdir -p "$bridge_dir"
printf '{"name":"pi-claude-bridge","version":"%s"}\n' "$bridge_version" > "$bridge_dir/package.json"
claude_bin="$N_EIN_HOME/runtimes/claude/$claude_version/bin/claude"
mkdir -p "$(dirname "$claude_bin")" "$N_EIN_AGENT_DIR"
printf '#!/bin/sh\n' > "$claude_bin"
chmod +x "$claude_bin"
printf '{"askClaude":{"enabled":true},"provider":{"plan":"max"}}\n' > "$N_EIN_AGENT_DIR/claude-bridge.json"
ANTHROPIC_API_KEY=sk-test "$repo_dir/bin/n-ein-dev" --print 'con puente'
rg -Fxq "$bridge_dir" "$N_EIN_CAPTURE"
test "$(sed -n 1p "$N_EIN_CAPTURE.env")" == "$N_EIN_HOME/dev/claude"
# Los comandos del proyecto conservan sus claves; solo el Claude del puente arranca sin ellas.
test "$(sed -n 2p "$N_EIN_CAPTURE.env")" == sk-test
test "$(sed -n 3p "$N_EIN_CAPTURE.env")" == "$claude_bin"
bun -e '
  const [path, claude] = process.argv.slice(1);
  const c = await Bun.file(path).json();
  if (c.askClaude.enabled !== true || c.provider.plan !== "max" || c.provider.pathToClaudeCodeExecutable !== claude) {
    console.error("configuración del puente: " + JSON.stringify(c));
    process.exit(1);
  }
' "$N_EIN_AGENT_DIR/claude-bridge.json" "$repo_dir/bin/n-ein-claude-bridge"
cat > "$claude_bin" <<'FAKE_CLAUDE'
#!/usr/bin/env bash
printf '%s|%s|%s\n' "${ANTHROPIC_API_KEY:-}" "${ANTHROPIC_BASE_URL:-}" "$*"
FAKE_CLAUDE
chmod +x "$claude_bin"
test "$(ANTHROPIC_API_KEY=sk-test ANTHROPIC_BASE_URL=https://gateway N_EIN_BRIDGE_CLAUDE_BIN="$claude_bin" "$repo_dir/bin/n-ein-claude-bridge" --print hola)" == "||--print hola"
if "$repo_dir/bin/n-ein-claude-bridge" --version 2> "$test_dir/err"; then exit 1; fi
rg -q 'BRIDGE_CLAUDE_MISSING' "$test_dir/err"
rm "$N_EIN_AGENT_DIR/claude-bridge.json"
"$repo_dir/bin/n-ein-dev" --print 'puente nuevo'
test "$(bun -e 'console.log((await Bun.file(process.argv[1]).json()).askClaude.enabled)' "$N_EIN_AGENT_DIR/claude-bridge.json")" == false

# [FLOW] Una señal al lanzador le llega a Pi, que guarda antes de salir; su código es el de la orden.
cat > "$test_dir/pi-guarda" <<'FAKE_PI'
#!/usr/bin/env bash
if [[ "${1:-}" == "--version" ]]; then printf '%s\n' "$N_EIN_TEST_PI_VERSION"; exit 0; fi
trap 'printf "guardado\n"; exit 9' TERM HUP
printf 'listo\n'
while true; do sleep 0.05; done
FAKE_PI
chmod +x "$test_dir/pi-guarda"
for signal in TERM HUP; do
  N_EIN_PI_BIN="$test_dir/pi-guarda" "$repo_dir/bin/n-ein-dev" > "$test_dir/senal" 2>/dev/null &
  launcher_pid=$!
  for _ in $(seq 1 100); do if rg -q listo "$test_dir/senal"; then break; fi; sleep 0.05; done
  kill -"$signal" "$launcher_pid"
  code=0
  wait "$launcher_pid" || code=$?
  test "$code" == 9
  rg -Fxq guardado "$test_dir/senal"
done

printf 'launcher: OK\n'
