#!/bin/bash
# Brings a terminal-mac guest up: resumes a paused VM, starts a stopped one, and boots again one
# that is shutting down once it has stopped. Ready means the state reads running and the guest
# helper answers. Marks the VM used (last-use/<vm>), the clock an idle watcher reads.
# Exit 2 also when the guest is still "stopping" after 45 s (a stop pending with its dialog up, or
# cancelled, which the runtime still reads as stopping, or a slow shutdown), or runs with no helper
# answering for 20 s after a resume or 60 s after a boot (a login screen), or reads a state it does
# not handle.
# --show brings the native VM window to the front as soon as the VM runs, before the guest is ready
# (a login screen is the person's to pass).
# Usage: vm-up.sh <vm> [--show] [timeout-seconds, default 180]
set -u
export PATH="$PATH:$HOME/.local/bin"
usage() { echo "usage: vm-up.sh <vm> [--show] [timeout-seconds]" >&2; exit 64; }
VM="${1:-}"; case "$VM" in ""|-*) usage ;; esac; shift
SHOW=0; TIMEOUT=180
for a in "$@"; do
  case "$a" in
    --show) SHOW=1 ;;
    *[!0-9]*|"") usage ;;
    *) TIMEOUT="$a" ;;
  esac
done
t0=$(date +%s); deadline=$(( t0 + TIMEOUT ))
left() { local l=$(( deadline - $(date +%s) )); [ "$l" -gt "${1:-5}" ] && l=${1:-5}; [ "$l" -gt 0 ] && echo "$l"; }
late() { echo "guest not ready after ${TIMEOUT}s; inspect with: terminal-mac action $VM screenshot" >&2; exit 2; }
bounded() { local s; s=$(left "$1") || return 124; shift; perl -e 'alarm shift; exec @ARGV or exit 127' "$s" "$@"; }
state() { bounded 5 terminal-mac status "$VM" 2>/dev/null | plutil -extract state raw -o - - 2>/dev/null; }
helper_up() { bounded 5 terminal-mac action "$VM" status 2>/dev/null | grep -q '"accessibility" *: *"true"'; }
STAMP_DIR="${TERMINAL_MAC_HOME:-$HOME/Library/Application Support/terminal-mac}/last-use"
new_stamp=0; [ -e "$STAMP_DIR/$VM" ] || new_stamp=1
{ mkdir -p "$STAMP_DIR" && touch "$STAMP_DIR/$VM"; } 2>/dev/null ||   # mark use before any probe
  echo "warning: cannot write $STAMP_DIR/$VM; an idle watcher will not see this use" >&2
[ -n "$(state)" ] || {
  [ "$new_stamp" = 1 ] && rm -f "$STAMP_DIR/$VM"
  echo "VM '$VM' state unreadable (missing VM, or the CLI did not answer)" >&2; exit 2; }
shown=0; stopping_since=""; running_since=""; login_limit=20
# A second start or resume of a guest already coming up returns without a second VM process.
while :; do
  s=$(state)
  case "$s" in
    running)  stopping_since=""; [ -n "$running_since" ] || running_since=$(date +%s)
              [ "$SHOW" = 1 ] && [ "$shown" = 0 ] && { bounded 30 terminal-mac show "$VM" > /dev/null || { echo "could not show the window" >&2; exit 2; }; shown=1; }
              helper_up && break
              [ $(( $(date +%s) - running_since )) -ge "$login_limit" ] && {
                echo "VM '$VM' runs, but its guest helper has not answered for ${login_limit} s: the guest may be at its login screen" >&2; exit 2; } ;;
    paused)   stopping_since=""; running_since=""; bounded 30 terminal-mac resume "$VM" > /dev/null ;;
    stopped)  stopping_since=""; running_since=""; login_limit=60   # a boot takes longer than a resume
              bounded 30 terminal-mac start "$VM" > /dev/null ;;
    stopping) running_since=""; [ -n "$stopping_since" ] || stopping_since=$(date +%s)
              if [ $(( $(date +%s) - stopping_since )) -ge 45 ]; then
                echo "VM '$VM' is still stopping after 45 s: a stop pending with its dialog up, or a slow shutdown" >&2; exit 2
              fi ;;
    "") ;;   # a status call that did not answer: try again until the deadline
    *) echo "VM '$VM' is $s, a state this script does not handle" >&2; exit 2 ;;
  esac
  left 1 > /dev/null || late
  sleep 1
done
echo "VM '$VM' ready after $(( $(date +%s) - t0 ))s"
