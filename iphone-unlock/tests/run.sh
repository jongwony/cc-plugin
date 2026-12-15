#!/bin/bash
# Runs the tests. Phone.swift and Secret.swift are left out of the build, so a test cannot reach an iPhone or the Keychain.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
xcrun swiftc -swift-version 5 -suppress-warnings -module-cache-path "$work/modules" -o "$work/tests" \
  "$here"/../scripts/src/{Unlock,Screen,Button}.swift "$here/main.swift"
"$work/tests" "$work"
