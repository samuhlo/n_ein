#!/usr/bin/env bash
set -euo pipefail

# [FLOW] COMPILAR EL LAUNCHER
# Deja en dist/ el programa sin el runtime dentro: solo lo abre el mismo Bun que lo compiló, así que se
# usa el que n_ein instala. Lo que no compile por tipos se para aquí.
repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
version="$(sed -n '/"bun": {/,/}/s/^ *"version": "\([^"]*\)".*/\1/p' "$repo_dir/runtime.json" | head -1)"
bun_bin="${N_EIN_HOME:-$HOME/.n_ein}/runtimes/bun/$version/bin/bun"
if [[ ! -x "$bun_bin" ]]; then bun_bin="$(command -v bun || true)"; fi
if [[ ! -x "$bun_bin" || "$("$bun_bin" --version)" != "$version" ]]; then
  printf '[ERR] :: BUILD_DEPS :: required: Bun %s | fix: n-ein-install runtime --source %s\n' "$version" "$repo_dir" >&2
  exit 69
fi
mkdir -p "$repo_dir/dist"
program="$repo_dir/dist/launcher-$version.aot"
if ! "$bun_bin" compile --no-compile-runtime --outfile "$program" "$repo_dir/launcher/src/main.ts" > "$program.log" 2>&1; then
  cat "$program.log" >&2
  exit 1
fi
rm "$program.log"
printf 'launcher compilado: Bun %s\n' "$version"
