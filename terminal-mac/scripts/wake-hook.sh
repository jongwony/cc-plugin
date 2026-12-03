#!/bin/bash
# PreToolUse hook for the terminal-mac MCP tools. Finds the VM the calling session's MCP server
# drives (a `terminal-mac mcp [<vm>]` child of that session's Claude process, reached through the
# shells that run this hook), marks it used and wakes it through vm-up.sh. What it could not do
# reaches the session as additionalContext. `status` only reads: it neither wakes nor marks.
# A guest that reads "stopping" is marked (a use keeps a guarded stop from forcing it) but not
# woken. Never blocks the tool call: exits 0.
set -u
tool=$(plutil -extract tool_name raw -o - - 2>/dev/null)
DIR="$(cd "$(dirname "$0")" && pwd)"
say() {   # additionalContext for the session; quotes and backslashes dropped to keep the JSON valid
  local m; m=$(printf '%s' "$1" | tr '\n\t' '  ' | tr -d '\000-\037"\\')
  printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"terminal-mac: %s"}}\n' "$m"
  exit 0
}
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
  [ -n "$pid" ] && [ "$pid" -gt 1 ] 2>/dev/null || break
  for c in $(servers "$pid"); do
    v=$(vm_of "$c"); [ -n "$v" ] && { vms="$vms$v"$'\n'; kid=$c; }
  done
  [ -n "$vms" ] && break
  # Walk up only through the shells that run the hook; the first other process is the session's
  # own (claude, or node running it), and one without a server of its own has none.
  comm=$(ps -o comm= -p "$pid" 2>/dev/null)
  case "${comm##*/}" in
    sh|bash|zsh|dash|env|-sh|-bash|-zsh) ;;
    *) break ;;
  esac
  pid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
done
vms=$(printf '%s' "$vms" | sort -u)
if [ -z "$vms" ]; then
  [ "$tool" = mcp__terminal-mac__status ] && exit 0
  say "no terminal-mac MCP server found under this session (one started through a wrapper is not recognised); the guest was neither woken nor marked used: run the plugin's vm-up.sh for it"
fi
bin=$(ps -o comm= -p "$kid" 2>/dev/null)
case "$bin" in /*) export PATH="$(dirname "$bin"):$PATH" ;; esac
export PATH="$PATH:$HOME/.local/bin"
STAMP_DIR="${TERMINAL_MAC_HOME:-$HOME/Library/Application Support/terminal-mac}/last-use"
mkdir -p "$STAMP_DIR"
if [ "$(printf '%s\n' "$vms" | grep -c .)" -gt 1 ]; then
  [ "$tool" = mcp__terminal-mac__status ] && exit 0
  failed=""; for v in $vms; do touch "$STAMP_DIR/$v" 2>/dev/null || failed="$failed $v"; done
  say "several terminal-mac servers ($(echo $vms)); marked them used${failed:+ except$failed (stamp not writable)} but woke none: run the plugin's vm-up.sh for the guest this call needs"
fi
vm=$vms
[ "$tool" = mcp__terminal-mac__status ] || touch "$STAMP_DIR/$vm" 2>/dev/null || nostamp=1   # before any probe
state=$(perl -e 'alarm shift; exec @ARGV or exit 127' 5 terminal-mac status "$vm" 2>/dev/null | plutil -extract state raw -o - - 2>/dev/null)
STOPPING="VM $vm is stopping: a shutdown is under way, or a stop is pending with its shutdown dialog up, and this call may land on that dialog. Tell the user; run the plugin's vm-stop.sh $vm only when the user asked for the guest to be stopped"
if [ "$tool" = mcp__terminal-mac__status ]; then
  case "$state" in
    running|"") exit 0 ;;
    stopping) say "$STOPPING" ;;
    *) say "VM $vm is $state; any other terminal-mac tool wakes it" ;;
  esac
fi
NOSTAMP="could not write $STAMP_DIR/$vm: an idle watcher will not see this use"
case "$state" in
  running)  [ -z "${nostamp:-}" ] || say "$NOSTAMP" ;;
  stopping) say "$STOPPING${nostamp:+. Also: $NOSTAMP}" ;;
  *) out=$("$DIR/vm-up.sh" "$vm" 90 2>&1) || say "could not wake VM $vm: $out"
     [ -z "${nostamp:-}" ] || say "$NOSTAMP"
     case "$out" in *warning:*) say "$out" ;; esac ;;
esac
exit 0
