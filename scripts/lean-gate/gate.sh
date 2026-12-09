#!/usr/bin/env bash
# Usage: gate.sh <unit>...   (run from a plugin's Lean package directory)
# The Lean gate of a cc-plugin package: `lake build --wfail`, then `lake exe gate <unit>...`
# (units as Main.lean states), then each unit's modules replayed through the toolchain's
# standalone kernel checker. Any step failing fails the gate. Needs elan (lean + lake).
# The first build in a package clones epistemic-protocols from GitHub (the `require` in
# scripts/lean-gate/lakefile.toml), so it needs network once per package. That require pins
# the revision; scripts/lean-gate/lake-manifest.json and each package's lake-manifest.json
# record it again, so a pin moves by editing scripts/lean-gate/lakefile.toml, running
# `lake update` there, then `lake update lean_gate` in each package. Before building, the gate
# fails when the require and the two manifests do not name one revision, and when the package
# holds a Lean source (outside .lake/ and .contract/) that is not one of the units' modules.
set -euo pipefail
[ "$#" -gt 0 ] || { echo "gate.sh: no unit named" >&2; exit 2; }

here="$(cd "$(dirname "$0")" && pwd)"

mods=()
for unit in "$@"; do
  IFS=: read -r kind a b c <<<"$unit"
  case "$kind" in
    contract) mods+=("$b" "$c") ;;
    model) mods+=("$a") ;;
    *) echo "gate.sh: unit '$unit' is not contract: or model:" >&2; exit 2 ;;
  esac
done

ep_rev() { # <lake-manifest.json>: the rev of its epistemic-protocols entry, or nothing
  [ -r "$1" ] || return 0
  awk 'BEGIN { RS = "}" } /"name": *"«epistemic-protocols»"/ {
    if (match($0, /"rev": *"[0-9a-f]+"/)) { s = substr($0, RSTART, RLENGTH); sub(/.*"rev": *"/, "", s); sub(/"$/, "", s); print s; exit }
  }' "$1"
}
required_rev() { # <lakefile.toml>: the rev of its epistemic-protocols [[require]], or nothing
  [ -r "$1" ] || return 0
  awk '/^\[/ { ep = 0; next }
    /^name *= *"epistemic-protocols"/ { ep = 1; next }
    ep && /^rev *= *"[0-9a-f]+"/ { s = $0; sub(/^rev *= *"/, "", s); sub(/".*/, "", s); print s; exit }' "$1"
}
required="$(required_rev "$here/lakefile.toml")"
pinned="$(ep_rev "$here/lake-manifest.json")"
used="$(ep_rev "$PWD/lake-manifest.json")"
if [ -z "$required" ] || [ -z "$pinned" ] || [ "$required" != "$pinned" ]; then
  echo "gate.sh: scripts/lean-gate/lakefile.toml requires epistemic-protocols ${required:-<unreadable>}, but its lake-manifest.json records ${pinned:-<unreadable>} — run \`lake update\` in $here, then \`lake update lean_gate\` in each package" >&2
  exit 1
fi
if [ -z "$used" ] || [ "$pinned" != "$used" ]; then
  echo "gate.sh: this package builds the audit at epistemic-protocols ${used:-<unreadable>}, but scripts/lean-gate pins ${pinned:-<unreadable>} — run \`lake update lean_gate\` in $PWD" >&2
  exit 1
fi

stray=()
while IFS= read -r f; do
  m="${f#./}"; m="${m%.lean}"; m="${m//\//.}"
  covered=false
  for a in "${mods[@]}"; do
    if [ "$a" = "$m" ]; then covered=true; break; fi
  done
  $covered || stray+=("$f")
done < <(find . -name '*.lean' -not -path './.lake/*' -not -path './.contract/*' | sort)
if [ "${#stray[@]}" -gt 0 ]; then
  echo "gate.sh: Lean sources the gate does not audit: ${stray[*]} — make each a unit's module, or remove it" >&2
  exit 1
fi

lake build --wfail
lake exe gate "$@"
for m in "${mods[@]}"; do
  lake env leanchecker "$m" </dev/null || { echo "gate.sh: the kernel replay rejected $m" >&2; exit 1; }
  echo "REPLAY $m: ok"
done
