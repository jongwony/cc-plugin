#!/bin/bash
# SessionStart hook: puts shim/ first on the PATH of every shell command the session runs, and tells the session.
# With the argument `subagent`, the SubagentStart hook: tells the subagent, which the session's start does not reach.
set -u
[ "$(uname)" = Darwin ] || exit 0
# shellcheck disable=SC2016
note='Where `/usr/bin/which pbcopy` names session-clipboard, pbcopy and pbpaste work on a clipboard that this session and its subagents share, also when a program calls them. Where it names /usr/bin/pbcopy, as in a login shell (zsh -l), they work on the clipboard of the user. Only where the user asks for theirs: pbpaste -pboard general, pbcopy -pboard general.'
if [ "${1:-}" = subagent ]; then
  printf '{"hookSpecificOutput":{"hookEventName":"SubagentStart","additionalContext":"%s"}}\n' "$note"
  exit 0
fi
echo "$note"
[ -n "${CLAUDE_ENV_FILE:-}" ] || exit 0
shim="$(cd "$(dirname "$0")/../shim" && pwd)" || exit 0
# shellcheck disable=SC2016
printf 'export PATH=%q:"$PATH"\n' "$shim" >> "$CLAUDE_ENV_FILE"
exit 0 # the session is told only by a hook that succeeds
