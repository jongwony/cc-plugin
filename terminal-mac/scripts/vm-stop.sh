#!/bin/bash
# Shuts a terminal-mac guest down without a person and without screen coordinates: asks the VM to
# stop, which the guest takes as a power-button press and answers with its shutdown dialog, then
# presses Return on that dialog's default button (Shut Down).
# Exit 0: stopped, or already stopped. Exit 2: still running or stopping. Exit 3: a session used the
# guest (last-use/<vm> changed) before the stop was requested, so it was left running.
# Usage: vm-stop.sh <vm> [--if-unchanged <mtime>]
#   --if-unchanged: the last-use/<vm> mtime (epoch seconds) the caller judged idle; the stop is
#   refused once the stamp differs from it.
set -u
export PATH="$HOME/.local/bin:$PATH"
VM="${1:?vm name}"; shift
STAMP="${TERMINAL_MAC_HOME:-$HOME/Library/Application Support/terminal-mac}/last-use/$VM"
mtime() { stat -f %m "$STAMP" 2>/dev/null || echo none; }
m0=$(mtime)
[ "${1:-}" = --if-unchanged ] && m0="${2:?mtime}"
bounded() { perl -e 'alarm shift; exec @ARGV' "$@"; }
state() { bounded 5 terminal-mac status "$VM" 2>/dev/null; }
helper_up() { bounded 5 terminal-mac action "$VM" status 2>/dev/null | grep -q '"accessibility" *: *"true"'; }
in_use() { [ "$(mtime)" != "$m0" ]; }
t0=$(date +%s)
case "$(state)" in *'"stopped"'*) echo "VM '$VM' is already stopped"; exit 0 ;; esac
was_paused=0
if state | grep -q '"paused"'; then
  was_paused=1
  bounded 30 terminal-mac resume "$VM" > /dev/null
  for _ in $(seq 1 30); do helper_up && break; sleep 1; done
fi
repause() { [ "$was_paused" = 1 ] && bounded 30 terminal-mac pause "$VM" > /dev/null; }
helper_up || { repause; echo "guest helper does not answer; inspect with: terminal-mac action $VM screenshot" >&2; exit 2; }
in_use && { echo "VM '$VM' was used; left running" >&2; exit 3; }
bounded 30 terminal-mac stop "$VM" > /dev/null
for attempt in 1 2; do
  sleep 2.5
  bounded 5 terminal-mac action "$VM" key return > /dev/null   # the shutdown dialog's default button
  for _ in $(seq 1 20); do
    state | grep -q '"stopped"' && { echo "VM '$VM' stopped after $(( $(date +%s) - t0 ))s"; exit 0; }
    sleep 2
  done
  echo "[vm-stop] attempt $attempt did not stop the guest; retrying" >&2
done
echo "still $(state | tr -d '\n ' ); inspect with: terminal-mac action $VM screenshot" >&2
exit 2
