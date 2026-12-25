#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
test_dir="$(mktemp -d)"
trap 'rm -rf "$test_dir"' EXIT
# La versión de Pi la marca runtime.json: el Pi falso la repite para no tocar los tests en cada subida.
export N_EIN_TEST_PI_VERSION="$(bun -e 'console.log((await Bun.file(process.argv[1]).json()).pi.version)' "$repo_dir/runtime.json")"

# `! rg` no para el script: set -e ignora los comandos negados. Esta comprobación sí falla.
absent() { if rg -q "$@"; then printf 'No debía aparecer: %s\n' "$*" >&2; exit 1; fi; }

cat > "$test_dir/pi" <<'FAKE_PI'
#!/usr/bin/env bash
if [[ "${1:-}" == "--version" ]]; then printf '%s\n' "$N_EIN_TEST_PI_VERSION"; exit 0; fi
printf 'claude\n%s\n' "$N_EIN_TEST_SUMMARY" > "$N_EIN_HANDOFF_SIGNAL"
printf '019a-test\n%s\n' "$N_EIN_TEST_SUMMARY" > "$N_EIN_RESUME_FILE"
printf 'pi finished\n' > "$N_EIN_TEST_DONE"
FAKE_PI
cat > "$test_dir/claude" <<'FAKE_CLAUDE'
#!/usr/bin/env bash
if [[ "${1:-}" == "--version" ]]; then printf '%s (Claude Code)\n' "${N_EIN_TEST_CLAUDE_VERSION:-2.1.294}"; exit 0; fi
test -f "$N_EIN_TEST_DONE" || exit 1
test ! -L "$CLAUDE_CONFIG_DIR/skills" || exit 1
mkdir -p "$CLAUDE_CONFIG_DIR/skills/synced"
printf 'generated\n' > "$CLAUDE_CONFIG_DIR/skills/synced/sentinel"
printf '%s\n' "$CLAUDE_CONFIG_DIR" "${PI_CODING_AGENT_DIR:-unset}" "${TMPDIR:-unset}" > "$N_EIN_TEST_ENV"
printf '%s\n' "$@" > "$N_EIN_TEST_ARGS"
if [[ -n "${N_EIN_FAKE_CLAUDE_SESSION:-}" ]]; then printf '%s\n' "$N_EIN_FAKE_CLAUDE_SESSION" > "$N_EIN_RESUME_FILE"; fi
FAKE_CLAUDE
chmod +x "$test_dir/pi" "$test_dir/claude"
# `script` da al lanzador una terminal, donde imprime la pista para volver (BSD en macOS, util-linux en la CI).
in_tty() {
  if script --version >/dev/null 2>&1; then script -qec "$(printf '%q ' "$@")" /dev/null < /dev/null
  else script -q /dev/null "$@" < /dev/null; fi | tr -d '\r'
}

printf '# Relevo\n\nObjetivo: terminar el arreglo.\n' > "$test_dir/summary.md"
export N_EIN_PREFERENCES_FILE="$test_dir/preferences.md"
printf 'Use the package manager selected by the project lockfile.\n' > "$N_EIN_PREFERENCES_FILE"
export N_EIN_PI_BIN="$test_dir/pi"
export N_EIN_LANG_FILE="$test_dir/lang.json"
export N_EIN_CLAUDE_BIN="$test_dir/claude"
export N_EIN_AGENT_DIR="$test_dir/pi-home"
export N_EIN_PI_EXTENSIONS_FILE="$test_dir/sin-lista"
export N_EIN_SYSTEM_TMPDIR="$test_dir/tmp"
mkdir -p "$N_EIN_SYSTEM_TMPDIR"
export N_EIN_CLAUDE_DIR="$test_dir/claude-home"
export N_EIN_TEST_SUMMARY="$test_dir/summary.md"
export N_EIN_TEST_DONE="$test_dir/pi-done"
export N_EIN_TEST_ENV="$test_dir/claude-env"
export N_EIN_TEST_ARGS="$test_dir/claude-args"
printf '#!/bin/sh\nexit 0\n' > "$test_dir/codegraph with space"
chmod +x "$test_dir/codegraph with space"
export N_EIN_CODEGRAPH_BIN="$test_dir/codegraph with space"
export N_EIN_MODELS_FILE="$test_dir/models.json"
printf '{"schema":1,"agents":{},"claude":{"effort":"xhigh"}}\n' > "$N_EIN_MODELS_FILE"
mkdir -p "$N_EIN_CLAUDE_DIR"
ln -s "$repo_dir/pi-package/skills" "$N_EIN_CLAUDE_DIR/skills"
# Los conectores de claude.ai que este hogar conectó alguna vez, como los registra Claude Code.
printf '{"claudeAiMcpEverConnected":["claude.ai Gmail","claude.ai Context7","claude.ai Neon"]}\n' > "$N_EIN_CLAUDE_DIR/.claude.json"

# Tras un relevo, ni Pi ni Claude imprimen la pista: el trabajo sigue en el otro runtime.
in_tty "$repo_dir/bin/n-ein-dev" > "$test_dir/handoff-tty"
absent 'Para volver' "$test_dir/handoff-tty"
# Una skill retirada deja un enlace roto: se quita el nuestro y se respeta el ajeno.
ln -s "$repo_dir/pi-package/skills/comment-style" "$N_EIN_CLAUDE_DIR/skills/comment-style"
ln -s "$test_dir/nada" "$N_EIN_CLAUDE_DIR/skills/ajena"
"$repo_dir/bin/n-ein-dev"
test ! -L "$N_EIN_CLAUDE_DIR/skills/comment-style"
test -L "$N_EIN_CLAUDE_DIR/skills/ajena"
test "$(sed -n '1p' "$N_EIN_TEST_ENV")" = "$N_EIN_CLAUDE_DIR"
test "$(sed -n '2p' "$N_EIN_TEST_ENV")" = "unset"
# Pi trabaja con su carpeta temporal; Claude, que tiene la suya, recibe el temporal original.
test "$(sed -n '3p' "$N_EIN_TEST_ENV")" = "$N_EIN_SYSTEM_TMPDIR"
test -d "$N_EIN_CLAUDE_DIR/skills"
test "$(readlink "$N_EIN_CLAUDE_DIR/skills/intent")" = "$repo_dir/pi-package/skills/intent"
test -f "$N_EIN_CLAUDE_DIR/skills/synced/sentinel"
test ! -f "$repo_dir/pi-package/skills/synced/sentinel"
rg -q 'Objetivo: terminar el arreglo' "$N_EIN_TEST_ARGS"
rg -q 'You are Ein' "$N_EIN_TEST_ARGS"
rg -q 'Use the package manager selected by the project lockfile' "$N_EIN_TEST_ARGS"
# CodeGraph llega a Claude por argumentos: MCP para consultar y hook en cada petición.
bun -e '
  const args = (await Bun.file(process.argv[1]).text()).split("\n");
  const bin = process.argv[2];
  const mcp = JSON.parse(args[args.indexOf("--mcp-config") + 1]).mcpServers.codegraph;
  const settings = JSON.parse(args[args.indexOf("--settings") + 1]);
  const hook = settings.hooks.UserPromptSubmit[0].hooks[0].command;
  if (args[args.indexOf("--effort") + 1] !== "xhigh") throw new Error("Claude no recibió el esfuerzo de models.json");
  if (!settings.statusLine.command.endsWith("bin/n-ein-todo\" --statusline")) throw new Error("Claude sin barra de TODO: " + settings.statusLine.command);
  if (settings.attribution?.commit !== "" || settings.attribution?.pr !== "") throw new Error("Claude firmaría commits y PR como coautor: " + JSON.stringify(settings.attribution));
  if (!settings.claudeMdExcludes?.includes(process.env.HOME + "/.claude/CLAUDE.md")) throw new Error("Claude cargaría el CLAUDE.md global en vez de las preferencias de n_ein: " + JSON.stringify(settings.claudeMdExcludes));
  if (mcp.command !== bin || mcp.args.join(" ") !== "serve --mcp" || mcp.env.DO_NOT_TRACK !== "1") throw new Error("MCP de CodeGraph mal declarado");
  if (hook !== JSON.stringify(bin) + " prompt-hook") throw new Error("hook de CodeGraph mal declarado: " + hook);
  if (args[args.indexOf("--plugin-dir") + 1] !== process.argv[3] + "/pi-package/claude-plugin") throw new Error("Claude sin el plugin de n_ein");
  const denied = JSON.stringify(settings.deniedMcpServers);
  if (denied !== JSON.stringify([{ serverName: "claude.ai Gmail" }, { serverName: "claude.ai Neon" }])) throw new Error("Conectores de claude.ai mal bloqueados: " + denied);
' "$N_EIN_TEST_ARGS" "$N_EIN_CODEGRAPH_BIN" "$repo_dir"
# El agente sabe qué está apagado y dónde se enciende.
rg -q -F 'claude.ai connectors turned off in this n_ein session: claude.ai Gmail, claude.ai Neon.' "$N_EIN_TEST_ARGS"
# [FLOW] Un proyecto enciende los suyos en .n_ein/connectors; el resto sigue apagado.
project="$test_dir/proyecto"
git init -q -b main "$project"
mkdir -p "$project/.n_ein"
printf '# Base de datos de este proyecto\nNeon\n' > "$project/.n_ein/connectors"
(cd "$project" && "$repo_dir/bin/n-ein-claude-dev")
bun -e '
  const args = (await Bun.file(process.argv[1]).text()).split("\n");
  const denied = JSON.stringify(JSON.parse(args[args.indexOf("--settings") + 1]).deniedMcpServers);
  if (denied !== JSON.stringify([{ serverName: "claude.ai Gmail" }])) throw new Error("El proyecto no encendió Neon: " + denied);
' "$N_EIN_TEST_ARGS"
# [FLOW] Con el índice ya hecho, Claude no espera a CodeGraph: se pone al día mientras arranca.
mkdir -p "$project/.codegraph"
: > "$project/.codegraph/codegraph.db"
printf '#!/bin/sh\nif [ "$1" = sync ]; then sleep 2; fi\nprintf "%%s\\n" "$*" >> "%s"\n' "$test_dir/codegraph-log" > "$test_dir/codegraph-lento"
chmod +x "$test_dir/codegraph-lento"
printf '%s\n' "$test_dir/codegraph-lento" > "$project/.codegraph/n-ein-binary"
(cd "$project" && N_EIN_CODEGRAPH_ALLOW_TEMP=1 N_EIN_CODEGRAPH_BIN="$test_dir/codegraph-lento" "$repo_dir/bin/n-ein-claude-dev")
test ! -e "$test_dir/codegraph-log"
for _ in $(seq 1 60); do if [[ -s "$test_dir/codegraph-log" ]]; then break; fi; sleep 0.1; done
test "$(< "$test_dir/codegraph-log")" == "sync --quiet $(cd "$project" && pwd -P)"
rm -r "$project/.codegraph"
# Un Claude anterior a los hooks de función se abre sin plugin: aspecto nativo, mismo trabajo.
N_EIN_TEST_CLAUDE_VERSION=2.1.200 "$repo_dir/bin/n-ein-claude-dev"
if rg -q -- '--plugin-dir' "$N_EIN_TEST_ARGS"; then
  printf 'Un Claude sin hooks de función no debe recibir el plugin.\n' >&2
  exit 1
fi
if rg -q 'n_ein_worker' "$N_EIN_TEST_ARGS"; then
  printf 'Claude no debe recibir instrucciones de herramientas exclusivas de Pi.\n' >&2
  exit 1
fi

# [FLOW] Al salir de Claude en una terminal, la pista de n_ein lleva su id si tiene transcripción.
mkdir -p "$N_EIN_CLAUDE_DIR/projects/-proyecto"
printf '{}\n' > "$N_EIN_CLAUDE_DIR/projects/-proyecto/4f1c-test.jsonl"
(cd "$project" && N_EIN_FAKE_CLAUDE_SESSION=4f1c-test in_tty "$repo_dir/bin/n-ein-claude-dev") > "$test_dir/claude-tty"
rg -Fq 'Para volver con n_ein (el comando de arriba abre Claude sin n_ein):' "$test_dir/claude-tty"
rg -Fxq "cd $project && $repo_dir/bin/n-ein-claude-dev --resume 4f1c-test" "$test_dir/claude-tty"
(cd "$project" && N_EIN_FAKE_CLAUDE_SESSION=9e9e-test in_tty "$repo_dir/bin/n-ein-claude-dev") > "$test_dir/claude-tty"
absent 'Para volver' "$test_dir/claude-tty"
# Con -p Claude no imprime su pista: la de n_ein tampoco.
(cd "$project" && N_EIN_FAKE_CLAUDE_SESSION=4f1c-test in_tty "$repo_dir/bin/n-ein-claude-dev" -p hola) > "$test_dir/claude-tty"
absent 'Para volver' "$test_dir/claude-tty"

printf 'handoff launcher: OK\n'
