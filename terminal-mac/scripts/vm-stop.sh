#!/bin/bash
# Gracefully shuts down a terminal-mac guest without a person: Apple menu > Shut Down, then the
# confirmation's Shut Down button, clicked through the guest helper. Coordinates assume the default
# 1280x800-point guest display and a Korean or English macOS 27 menu layout.
# Avoids `terminal-mac stop`, whose "stopping" flag stays set if the guest cancels the request.
# Usage: vm-stop.sh <vm>
set -u
export PATH="$HOME/.local/bin:$PATH"
VM="${1:?vm name}"
terminal-mac status "$VM" | grep -q '"paused"' && terminal-mac resume "$VM" > /dev/null
A() { terminal-mac action "$VM" "$@" > /dev/null; }
stopped() { ! terminal-mac status "$VM" 2>/dev/null | grep -q '"running"\|"stopping"'; }
t0=$(date +%s)
for attempt in 1 2; do
  A key escape          # dismiss a running screen saver or an open menu
  sleep 1.5
  # While the guest helper (an app with no menu bar of its own) is the active app, as it is
  # after a resume, a click on the Apple menu does not open it, and the Shut Down click below
  # lands on whatever sits under the menu. A click on the wallpaper makes Finder active first.
  A click 1200 700
  sleep 1
  A move 26 14
  sleep 0.5
  A click 26 14         # Apple menu
  sleep 1.5
  A click 56 259        # Shut Down…
  sleep 2.5
  A click 698 362       # confirmation: Shut Down (the dialog also shuts down by itself after 60 s)
  for _ in $(seq 1 40); do stopped && break 2; sleep 2; done
  echo "[vm-stop] attempt $attempt did not stop the guest; retrying" >&2
done
stopped || { echo "still running; inspect with: terminal-mac action $VM screenshot" >&2; exit 2; }
echo "VM '$VM' stopped after $(( $(date +%s) - t0 ))s"
