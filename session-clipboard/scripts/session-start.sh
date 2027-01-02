#!/bin/bash
# SessionStart hook: puts shim/ first on the PATH of every shell command the session runs.
set -u
[ "$(uname)" = Darwin ] && [ -n "${CLAUDE_ENV_FILE:-}" ] || exit 0
shim="$(cd "$(dirname "$0")/../shim" && pwd)" || exit 0
# shellcheck disable=SC2016
printf 'export PATH=%q:"$PATH"\n' "$shim" >> "$CLAUDE_ENV_FILE"
