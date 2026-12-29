#!/usr/bin/env bash
# Offline checks: syntax of both modules, the driver against a fake Muse window,
# the usage errors, accepted texts, which stop at the stubbed ocu, the lowest ocu
# version, the lock state read again after the wake, and the retry. Nothing here
# talks to Muse.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
muse="$root/scripts/muse"

# A stub ocu first on PATH, which answers --version and fails the rest: a regression that accepts a bad argument stops at
# preflight (exit 9) instead of reaching Muse with the test text.
stub="$(mktemp -d)"
trap 'rm -rf "$stub"' EXIT
printf '#!/bin/sh\n[ "$1" = --version ] || exit 1\necho "$STUB_OCU_VERSION"\nexit "$STUB_OCU_CODE"\n' > "$stub/ocu"
chmod +x "$stub/ocu"
export PATH="$stub:$PATH" STUB_OCU_VERSION=1.1.5 STUB_OCU_CODE=0

echo "== syntax"
node --check "$root/scripts/cli.mjs"
node --check "$root/scripts/driver.mjs"
echo "ok"

echo "== driver against a fake window"
node --test --test-reporter=dot "$root/scripts/driver.test.mjs"
echo "ok"

echo "== usage exits (2) before preflight"
expect2() {
  set +e
  "$@" >/dev/null; rc=$?
  set -e
  [ "$rc" -eq 2 ] || { echo "expected exit 2 for: ${*:2}, got $rc" >&2; exit 1; }
}
expect2 "$muse"
expect2 "$muse" nope
expect2 "$muse" send
expect2 "$muse" send --text "   "
expect2 "$muse" send --text hi --bogus x
expect2 "$muse" send --text hi --wait 999
expect2 "$muse" send --text-file /nonexistent/file
expect2 "$muse" check --text hi
expect2 "$muse" check --wait 5
expect2 "$muse" send --text "$(head -c 4001 /dev/zero | tr '\0' a)"
expect2 "$muse" send --text hi --wait 241
expect2 "$muse" send --text hi --text-file /dev/null
expect2 "$muse" send --text "$(printf 'a\tb')"
expect2 "$muse" send --text '/status hello'
expect2 "$muse" send --text "$(printf '\n /tmp/a')"
big="$stub/big.txt"; head -c 70000 /dev/zero | tr '\0' a > "$big"
expect2 "$muse" send --text-file "$big"
"$muse" --help | head -1
echo "ok"

echo "== accepted texts stop at the stubbed ocu (9)"
expect9() {
  set +e
  "$@" >/dev/null; rc=$?
  set -e
  [ "$rc" -eq 9 ] || { echo "expected exit 9 (stub ocu) for: ${*:2}, got $rc" >&2; exit 1; }
}
expect9 "$muse" send --text 'see /tmp/a or https://example.com/b'
expect9 "$muse" send --text "$(printf 'first line\n/status')"
expect9 "$muse" send --text "$(head -c 4000 /dev/zero | tr '\0' a)" --wait 240
echo "ok"

echo "== ocu below 1.1.5 is refused, later versions pass on to the lock check"
expect_reason() {
  (STUB_OCU_VERSION="$1" STUB_OCU_CODE="${3:-0}" "$muse" check || true) | grep -qF "$2" || { echo "ocu $1: expected a reason with: $2" >&2; exit 1; }
}
expect_reason 1.1.4 "ocu 1.1.5 or later is needed, found 1.1.4"
expect_reason 1.1.5 "found no readable version" 1
for v in 1.1.5 1.1.10 1.10.0 2.0.0; do expect_reason "$v" "locked-use status gave no JSON"; done
echo "ok"

echo "== a Mac unlocked while its display wakes is reported unlocked, and a missed unlock is run once more"
wake="$(mktemp -d)"
trap 'rm -rf "$stub" "$wake"' EXIT
cat > "$wake/ocu" <<'STUB'
#!/bin/sh
case "$1" in
  --version) echo 1.1.5 ;;
  locked-use)
    if [ -e "$0.read" ]; then state=unlocked; else state=locked; : > "$0.read"; fi
    echo "{\"available\":true,\"session\":{\"state\":\"$state\"}}" ;;
  js) echo run >> "$0.runs"; echo "Locked Use could not observe a protected GUI session becoming unlocked." >&2; exit 1 ;;
  *) exit 1 ;;
esac
STUB
printf '#!/bin/sh\nexit 0\n' > "$wake/caffeinate"
printf '#!/bin/sh\necho stub\n' > "$wake/lsappinfo"
chmod +x "$wake"/*
(PATH="$wake:$PATH" "$muse" check || true) | grep -qF '"lock_state":"unlocked"' || { echo "expected lock_state unlocked from the second reading" >&2; exit 1; }
[ "$(wc -l < "$wake/ocu.runs")" -eq 2 ] || { echo "expected one retry after a missed unlock" >&2; exit 1; }
echo "ok"
