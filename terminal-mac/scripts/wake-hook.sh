#!/bin/bash
# PreToolUse hook for the terminal-mac MCP tools. Finds the VM the session's MCP server drives
# (`terminal-mac mcp <vm>`, a child of the Claude process), wakes it through vm-up.sh unless it is
# running, and marks it used. `status` only reads, so it neither wakes nor marks. With several
# terminal-mac servers it cannot tell which one the call goes to, and does nothing.
# Never blocks the tool call: every path exits 0.
set -u
input=$(cat)
case "$input" in *'"tool_name"'*'__status"'*) exit 0 ;; esac
DIR="$(cd "$(dirname "$0")" && pwd)"
pid=$PPID; kids=""
for _ in 1 2 3 4; do
  [ -n "$pid" ] && [ "$pid" -gt 1 ] 2>/dev/null || break
  kids=$(pgrep -P "$pid" -f 'terminal-mac mcp' 2>/dev/null)
  [ -n "$kids" ] && break
  pid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
done
[ -n "$kids" ] || exit 0
vms=$(for c in $kids; do
  ps -o args= -p "$c" 2>/dev/null | awk '{ if ($NF == "mcp") print "default"; else for (i = 1; i < NF; i++) if ($i == "mcp") { print $(i + 1); break } }'
done | sort -u)
[ "$(printf '%s\n' "$vms" | grep -c .)" -eq 1 ] || exit 0
vm=$vms
bin=$(ps -o comm= -p "$(printf '%s\n' $kids | head -1)" 2>/dev/null)
case "$bin" in /*) export PATH="$(dirname "$bin"):$PATH" ;; esac
export PATH="$HOME/.local/bin:$PATH"
case "$(terminal-mac status "$vm" 2>/dev/null)" in
  *'"running"'*)
    mkdir -p "$HOME/Library/Application Support/terminal-mac/last-use"
    touch "$HOME/Library/Application Support/terminal-mac/last-use/$vm" ;;
  *) "$DIR/vm-up.sh" "$vm" 60 > /dev/null 2>&1 ;;
esac
exit 0
