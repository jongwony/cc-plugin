#!/usr/bin/env bash
# Offline checks: syntax of both modules, the driver against a fake Muse window,
# the usage errors, and accepted texts, which stop at the stubbed ocu. Nothing
# here talks to Muse.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
muse="$root/scripts/muse"

# A stub ocu first on PATH: a regression that accepts a bad argument stops at
# preflight (exit 9) instead of reaching Muse with the test text.
stub="$(mktemp -d)"
trap 'rm -rf "$stub"' EXIT
printf '#!/bin/sh\nexit 1\n' > "$stub/ocu"
chmod +x "$stub/ocu"
export PATH="$stub:$PATH"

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
