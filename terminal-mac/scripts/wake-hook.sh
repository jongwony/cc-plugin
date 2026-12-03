#!/bin/bash
# PreToolUse hook for the terminal-mac MCP tools. Finds the VM the calling session's MCP server
# drives (a `terminal-mac mcp [<vm>]` child of that session's Claude process), wakes it through
# vm-up.sh when it is paused, stopped or not answering, and marks it used when it answers. `status`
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
  set -- $rest
  [ "${1:-}" = mcp ] || return 0
  echo "${2:-default}"
}
pid=$PPID; vms=""; kid=""
for _ in 1 2 3 4; do
  [ -n "$pid" ] && [ "$pid" -gt 1 ] 2>/dev/null || exit 0
  for c in $(servers "$pid"); do
    v=$(vm_of "$c"); [ -n "$v" ] && { vms="$vms$v"$'\n'; kid=$c; }
  done
  [ -n "$vms" ] && break
  case "$(ps -o comm= -p "$pid" 2>/dev/null)" in *claude*) exit 0 ;; esac   # this session has none
  pid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
done
vms=$(printf '%s' "$vms" | sort -u)
[ -n "$vms" ] && [ "$(printf '%s\n' "$vms" | grep -c .)" -eq 1 ] || exit 0
vm=$vms
bin=$(ps -o comm= -p "$kid" 2>/dev/null)
case "$bin" in /*) export PATH="$(dirname "$bin"):$PATH" ;; esac
export PATH="$PATH:$HOME/.local/bin"
bounded() { perl -e 'alarm shift; exec @ARGV' "$@"; }
state=$(bounded 5 terminal-mac status "$vm" 2>/dev/null | tr -d '\n' | sed -n 's/.*"state" *: *"\([^"]*\)".*/\1/p')
case "$state" in
  running|stopping)
    if bounded 5 terminal-mac action "$vm" status 2>/dev/null | grep -q '"accessibility" *: *"true"'; then
      STAMP_DIR="${TERMINAL_MAC_HOME:-$HOME/Library/Application Support/terminal-mac}/last-use"
      mkdir -p "$STAMP_DIR" && touch "$STAMP_DIR/$vm"
    else
      "$DIR/vm-up.sh" "$vm" 60 > /dev/null 2>&1
    fi ;;
  paused|stopped) "$DIR/vm-up.sh" "$vm" 60 > /dev/null 2>&1 ;;
esac
exit 0
