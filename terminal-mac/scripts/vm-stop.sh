#!/bin/bash
# Shuts a terminal-mac guest down without a person: asks the VM to stop, which the guest takes as a
# power-button press and answers with its shutdown dialog, centred on the default 1280x800 display;
# clicks that dialog's default button (Shut Down), which Return does not reach once the dialog
# comes up without focus, as it does after a resume; and powers the VM off (`stop --force`) when
# the guest has not stopped within the wait. A guest whose helper does not answer gets no click.
# Worst case 253 s: every CLI call and wait below is bounded.
# Exit 0: stopped, or already stopped. Exit 2: not stopped. Exit 3: the guest was in use
# (last-use/<vm> changed), so it was left as it was; checked before the request and before the force.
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
done_() { echo "VM '$VM' stopped after $(( $(date +%s) - t0 ))s$1"; exit 0; }
wait_stopped() {   # up to $1 seconds
  local end=$(( $(date +%s) + $1 ))
  while [ "$(date +%s)" -lt "$end" ]; do [ "$(state)" = stopped ] && return 0; sleep 2; done
  [ "$(state)" = stopped ]
}
s=$(state)
case "$s" in
  stopped) echo "VM '$VM' is already stopped"; exit 0 ;;
  running|paused|stopping) ;;
  *) echo "VM '$VM' state unreadable" >&2; exit 2 ;;
esac
in_use && { echo "VM '$VM' was used; left as it was" >&2; exit 3; }
if [ "$s" = paused ]; then
  bounded 30 terminal-mac resume "$VM" > /dev/null
  end=$(( $(date +%s) + 30 ))
  until helper_up || [ "$(date +%s)" -ge "$end" ]; do sleep 1; done
  in_use && { echo "VM '$VM' was used; left running" >&2; exit 3; }
  s=$(state)
fi
if [ "$s" != stopping ]; then   # a stop already pending (a dialog left waiting) is not requested again
  bounded 30 terminal-mac stop "$VM" > /dev/null || { echo "stop request failed" >&2; exit 2; }
  sleep 2.5
fi
if [ "$(state)" = stopping ] && helper_up; then
  bounded 5 terminal-mac action "$VM" click 640 307 > /dev/null   # the shutdown dialog's default button
fi
wait_stopped 40 && done_ ""
in_use && { echo "VM '$VM' was used before the force; left $(state)" >&2; exit 3; }
bounded 30 terminal-mac stop "$VM" --force > /dev/null
wait_stopped 30 && done_ " (forced)"
echo "VM '$VM' still $(state); inspect with: terminal-mac action $VM screenshot" >&2
exit 2
