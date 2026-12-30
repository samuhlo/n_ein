#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$repo_dir"

# Los Pi de prueba no deben avisar al panel ni al móvil de quien ejecuta la suite.
unset HERDR_ENV HERDR_SOCKET_PATH HERDR_PANE_ID N_EIN_MOSHI N_EIN_SESSION_UI

if ! command -v bun >/dev/null 2>&1; then
  printf '[ERR] :: CHECK_DEPS :: required: Bun\n' >&2
  exit 69
fi
expected_pi_version="$(bun -e 'const c=await Bun.file(process.argv[1]).json(); console.log(c.pi.version)' "$repo_dir/runtime.json")"
managed_pi="${N_EIN_HOME:-$HOME/.n_ein}/runtimes/pi/$expected_pi_version/bin/pi"
if [[ -z "${N_EIN_PI_BIN:-}" ]]; then
  if [[ -x "$managed_pi" ]]; then export N_EIN_PI_BIN="$managed_pi"
  else export N_EIN_PI_BIN="$(command -v pi || true)"; fi
fi
if [[ ! -x "$N_EIN_PI_BIN" || "$("$N_EIN_PI_BIN" --version)" != "$expected_pi_version" ]]; then
  printf '[ERR] :: CHECK_DEPS :: required: Pi %s\n' "$expected_pi_version" >&2
  exit 69
fi
go_bin="$(command -v go || true)"
if [[ -z "$go_bin" ]]; then go_bin="$HOME/.n_ein/dev/toolchain/go1.27.1/go/bin/go"; fi
if [[ ! -x "$go_bin" ]]; then
  printf '[ERR] :: CHECK_DEPS :: required: Go 1.27.1\n' >&2
  exit 69
fi
bun install --frozen-lockfile
# Una revisión trae las suyas: en estas no puede escribir.
export GOMODCACHE="${GOMODCACHE:-$HOME/.n_ein/dev/go-cache/mod}"
export GOCACHE="${GOCACHE:-$HOME/.n_ein/dev/go-cache/build}"
export GOPATH="${GOPATH:-$HOME/.n_ein/dev/go-cache/path}"

bash -n bin/nein bin/nein-setup bin/n-ein bin/n-ein-codegraph tests/codegraph-index.sh bin/n-ein-dev bin/n-ein-claude-dev bin/n-ein-claude-bridge bin/n-ein-prepare-pi bin/n-ein-previewer scripts/check.sh scripts/smoke-package.sh scripts/compile-launcher.sh scripts/build-preview.sh scripts/hotfix-preview.sh scripts/verify-hotfix-branch.sh
bash -n install.sh scripts/build-release.sh scripts/installer-e2e.sh

# El plugin de Claude se valida con el motor que lo cargará; sin Claude instalado no hay nada que validar.
claude_tests=""
if command -v claude >/dev/null 2>&1; then
  claude_tests='claude plugin validate pi-package/claude-plugin && claude plugin test pi-package/claude-plugin'
elif [[ "${N_EIN_REQUIRE_CLAUDE:-0}" == 1 ]]; then
  printf '[ERR] :: CLAUDE_TEST :: required host missing\n' >&2; exit 69
else
  printf '[PEND] :: CLAUDE_TEST :: native plugin tests skipped; host unavailable\n'
fi

# [FLOW] Cada línea es una prueba que no depende de las demás; las más largas van delante para no quedarse solas
# al final. Lo que compila o empaqueta en dist/ va después y en fila.
export GOTOOLCHAIN=local N_EIN_GO="$go_bin"
bun scripts/suite.ts <<TESTS
cd go && "\$N_EIN_GO" test -count=1 ./... && "\$N_EIN_GO" vet ./...
bun run tests/previewer-engine.ts
$claude_tests
bun run tests/session/launcher.ts
tests/launcher.sh
bun run tests/previewer-chains.ts
bun run tests/previewer-followup.ts
bun run tests/reviewer/reach.ts
bun run tests/launcher/open.ts
bun run tests/reviewer/open.ts
bun run tests/session/turn.ts
bun run tests/launcher/state.ts
bun run scripts/typecheck-agents.ts
bun run tests/ordinary-pi.ts
tests/handoff-launcher.sh
tests/reverse-launcher.sh
tests/codegraph-index.sh
bun run tests/work-doc.ts
bun run tests/todo-core.ts
bun run tests/work-core.ts
bun run tests/activity.ts
bun run tests/branch.ts
bun run tests/actions.ts
bun run tests/jobs.ts
bun run tests/jobs-pi.ts
bun run tests/permissions.ts
bun run tests/guard.ts
bun run tests/guard-pi.ts
bun run tests/commits.ts
bun run tests/usage.ts
bun run tests/usage-pi.ts
bun run tests/usage-resume.ts
bun run tests/usage-switch-pi.ts
bun run tests/workspace.ts
bun run tests/work-evidence.ts
bun run tests/work-web.ts
bun run tests/design.ts
bun run tests/models.ts
bun run tests/models-profiles.ts
bun run tests/runtimes.ts
bun run tests/ci.ts
bun run tests/memory.ts
bun run tests/connectors.ts
bun run tests/codegraph.ts
bun run tests/brand.ts
bun run tests/banner.ts
bun run tests/receipts.ts
bun run tests/claude-receipts.ts
bun run tests/claude-meters.ts
bun run tests/tools-view.ts
bun run tests/skills.ts
bun run tests/docs.ts
bun run tests/router.ts
bun run tests/bridge-handover-pi.ts
bun run tests/context.ts
bun run tests/context-panel.ts
bun run tests/bench.ts
bun run tests/session/screens.ts
bun run tests/session/keys.ts
bun run tests/session/recover.ts
bun run tests/session/project.ts
bun run tests/session/demo.ts
bun run tests/launcher/screens.ts
bun run tests/previewer-usage.ts
bun run tests/previewer-store.ts
bun run tests/previewer-background.ts
bun run tests/previewer-suite.ts
bun run tests/previewer-author.ts
bun run tests/previewer-private.ts
bun run tests/reviewer-status.ts
bun run tests/previewer-context.ts
bun run tests/previewer-probes.ts
bun run tests/previewer-probe-protocol.ts
bun run tests/previewer-evidence-loop.ts
bun run tests/previewer-handoff.ts
bun run tests/previewer-view.ts
bun run tests/reviewer/screens.ts
bun run tests/previewer-bench.ts
bun evals/previewer/security/validate.ts
bun run tests/resume.ts
bun run tests/resume-pi.ts
bun run tests/ask.ts
bun run tests/ask-pi.ts
bun run tests/alerts.ts
bun run tests/handoff.ts
TESTS

mkdir -p dist
(cd go && "$go_bin" build -o ../dist/n-ein-install ./cmd/n-ein-install)
scripts/compile-launcher.sh
scripts/smoke-package.sh

printf 'checks locales: OK\n'
