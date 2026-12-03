#!/bin/bash
# PreToolUse hook for the terminal-mac MCP tools. Finds the VM the calling session's MCP server
# drives (a `terminal-mac mcp <vm>` child of that session's Claude process), wakes it through
# vm-up.sh when it is paused or stopped, and marks it used when it is running. `status` only
# reads, so it neither wakes nor marks. With several terminal-mac servers it cannot tell which one
# the call goes to, and does nothing. Never blocks the tool call: every path exits 0.
set -u
tool=$(plutil -extract tool_name raw -o - - 2>/dev/null)
[ "$tool" = mcp__terminal-mac__status ] && exit 0
DIR="$(cd "$(dirname "$0")" && pwd)"
servers() {
  for c in $(pgrep -P "$1" 2>/dev/null); do
    case "$(ps -o comm= -p "$c" 2>/dev/null)" in
      terminal-mac|*/terminal-mac) ps -o args= -p "$c" | grep -q ' mcp\( \|$\)' && echo "$c" ;;
    esac
  done
}
pid=$PPID; kids=""
for _ in 1 2 3 4; do
  [ -n "$pid" ] && [ "$pid" -gt 1 ] 2>/dev/null || exit 0
  kids=$(servers "$pid")
  [ -n "$kids" ] && break
  case "$(ps -o comm= -p "$pid" 2>/dev/null)" in *claude*) exit 0 ;; esac   # this session has none
  pid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
done
[ -n "$kids" ] || exit 0
vms=$(for c in $kids; do
  ps -o args= -p "$c" | awk '{ if ($NF == "mcp") print "default"; else for (i = 1; i < NF; i++) if ($i == "mcp") { print $(i + 1); break } }'
done | sort -u)
[ "$(printf '%s\n' "$vms" | grep -c .)" -eq 1 ] || exit 0
vm=$vms
export PATH="$HOME/.local/bin:$PATH"
bin=$(ps -o comm= -p "$(printf '%s\n' $kids | head -1)" 2>/dev/null)
case "$bin" in /*) export PATH="$(dirname "$bin"):$PATH" ;; esac
case "$(perl -e 'alarm shift; exec @ARGV' 5 terminal-mac status "$vm" 2>/dev/null)" in
  *'"running"'*)
    STAMP_DIR="${TERMINAL_MAC_HOME:-$HOME/Library/Application Support/terminal-mac}/last-use"
    mkdir -p "$STAMP_DIR" && touch "$STAMP_DIR/$vm" ;;
  *'"paused"'*|*'"stopped"'*) "$DIR/vm-up.sh" "$vm" 60 > /dev/null 2>&1 ;;
esac
exit 0
