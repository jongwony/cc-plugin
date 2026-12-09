#!/usr/bin/env bash
# Usage: gate.sh <unit>...   (run from a plugin's Lean package directory)
# The Lean gate of a cc-plugin package: `lake build --wfail`, then `lake exe gate <unit>...`
# (units as Main.lean states), then each unit's modules replayed through the toolchain's
# standalone kernel checker. Any step failing fails the gate. Needs elan (lean + lake).
set -euo pipefail
[ "$#" -gt 0 ] || { echo "gate.sh: no unit named" >&2; exit 2; }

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
