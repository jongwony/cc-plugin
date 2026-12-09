#!/usr/bin/env bash
# Usage: gate.sh <unit>...   (run from a plugin's Lean package directory)
# The Lean gate of a cc-plugin package: `lake build --wfail` of the units' modules (by name,
# not the package's default targets), then `lake exe gate <unit>...`
# (units as Main.lean states), then each unit's modules replayed through the toolchain's
# standalone kernel checker. Any step failing fails the gate. Needs elan (lean + lake).
# The first build in a package clones epistemic-protocols from GitHub (the `require` in
# scripts/lean-gate/lakefile.toml), so it needs network once per package. That require pins
# the revision; scripts/lean-gate/lake-manifest.json and each package's lake-manifest.json
# record it again, so a pin moves by editing scripts/lean-gate/lakefile.toml (a full commit
# SHA), running `lake update` there, then `lake update lean_gate` in each package. A malformed
# unit fails the gate first. Before building, the gate fails when the require is not a commit
# SHA or the require and the two manifests do not name one revision, and when the package
# holds a Lean source (outside .lake/ and .contract/) at a path that is not an audited Theorems
# or model module's own source. Those modules' libs set no srcDir, so each one's source is
# ./<module path>.lean from the package root; a contract module's source is only under
# .contract/, so no path outside it counts as one.
set -euo pipefail
[ "$#" -gt 0 ] || { echo "gate.sh: no unit named" >&2; exit 2; }

here="$(cd "$(dirname "$0")" && pwd)"

mods=()
sources=()
for unit in "$@"; do
  # The fields Main.lean's GateUnit.parse accepts: exactly four for contract, two for model,
  # none empty (`read -a` drops a trailing empty field, so a trailing `:` is refused apart).
  IFS=: read -ra f <<<"$unit"
  ok=true
  case "${f[0]:-}:${#f[@]}" in
    contract:4|model:2) ;;
    *) ok=false ;;
  esac
  [[ "$unit" != *: ]] || ok=false
  for x in "${f[@]+"${f[@]}"}"; do [ -n "$x" ] || ok=false; done
  $ok || { echo "gate.sh: unit '$unit' is not contract:NS:CONTRACT:THEOREMS or model:MODULE" >&2; exit 2; }
  case "${f[0]}" in
    contract) mods+=("${f[2]}" "${f[3]}"); sources+=("./${f[3]//.//}.lean") ;;
    model) mods+=("${f[1]}"); sources+=("./${f[1]//.//}.lean") ;;
  esac
done

ep_rev() { # <lake-manifest.json>: the rev of its epistemic-protocols entry, or nothing
  [ -r "$1" ] || return 0
  awk 'BEGIN { RS = "}" } /"name": *"«epistemic-protocols»"/ {
    if (match($0, /"rev": *"[0-9a-f]+"/)) { s = substr($0, RSTART, RLENGTH); sub(/.*"rev": *"/, "", s); sub(/"$/, "", s); print s; exit }
  }' "$1"
}
required_rev() { # <lakefile.toml>: the rev of its epistemic-protocols [[require]] table, read
  # whatever the order of the table's keys, or nothing
  [ -r "$1" ] || return 0
  awk 'function value(line) { sub(/^[^=]*=[[:space:]]*"/, "", line); sub(/".*/, "", line); return line }
    function flush() { if (name == "epistemic-protocols" && rev != "" && !found) { print rev; found = 1 } name = ""; rev = "" }
    /^[[:space:]]*\[/ { flush(); next }
    /^[[:space:]]*name[[:space:]]*=/ { name = value($0); next }
    /^[[:space:]]*rev[[:space:]]*=/ { rev = value($0); next }
    END { flush() }' "$1"
}
required="$(required_rev "$here/lakefile.toml")"
pinned="$(ep_rev "$here/lake-manifest.json")"
used="$(ep_rev "$PWD/lake-manifest.json")"
if [ -n "$required" ] && ! [[ "$required" =~ ^[0-9a-f]{40}$ ]]; then
  echo "gate.sh: scripts/lean-gate/lakefile.toml requires epistemic-protocols at '$required' — the pin is a full 40-hex commit SHA, not a tag or a branch" >&2
  exit 1
fi
if [ -z "$required" ] || [ -z "$pinned" ] || [ "$required" != "$pinned" ]; then
  echo "gate.sh: scripts/lean-gate/lakefile.toml requires epistemic-protocols ${required:-<unreadable>}, but its lake-manifest.json records ${pinned:-<unreadable>} — run \`lake update\` in $here, then \`lake update lean_gate\` in each package" >&2
  exit 1
fi
if [ -z "$used" ] || [ "$pinned" != "$used" ]; then
  echo "gate.sh: this package builds the audit at epistemic-protocols ${used:-<unreadable>}, but scripts/lean-gate pins ${pinned:-<unreadable>} — run \`lake update lean_gate\` in $PWD" >&2
  exit 1
fi

stray=()
while IFS= read -r src; do
  covered=false
  for s in "${sources[@]}"; do
    if [ "$s" = "$src" ]; then covered=true; break; fi
  done
  $covered || stray+=("$src")
done < <(find . -name '*.lean' -not -path './.lake/*' -not -path './.contract/*' | sort)
if [ "${#stray[@]}" -gt 0 ]; then
  echo "gate.sh: Lean sources the gate does not audit: ${stray[*]} — make each a unit's module, or remove it" >&2
  exit 1
fi

lake build --wfail "${mods[@]}"
lake exe gate "$@"
for m in "${mods[@]}"; do
  lake env leanchecker "$m" </dev/null || { echo "gate.sh: the kernel replay rejected $m" >&2; exit 1; }
  echo "REPLAY $m: ok"
done
