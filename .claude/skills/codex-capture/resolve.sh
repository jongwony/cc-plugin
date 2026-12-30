#!/bin/sh
# Print the root of the newest complete Codex Capture install.
# Contract: stdout is one absolute directory holding skills/ and
# skills/cirro-setup/scripts/cirro.sh; exit 1 with a message when none exists.
# Reads only; never writes under the Codex home.
set -eu

codex_home=${CODEX_HOME:-$HOME/.codex}
cache="$codex_home/plugins/cache"

candidates() {
  for dir in "$cache"/*/capture/*/; do
    [ -d "$dir" ] || continue
    dir=${dir%/}
    ver=${dir##*/}
    case "$ver" in
      *[!0-9.]* | .* | *. | *..* | '') continue ;;
    esac
    [ -f "$dir/skills/cirro-setup/scripts/cirro.sh" ] || continue
    printf '%s\t%s\n' "$ver" "$dir"
  done
}

best=$(candidates \
  | awk -F'\t' '{ n = split($1, p, "."); k = ""; for (i = 1; i <= 6; i++) k = k sprintf("%010d", (i <= n) ? p[i] : 0); print k "\t" $2 }' \
  | LC_ALL=C sort | tail -n 1 | cut -f 2-)

if [ -z "$best" ]; then
  echo "No complete Codex Capture install under $cache/*/capture/<version>/. Install the Capture plugin in Codex." >&2
  exit 1
fi
CDPATH='' cd -- "$best" && pwd -P
