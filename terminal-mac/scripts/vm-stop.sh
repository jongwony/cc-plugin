#!/bin/bash
# Shuts a terminal-mac guest down without a person: stop request; a click on the shutdown dialog's
# default button, only on a 1280x800 guest and only for a dialog this run raised; then
# `stop --force` if the guest has not stopped within 40 s. Worst case 275 s.
# Exit 0: stopped. Exit 2: not stopped. Exit 3: last-use/<vm> changed while this ran, so the
# remaining steps were skipped; after the request that leaves the stop pending (state "stopping").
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
t0=$(date +%s)
bounded() { perl -e 'alarm shift; exec @ARGV or exit 127' "$@"; }
state() { bounded 5 terminal-mac status "$VM" 2>/dev/null | plutil -extract state raw -o - - 2>/dev/null; }
state3() { local s i; for i in 1 2 3; do s=$(state); [ -n "$s" ] && break; done; echo "$s"; }
helper_up() { bounded 5 terminal-mac action "$VM" status 2>/dev/null | grep -q '"accessibility" *: *"true"'; }
default_display() {
  local ls i n
  ls=$(bounded 5 terminal-mac ls 2>/dev/null) || return 1
  for i in 0 1 2 3 4 5 6 7; do
    n=$(printf '%s' "$ls" | plutil -extract "$i.name" raw -o - - 2>/dev/null) || return 1
    [ "$n" = "$VM" ] || continue
    [ "$(printf '%s' "$ls" | plutil -extract "$i.width" raw -o - - 2>/dev/null)" = 1280 ] &&
      [ "$(printf '%s' "$ls" | plutil -extract "$i.height" raw -o - - 2>/dev/null)" = 800 ]
    return
  done
  return 1
}
in_use() { [ "$(mtime)" != "$m0" ]; }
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
  s=$(state)
fi
requested=0; request_failed=0
if [ "$s" != stopping ]; then   # a stop already pending is not requested again, nor clicked
  in_use && used
  if bounded 30 terminal-mac stop "$VM" > /dev/null; then requested=1; else request_failed=1; fi
  sleep 2.5
fi
if [ "$requested" = 1 ] && [ "$(state)" = stopping ] && helper_up && default_display; then
  in_use && used
  bounded 5 terminal-mac action "$VM" click 640 307 > /dev/null   # the shutdown dialog's default button
fi
wait_stopped 40 && done_ ""
s2=$(state3)
case "$s2" in
  stopping) ;;
  running) [ "$request_failed" = 1 ] || { echo "VM '$VM' is running again; not forced" >&2; exit 2; } ;;
  *) echo "VM '$VM' is ${s2:-unreadable}; not forced" >&2; exit 2 ;;
esac
in_use && used
bounded 30 terminal-mac stop "$VM" --force > /dev/null
wait_stopped 30 && done_ " (forced)"
echo "VM '$VM' still $(state); inspect with: terminal-mac action $VM screenshot" >&2
exit 2
