#!/bin/bash
# Gracefully shuts down a terminal-mac guest without a person: Apple menu > Shut Down, then the
# confirmation's Shut Down button, clicked through the guest helper. Coordinates assume the default
# 1280x800-point guest display, the Dock at the bottom, and a Korean or English macOS 27 menu layout.
# Avoids `terminal-mac stop`, whose "stopping" flag stays set if the guest cancels the request.
# Exit 3: a session used the guest (last-use/<vm> changed) while this ran, so it was left running.
# Usage: vm-stop.sh <vm>
set -u
export PATH="$HOME/.local/bin:$PATH"
VM="${1:?vm name}"
STAMP="$HOME/Library/Application Support/terminal-mac/last-use/$VM"
t0=$(date +%s)
stopped() { terminal-mac status "$VM" 2>/dev/null | grep -q '"stopped"'; }
stopped && { echo "VM '$VM' is already stopped"; exit 0; }
A() { terminal-mac action "$VM" "$@" > /dev/null; }
mtime() { stat -f %m "$STAMP" 2>/dev/null || echo none; }
m0=$(mtime)
in_use() { [ "$(mtime)" != "$m0" ]; }
if terminal-mac status "$VM" | grep -q '"paused"'; then
  terminal-mac resume "$VM" > /dev/null
  for _ in $(seq 1 30); do
    perl -e 'alarm shift; exec @ARGV' 5 terminal-mac action "$VM" status 2>/dev/null | grep -q '"accessibility" *: *"true"' && break
    sleep 1
  done
fi
for attempt in 1 2; do
  in_use && { echo "VM '$VM' was used while stopping; left running" >&2; exit 3; }
  A key escape          # dismiss a running screen saver or an open menu
  sleep 1.5
  # While the guest helper (an app with no menu bar of its own) is the active app, as it is
  # after a resume, a click on the Apple menu does not open it, and the Shut Down click below
  # lands on whatever sits under the menu. A click on Finder, the Dock's first item, makes
  # Finder active first.
  A click 63 766
  sleep 1.5
  A move 26 14
  sleep 0.5
  A click 26 14         # Apple menu
  sleep 1.5
  in_use && { A key escape; echo "VM '$VM' was used while stopping; left running" >&2; exit 3; }
  A click 56 259        # Shut Down…
  sleep 2.5
  in_use && { A key escape; echo "VM '$VM' was used while stopping; left running" >&2; exit 3; }
  A click 698 362       # confirmation: Shut Down (the dialog also shuts down by itself after 60 s)
  for _ in $(seq 1 40); do stopped && break 2; sleep 2; done
  echo "[vm-stop] attempt $attempt did not stop the guest; retrying" >&2
done
stopped || { echo "still running; inspect with: terminal-mac action $VM screenshot" >&2; exit 2; }
echo "VM '$VM' stopped after $(( $(date +%s) - t0 ))s"
