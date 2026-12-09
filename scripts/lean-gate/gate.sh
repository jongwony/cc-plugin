#!/usr/bin/env bash
# Usage: gate.sh <unit>...   (run from a plugin's Lean package directory)
# The Lean gate of a cc-plugin package: `lake build --wfail`, then `lake exe gate <unit>...`
# (units as Main.lean states), then each unit's modules replayed through the toolchain's
# standalone kernel checker. Any step failing fails the gate. Needs elan (lean + lake).
# The first build in a package clones epistemic-protocols from GitHub (the `require` in
# scripts/lean-gate/lakefile.toml), so it needs network once per package. That require pins
# the revision; each package's lake-manifest.json records it again, so a pin moves by editing
# scripts/lean-gate/lakefile.toml, running `lake update` there, then `lake update lean_gate`
# in each package. Before building, the gate fails when the two manifests disagree.
set -euo pipefail
[ "$#" -gt 0 ] || { echo "gate.sh: no unit named" >&2; exit 2; }

here="$(cd "$(dirname "$0")" && pwd)"

ep_rev() { # <lake-manifest.json>: the rev of its epistemic-protocols entry, or nothing
  [ -r "$1" ] || return 0
  awk 'BEGIN { RS = "}" } /"name": *"«epistemic-protocols»"/ {
    if (match($0, /"rev": *"[0-9a-f]+"/)) { s = substr($0, RSTART, RLENGTH); sub(/.*"rev": *"/, "", s); sub(/"$/, "", s); print s; exit }
  }' "$1"
}
pinned="$(ep_rev "$here/lake-manifest.json")"
used="$(ep_rev "$PWD/lake-manifest.json")"
if [ -z "$pinned" ] || [ -z "$used" ] || [ "$pinned" != "$used" ]; then
  echo "gate.sh: this package builds the audit at epistemic-protocols ${used:-<unreadable>}, but scripts/lean-gate pins ${pinned:-<unreadable>} — run \`lake update lean_gate\` in $PWD" >&2
  exit 1
fi

mods=()
for unit in "$@"; do
  IFS=: read -r kind a b c <<<"$unit"
  case "$kind" in
    contract) mods+=("$b" "$c") ;;
    block|model) mods+=("$a") ;;
    *) echo "gate.sh: unit '$unit' is not contract:, block: or model:" >&2; exit 2 ;;
  esac
done

lake build --wfail
lake exe gate "$@"
for m in "${mods[@]}"; do
  lake env leanchecker "$m" </dev/null || { echo "gate.sh: the kernel replay rejected $m" >&2; exit 1; }
  echo "REPLAY $m: ok"
done
