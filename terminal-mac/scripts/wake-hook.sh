#!/bin/bash
# PreToolUse hook for the terminal-mac MCP tools. Finds the VM the calling session's MCP server
# drives (a `terminal-mac mcp [<vm>]` child of that session's Claude process), wakes it through
# vm-up.sh when it is paused, stopped or stopping, and marks it used when it is running. `status`
# only reads, so it neither wakes nor marks. With several terminal-mac servers it cannot tell which
# one the call goes to, and does nothing. Never blocks the tool call: every path exits 0.
set -u
tool=$(plutil -extract tool_name raw -o - - 2>/dev/null)
[ "$tool" = mcp__terminal-mac__status ] && exit 0
DIR="$(cd "$(dirname "$0")" && pwd)"
servers() {
  for c in $(pgrep -P "$1" 2>/dev/null); do
    case "$(ps -o comm= -p "$c" 2>/dev/null)" in
      terminal-mac|*/terminal-mac) echo "$c" ;;
    esac
  done
}
vm_of() {   # the argument after the `mcp` subcommand, or the CLI's default
  local comm args rest
  comm=$(ps -o comm= -p "$1" 2>/dev/null); args=$(ps -o args= -p "$1" 2>/dev/null)
  rest=${args#"$comm"}; [ "$rest" = "$args" ] && rest=${args#* }
  set -f; set -- $rest; set +f
  [ "${1:-}" = mcp ] || return 0
  shift
  while [ $# -gt 0 ]; do case "$1" in -*) shift ;; *) echo "$1"; return 0 ;; esac; done
  echo default
}
pid=$PPID; vms=""; kid=""
for _ in 1 2 3 4; do
  [ -n "$pid" ] && [ "$pid" -gt 1 ] 2>/dev/null || exit 0
  for c in $(servers "$pid"); do
    v=$(vm_of "$c"); [ -n "$v" ] && { vms="$vms$v"$'\n'; kid=$c; }
  done
  [ -n "$vms" ] && break
  # Walk up only through the shells that run the hook; the first other process is the session's
  # own (claude, or node running it), and one without a server of its own has none.
  case "$(basename "$(ps -o comm= -p "$pid" 2>/dev/null)" 2>/dev/null)" in
    sh|bash|zsh|dash|env|-sh|-bash|-zsh) ;;
    *) exit 0 ;;
  esac
  pid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
done
vms=$(printf '%s' "$vms" | sort -u)
[ -n "$vms" ] && [ "$(printf '%s\n' "$vms" | grep -c .)" -eq 1 ] || exit 0
vm=$vms
bin=$(ps -o comm= -p "$kid" 2>/dev/null)
case "$bin" in /*) export PATH="$(dirname "$bin"):$PATH" ;; esac
export PATH="$PATH:$HOME/.local/bin"
bounded() { perl -e 'alarm shift; exec @ARGV or exit 127' "$@"; }
state=$(bounded 5 terminal-mac status "$vm" 2>/dev/null | plutil -extract state raw -o - - 2>/dev/null)
case "$state" in
  paused|stopped|stopping) "$DIR/vm-up.sh" "$vm" 150 > /dev/null 2>&1 ;;
  ?*)   # running, or a state in passing: mark it used; a helper that does not answer (a login
        # screen) is not woken by waiting
    STAMP_DIR="${TERMINAL_MAC_HOME:-$HOME/Library/Application Support/terminal-mac}/last-use"
    mkdir -p "$STAMP_DIR" && touch "$STAMP_DIR/$vm" ;;
esac
exit 0
