#!/bin/bash
# Brings a terminal-mac guest up and waits until its guest helper answers: resumes a paused VM,
# starts a stopped one, then polls `action status` every second until Accessibility reads true.
# Marks the VM used (last-use/<vm>), the clock an idle watcher reads.
# --show also brings the native VM window to the front once the guest is ready.
# Usage: vm-up.sh <vm> [--show] [timeout-seconds, default 180]
set -u
export PATH="$HOME/.local/bin:$PATH"
VM="${1:?vm name}"; shift
SHOW=0; TIMEOUT=180
for a in "$@"; do
  case "$a" in
    --show) SHOW=1 ;;
    *[!0-9]*|"") echo "usage: vm-up.sh <vm> [--show] [timeout-seconds]" >&2; exit 64 ;;
    *) TIMEOUT="$a" ;;
  esac
done
STAMP_DIR="$HOME/Library/Application Support/terminal-mac/last-use"
mkdir -p "$STAMP_DIR" && touch "$STAMP_DIR/$VM"
t0=$(date +%s)
state=$(terminal-mac status "$VM" 2>/dev/null)
case "$state" in
  *'"paused"'*)  terminal-mac resume "$VM" > /dev/null ;;
  *'"stopped"'*) terminal-mac start "$VM" > /dev/null ;;
esac
# Each probe gets 5 s: a guest that is not ready may never answer one.
until perl -e 'alarm shift; exec @ARGV' 5 terminal-mac action "$VM" status 2>/dev/null | grep -q '"accessibility" *: *"true"'; do
  (( $(date +%s) - t0 >= TIMEOUT )) && { echo "guest not ready after ${TIMEOUT}s; inspect with: terminal-mac action $VM screenshot" >&2; exit 2; }
  sleep 1
done
(( SHOW )) && terminal-mac show "$VM" > /dev/null
echo "VM '$VM' ready after $(( $(date +%s) - t0 ))s"
