#!/bin/bash
# PreToolUse hook for the terminal-mac MCP tools. Finds the VM the calling session's MCP server
# drives (a `terminal-mac mcp [<vm>]` child of that session's Claude process, reached through the
# shells that run this hook), marks it used and wakes it through vm-up.sh. What it could not do
# reaches the session as additionalContext. `status` only reads: it neither wakes nor marks.
# A guest that reads "stopping" is neither marked nor woken: its shutdown was already confirmed,
# or its stop is pending, which vm-stop.sh finishes. Never blocks the tool call: exits 0.
set -u
tool=$(plutil -extract tool_name raw -o - - 2>/dev/null)
DIR="$(cd "$(dirname "$0")" && pwd)"
say() {   # additionalContext for the session; quotes and backslashes dropped to keep the JSON valid
  local m; m=$(printf '%s' "$1" | tr -d '"\\' | tr '\n' ' ')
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
  [ -n "$pid" ] && [ "$pid" -gt 1 ] 2>/dev/null || exit 0
  for c in $(servers "$pid"); do
    v=$(vm_of "$c"); [ -n "$v" ] && { vms="$vms$v"$'\n'; kid=$c; }
  done
  [ -n "$vms" ] && break
  # Walk up only through the shells that run the hook; the first other process is the session's
  # own (claude, or node running it), and one without a server of its own has none.
  comm=$(ps -o comm= -p "$pid" 2>/dev/null)
  case "${comm##*/}" in
    sh|bash|zsh|dash|env|-sh|-bash|-zsh) ;;
    *) exit 0 ;;
  esac
  pid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
done
vms=$(printf '%s' "$vms" | sort -u)
[ -n "$vms" ] || exit 0
bin=$(ps -o comm= -p "$kid" 2>/dev/null)
case "$bin" in /*) export PATH="$(dirname "$bin"):$PATH" ;; esac
export PATH="$PATH:$HOME/.local/bin"
STAMP_DIR="${TERMINAL_MAC_HOME:-$HOME/Library/Application Support/terminal-mac}/last-use"
mkdir -p "$STAMP_DIR"
if [ "$(printf '%s\n' "$vms" | grep -c .)" -gt 1 ]; then
  [ "$tool" = mcp__terminal-mac__status ] && exit 0
  for v in $vms; do touch "$STAMP_DIR/$v"; done
  say "several terminal-mac servers ($(echo $vms)); marked them used but woke none: run the plugin's vm-up.sh for the guest this call needs"
fi
vm=$vms
state=$(perl -e 'alarm shift; exec @ARGV or exit 127' 5 terminal-mac status "$vm" 2>/dev/null | plutil -extract state raw -o - - 2>/dev/null)
if [ "$tool" = mcp__terminal-mac__status ]; then
  case "$state" in running|"") exit 0 ;; esac
  say "VM $vm is $state; any other terminal-mac tool wakes it"
fi
case "$state" in
  running) touch "$STAMP_DIR/$vm" ;;
  stopping) say "VM $vm is stopping: a shutdown in progress, or a stop pending with its dialog up. This call may land on that dialog; finish the stop with the plugin's vm-stop.sh $vm, and the next call boots the guest" ;;
  *) touch "$STAMP_DIR/$vm"
     out=$("$DIR/vm-up.sh" "$vm" 90 2>&1) || say "could not wake VM $vm: $out" ;;
esac
exit 0
