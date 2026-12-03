#!/bin/bash
# Shuts a terminal-mac guest down without a person and without screen coordinates: asks the VM to
# stop, which the guest takes as a power-button press and answers with its shutdown dialog, then
# presses Return once on that dialog's default button (Shut Down). The dialog does not shut down by
# itself, and once it loses focus (a pause or a cancel in between) Return no longer reaches it and
# the VM keeps reading "stopping" while the guest runs.
# Exit 0: stopped, or already stopped. Exit 2: still running or stopping. Exit 3: the guest was in
# use (last-use/<vm> changed) before the stop was requested, so it was left as it was.
# Usage: vm-stop.sh <vm> [--if-unchanged <mtime>]
#   --if-unchanged: the last-use/<vm> mtime (epoch seconds) the caller judged idle; the stop is
#   refused once the stamp differs from it.
set -u
export PATH="$PATH:$HOME/.local/bin"
usage() { echo "usage: vm-stop.sh <vm> [--if-unchanged <mtime>]" >&2; exit 64; }
VM="${1:-}"; case "$VM" in ""|-*) usage ;; esac; shift
STAMP="${TERMINAL_MAC_HOME:-$HOME/Library/Application Support/terminal-mac}/last-use/$VM"
mtime() { stat -f %m "$STAMP" 2>/dev/null || echo none; }
m0=$(mtime)
case $# in
  0) ;;
  2) [ "$1" = --if-unchanged ] || usage; m0="$2" ;;
  *) usage ;;
esac
bounded() { perl -e 'alarm shift; exec @ARGV' "$@"; }
state() { bounded 5 terminal-mac status "$VM" 2>/dev/null | tr -d '\n' | sed -n 's/.*"state" *: *"\([^"]*\)".*/\1/p'; }
helper_up() { bounded 5 terminal-mac action "$VM" status 2>/dev/null | grep -q '"accessibility" *: *"true"'; }
in_use() { [ "$(mtime)" != "$m0" ]; }
t0=$(date +%s)
case "$(state)" in
  stopped)  echo "VM '$VM' is already stopped"; exit 0 ;;
  stopping) echo "VM '$VM' has a stop pending: confirm the guest's shutdown dialog, or power it off with terminal-mac stop --force $VM" >&2; exit 2 ;;
  running|paused) ;;
  *) echo "VM '$VM' state unreadable" >&2; exit 2 ;;
esac
in_use && { echo "VM '$VM' was used; left as it was" >&2; exit 3; }
was_paused=0
if [ "$(state)" = paused ]; then
  was_paused=1
  bounded 30 terminal-mac resume "$VM" > /dev/null
  for _ in $(seq 1 30); do helper_up && break; sleep 1; done
fi
in_use && { echo "VM '$VM' was used; left running" >&2; exit 3; }
if ! helper_up; then
  [ "$was_paused" = 1 ] && ! in_use && bounded 30 terminal-mac pause "$VM" > /dev/null
  echo "guest helper does not answer; inspect with: terminal-mac action $VM screenshot" >&2; exit 2
fi
bounded 30 terminal-mac stop "$VM" > /dev/null || { echo "stop request failed" >&2; exit 2; }
sleep 2.5
[ "$(state)" = stopping ] || { echo "VM '$VM' did not enter stopping" >&2; exit 2; }
bounded 5 terminal-mac action "$VM" key return > /dev/null   # the shutdown dialog's default button
for _ in $(seq 1 30); do
  [ "$(state)" = stopped ] && { echo "VM '$VM' stopped after $(( $(date +%s) - t0 ))s"; exit 0; }
  sleep 2
done
echo "VM '$VM' still $(state): its shutdown dialog may be waiting; inspect with: terminal-mac action $VM screenshot" >&2
exit 2
