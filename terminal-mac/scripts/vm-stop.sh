#!/bin/bash
# Exit 0: stopped. Exit 2: not stopped (a guest this run resumed is paused again; a guarded call
# leaves a pending stop to its owner). Exit 3: last-use/<vm> changed while this ran, so the remaining
# steps were skipped; its message carries [none], [pending] (the stop stays pending, dialog up) or
# [under-way] (the shutdown may go on). At most about 285 s. A guest that reads running again after
# a successful request (the guest refused the shutdown) is not forced.
# Usage: vm-stop.sh <vm> [--if-unchanged <mtime>]   (mtime: the epoch seconds the caller judged idle)
set -u
export PATH="$PATH:$HOME/.local/bin"
usage() { echo "usage: vm-stop.sh <vm> [--if-unchanged <mtime>]" >&2; exit 64; }
VM="${1:-}"; case "$VM" in ""|-*) usage ;; esac; shift
STAMP="${TERMINAL_MAC_HOME:-$HOME/Library/Application Support/terminal-mac}/last-use/$VM"
fmt=%Fm   # fractional seconds, unless the caller's mark is whole seconds
case $# in
  0) ;;
  2) [ "$1" = --if-unchanged ] || usage; fmt=%m ;;
  *) usage ;;
esac
mtime() { stat -f "$fmt" "$STAMP" 2>/dev/null || echo none; }
if [ "$fmt" = %m ]; then m0="$2"; else m0=$(mtime); fi
t0=$(date +%s); deadline=$(( t0 + 245 ))   # steps; a recovery pause after it takes at most 40 s more
bounded() {   # a call capped by its own limit and by the time left before the deadline
  local lim=$1 rem=$(( deadline - $(date +%s) )); shift
  [ "$rem" -lt "$lim" ] && lim=$rem; [ "$lim" -gt 0 ] || return 124
  perl -e 'alarm shift; exec @ARGV or exit 127' "$lim" "$@"
}
state() { bounded 5 terminal-mac status "$VM" 2>/dev/null | plutil -extract state raw -o - - 2>/dev/null; }
state3() { local s i; for i in 1 2 3; do s=$(state); [ -n "$s" ] && break; done; echo "$s"; }
helper_up() { bounded 5 terminal-mac action "$VM" status 2>/dev/null | grep -q '"accessibility" *: *"true"'; }
default_display() {   # the dialog's position below assumes the default 1280x800 display
  local ls i=0 n
  ls=$(bounded 5 terminal-mac ls 2>/dev/null) || return 1
  while :; do
    n=$(printf '%s' "$ls" | plutil -extract "$i.name" raw -o - - 2>/dev/null) || return 1
    i=$((i + 1))
    i0=$((i - 1))
    [ "$n" = "$VM" ] || continue
    [ "$(printf '%s' "$ls" | plutil -extract "$i0.width" raw -o - - 2>/dev/null)" = 1280 ] &&
      [ "$(printf '%s' "$ls" | plutil -extract "$i0.height" raw -o - - 2>/dev/null)" = 800 ]
    return
  done
}
in_use() { [ "$(mtime)" != "$m0" ]; }
phase="[none] before the stop request"
used() { echo "VM '$VM' was used $phase; not stopped (state: $(state))" >&2; exit 3; }
was_paused=0
fail() {   # exit 2, pausing again a guest this run resumed and left running, unless it is in use
  deadline=$(( $(date +%s) + 40 ))
  in_use && used
  if [ "$was_paused" = 1 ] && [ "$(state)" = running ]; then
    in_use && used
    bounded 30 terminal-mac pause "$VM" > /dev/null
  fi
  echo "$1" >&2; exit 2
}
done_() { echo "VM '$VM' stopped after $(( $(date +%s) - t0 ))s$1"; exit 0; }
wait_stopped() {   # up to $1 seconds
  local end=$(( $(date +%s) + $1 ))
  [ "$end" -gt "$deadline" ] && end=$deadline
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
if [ "$s" = stopping ]; then
  [ "$fmt" = %m ] && { echo "VM '$VM' has a stop pending; a guarded call leaves it to its owner" >&2; exit 2; }
  phase="[pending] while its stop was pending (dialog up, or the shutdown under way)"
fi
in_use && used
if [ "$s" = paused ]; then
  was_paused=1
  bounded 30 terminal-mac resume "$VM" > /dev/null
  end=$(( $(date +%s) + 30 ))
  until helper_up || [ "$(date +%s)" -ge "$end" ]; do sleep 1; done
  s=$(state)
fi
requested=0; request_failed=0
if [ "$s" != stopping ]; then   # a stop already pending is not requested again, nor clicked
  in_use && used
  if bounded 30 terminal-mac stop "$VM" > /dev/null; then
    requested=1; phase="[pending] after the stop request, which stays pending with its dialog up"
  else
    request_failed=1; phase="[none] after a stop request that failed"
  fi
  sleep 2.5
fi
if [ "$requested" = 1 ] && [ "$(state)" = stopping ] && helper_up && default_display; then
  in_use && used
  bounded 5 terminal-mac action "$VM" click 640 307 > /dev/null &&   # the shutdown dialog's default button
    phase="[under-way] after its shutdown dialog was clicked; the shutdown may go on"
fi
wait_stopped 40 && done_ ""
s2=$(state3)
case "$s2" in
  stopped) done_ "" ;;
  stopping) ;;
  running) [ "$request_failed" = 1 ] || fail "VM '$VM' is running again; not forced" ;;
  *) fail "VM '$VM' is ${s2:-unreadable}; not forced" ;;
esac
in_use && used
bounded 30 terminal-mac stop "$VM" --force > /dev/null
wait_stopped 30 && done_ " (forced)"
s3=$(state3); [ "$s3" = stopped ] && done_ " (forced)"
fail "VM '$VM' still ${s3:-unreadable}; inspect with: terminal-mac action $VM screenshot"
