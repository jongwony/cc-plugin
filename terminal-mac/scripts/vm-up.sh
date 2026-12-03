#!/bin/bash
# Brings a terminal-mac guest up and waits until its guest helper answers: resumes a paused VM,
# starts a stopped one (one that is stopping, once it has stopped), and polls `action status` until
# Accessibility reads true. Marks the VM used (last-use/<vm>), the clock an idle watcher reads.
# --show also brings the native VM window to the front once the guest is ready.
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
bounded() { perl -e 'alarm shift; exec @ARGV' "$@"; }
state() { bounded 5 terminal-mac status "$VM" 2>/dev/null | plutil -extract state raw -o - - 2>/dev/null; }
STAMP_DIR="${TERMINAL_MAC_HOME:-$HOME/Library/Application Support/terminal-mac}/last-use"
t0=$(date +%s)
[ -n "$(state)" ] || { echo "VM '$VM' state unreadable (missing VM, or the CLI did not answer)" >&2; exit 2; }
{ mkdir -p "$STAMP_DIR" && touch "$STAMP_DIR/$VM"; } || { echo "cannot write $STAMP_DIR/$VM" >&2; exit 2; }
# Each probe gets 5 s: a guest that is not ready may never answer one. A second start or resume of
# a guest already coming up returns without a second VM process.
until bounded 5 terminal-mac action "$VM" status 2>/dev/null | grep -q '"accessibility" *: *"true"'; do
  case "$(state)" in
    paused)  bounded 30 terminal-mac resume "$VM" > /dev/null ;;
    stopped) bounded 30 terminal-mac start "$VM" > /dev/null ;;
  esac
  (( $(date +%s) - t0 >= TIMEOUT )) && { echo "guest not ready after ${TIMEOUT}s; inspect with: terminal-mac action $VM screenshot" >&2; exit 2; }
  sleep 1
done
if (( SHOW )); then bounded 30 terminal-mac show "$VM" > /dev/null || { echo "could not show the window" >&2; exit 2; }; fi
echo "VM '$VM' ready after $(( $(date +%s) - t0 ))s"
