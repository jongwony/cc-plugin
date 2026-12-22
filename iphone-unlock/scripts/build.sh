#!/bin/bash
# Builds iphone-unlock against Xcode's private CoreDevice framework, signs it and installs it.
#   build.sh                     Apple Development signature, into ~/.local/bin
#   build.sh --out DIR           the same, into DIR
#   build.sh --adhoc --out DIR   no certificate, for trying `check`: cannot read the stored passcode
# With several Apple Development certificates, name one by its SHA-1 in IPHONE_UNLOCK_IDENTITY. Keep to the
# same one: the Keychain lets only a tool with the signature that stored the passcode read it.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
out="$HOME/.local/bin" adhoc="" given=""
while [ $# -gt 0 ]; do
  case "$1" in
    --adhoc) adhoc=1; shift ;;
    --out) out="${2:?--out needs a folder}"; given=1; shift 2 ;;
    *) sed -n '3,5p' "$0" >&2; exit 2 ;;
  esac
done

if [ -n "$adhoc" ]; then
  [ -n "$given" ] || { echo "build.sh: --adhoc needs --out, so that it never replaces the installed tool" >&2; exit 2; }
  identity="-"
elif [ -n "${IPHONE_UNLOCK_IDENTITY:-}" ]; then
  identity="$IPHONE_UNLOCK_IDENTITY"
else
  identity="$(security find-identity -v -p codesigning | awk '/"Apple Development: /{print $2}')"
  [ "$(printf '%s' "$identity" | grep -c .)" = 1 ] || {
    echo "build.sh: needs exactly one Apple Development certificate (Xcode → Settings → Accounts); with several, set IPHONE_UNLOCK_IDENTITY" >&2; exit 1; }
fi

private=/Library/Developer/PrivateFrameworks
nested="$private/CoreDevice.framework/Versions/A/Frameworks"
[ -e "$private/CoreDevice.framework" ] || { echo "build.sh: CoreDevice.framework not found; install Xcode and open it once" >&2; exit 1; }

version="$(plutil -extract version raw "$here/../.claude-plugin/plugin.json")" || { echo "build.sh: cannot read the plugin's version" >&2; exit 1; }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
printf 'let pluginVersion = "%s"\n' "$version" > "$work/Version.swift"
xcrun swiftc -O -swift-version 5 -target arm64-apple-macos14.0 -suppress-warnings \
  -module-cache-path "$work/modules" -I "$here/Interfaces" -F "$private" -F "$nested" -framework CoreDevice \
  -Xlinker -rpath -Xlinker "$private" -Xlinker -rpath -Xlinker "$nested" \
  -o "$work/iphone-unlock" "$here"/src/*.swift "$work/Version.swift"
codesign --force --options runtime --identifier io.github.jongwony.iphone-unlock --sign "$identity" "$work/iphone-unlock"
mkdir -p "$out"
mv -f "$work/iphone-unlock" "$out/iphone-unlock"
echo "$out/iphone-unlock"
