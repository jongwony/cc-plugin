#!/bin/bash
# Shuts a terminal-mac guest down without a person: stop request, a click on the guest's shutdown
# dialog (its default button at the centre of the 1280x800 display; Return does not reach the dialog
# when it comes up without focus), then `stop --force` if the guest has not stopped within 40 s.
# Every call and wait is bounded: worst case 253 s.
# Exit 0: stopped, or already stopped. Exit 2: not stopped. Exit 3: the guest was used while this
# ran (last-use/<vm> changed), so the remaining shutdown steps were skipped; checked before the
# request, before the click and before the force. After the request that can leave the stop
# pending, its dialog up and the state "stopping"; vm-up.sh and a later vm-stop.sh finish it. exchange/ is not a use signal here: every `terminal-mac action`, this
# script's own probes included, changes it.
# Usage: vm-stop.sh <vm> [--if-unchanged <mtime>]
#   --if-unchanged: the last-use/<vm> mtime (epoch seconds) the caller judged idle.
set -u
export PATH="$PATH:$HOME/.local/bin"
usage() { echo "usage: vm-stop.sh <vm> [--if-unchanged <mtime>]" >&2; exit 64; }
VM="${1:-}"; case "$VM" in ""|-*) usage ;; esac; shift
HOME_DIR="${TERMINAL_MAC_HOME:-$HOME/Library/Application Support/terminal-mac}"
STAMP="$HOME_DIR/last-use/$VM"
mtime() { stat -f %m "$1" 2>/dev/null || echo none; }
m0=$(mtime "$STAMP")
case $# in
  0) ;;
  2) [ "$1" = --if-unchanged ] || usage; m0="$2" ;;
  *) usage ;;
esac
t0=$(date +%s)
bounded() { perl -e 'alarm shift; exec @ARGV or exit 127' "$@"; }
state() { bounded 5 terminal-mac status "$VM" 2>/dev/null | plutil -extract state raw -o - - 2>/dev/null; }
helper_up() { bounded 5 terminal-mac action "$VM" status 2>/dev/null | grep -q '"accessibility" *: *"true"'; }
in_use() { [ "$(mtime "$STAMP")" != "$m0" ]; }
used() { echo "VM '$VM' was used; not stopped (state: $(state))" >&2; exit 3; }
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
  "") echo "VM '$VM' state unreadable" >&2; exit 2 ;;
  *) echo "VM '$VM' is $s; not stopped" >&2; exit 2 ;;
esac
in_use && used
if [ "$s" = paused ]; then
  bounded 30 terminal-mac resume "$VM" > /dev/null
  end=$(( $(date +%s) + 30 ))
  until helper_up || [ "$(date +%s)" -ge "$end" ]; do sleep 1; done
  in_use && used
  s=$(state)
fi
if [ "$s" != stopping ]; then   # a stop already pending (its dialog still up) is not requested again
  in_use && used
  bounded 30 terminal-mac stop "$VM" > /dev/null || echo "[vm-stop] stop request failed; going on to the force" >&2
  sleep 2.5
fi
if [ "$(state)" = stopping ] && helper_up; then
  in_use && used
  bounded 5 terminal-mac action "$VM" click 640 307 > /dev/null   # the shutdown dialog's default button
fi
wait_stopped 40 && done_ ""
in_use && used
bounded 30 terminal-mac stop "$VM" --force > /dev/null
wait_stopped 30 && done_ " (forced)"
echo "VM '$VM' still $(state); inspect with: terminal-mac action $VM screenshot" >&2
exit 2
