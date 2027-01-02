#!/bin/bash
# SessionStart hook: puts shim/ first on the PATH of every shell command the session runs, and tells the session.
# With the argument `subagent`, the SubagentStart hook: tells the subagent, which the session's start does not reach.
set -u
[ "$(uname)" = Darwin ] || exit 0
note="In this session's shell, pbcopy and pbpaste work on a clipboard of the session's own, also where a program calls them; in a login shell (zsh -l) they work on the user's. Only where the user asks for theirs: pbpaste -pboard general, pbcopy -pboard general."
if [ "${1:-}" = subagent ]; then
  printf '{"hookSpecificOutput":{"hookEventName":"SubagentStart","additionalContext":"%s"}}\n' "$note"
  exit 0
fi
[ -n "${CLAUDE_ENV_FILE:-}" ] || exit 0
shim="$(cd "$(dirname "$0")/../shim" && pwd)" || exit 0
# shellcheck disable=SC2016
printf 'export PATH=%q:"$PATH"\n' "$shim" >> "$CLAUDE_ENV_FILE" || exit 0
echo "$note"
