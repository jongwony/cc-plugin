#!/bin/bash
# PreToolUse hook for the terminal-mac MCP tools. Finds the VM the session's MCP server drives
# (`terminal-mac mcp <vm>`, a child of the Claude process), wakes it through vm-up.sh when it is
# paused or stopped, and marks it used. Never blocks the tool call: every path exits 0.
set -u
cat > /dev/null
DIR="$(cd "$(dirname "$0")" && pwd)"
pid=$PPID; servers=""
for _ in 1 2 3 4; do
  [ -n "$pid" ] && [ "$pid" -gt 1 ] 2>/dev/null || break
  for c in $(pgrep -P "$pid" -f 'terminal-mac mcp' 2>/dev/null); do
    servers="$servers$(ps -o args= -p "$c" 2>/dev/null)"$'\n'
  done
  [ -n "$servers" ] && break
  pid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
done
[ -n "$servers" ] || exit 0
STAMP_DIR="$HOME/Library/Application Support/terminal-mac/last-use"
mkdir -p "$STAMP_DIR"
printf '%s' "$servers" | awk '{for (i = 1; i < NF; i++) if ($i == "mcp") { print $1, $(i + 1); break } if ($NF == "mcp") print $1, "default"}' | sort -u |
while read -r bin vm; do
  export PATH="$(dirname "$bin"):$HOME/.local/bin:$PATH"
  case "$(terminal-mac status "$vm" 2>/dev/null)" in
    *'"paused"'*|*'"stopped"'*) "$DIR/vm-up.sh" "$vm" 60 > /dev/null 2>&1 ;;
    *'"running"'*|*'"stopping"'*) touch "$STAMP_DIR/$vm" ;;
  esac
done
exit 0
