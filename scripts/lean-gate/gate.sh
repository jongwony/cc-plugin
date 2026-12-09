#!/usr/bin/env bash
# Usage: gate.sh <unit>...   (run from a plugin's Lean package directory)
# The Lean gate of a cc-plugin package: the gate executable built, before any of the
# package's modules; then `lake build --wfail` of the
# units' modules (by name, not the package's default targets), then `lake exe lean_gate/gate <unit>...`
# (units as Main.lean states), then each unit's modules replayed through the toolchain's
# standalone kernel checker. Any step failing fails the gate. Needs elan (lean + lake).
# The gate stops mistakes and shortcuts: `sorry`, an axiom outside the block's documented
# judgments, a forgery that bypasses the kernel, a broken block. It assumes an untampered run
# environment: a source's own code — what it runs while Lean builds it, and what it runs while
# the gate imports it to audit it (an `initialize` runs then) — could forge the verdict, and is
# outside what the gate checks (as Anneal's threat model places it); CI runs each package in a
# fresh runner.
# The first build in a package clones epistemic-protocols from GitHub (the `require` in
# scripts/lean-gate/lakefile.toml), so it needs network once per package. That require pins
# the revision; scripts/lean-gate/lake-manifest.json and each package's lake-manifest.json
# record it again, so a pin moves by editing scripts/lean-gate/lakefile.toml (one line
# `rev = "<40-hex commit SHA>"` in the epistemic-protocols [[require]] table, the only form
# accepted), running `lake update` there, then `lake update lean_gate` in each package. A
# malformed unit fails the gate first. Before building, the gate fails when the require is
# not in that form or the require and the two manifests do not name one revision, and when the package
# holds a Lean source (outside .lake/, and outside .contract/ when a unit is a contract) at a
# path that is not an audited Theorems or model module's own source, and when the package
# (outside .lake/) holds any symlink, a Lean file or a directory Lake would read through. Those modules' libs set no srcDir, so each one's source is ./<module path>.lean
# from the package root; a contract module's source is only under .contract/, which extract.sh
# generates afresh, so no path outside it counts as one.
set -euo pipefail
[ "$#" -gt 0 ] || { echo "gate.sh: no unit named" >&2; exit 2; }

here="$(cd "$(dirname "$0")" && pwd)"

mods=()
sources=()
has_contract=false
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
    contract) mods+=("${f[2]}" "${f[3]}"); sources+=("./${f[3]//.//}.lean"); has_contract=true ;;
    model) mods+=("${f[1]}"); sources+=("./${f[1]//.//}.lean") ;;
  esac
done

ep_rev() { # <lake-manifest.json>: the rev of its epistemic-protocols entry, or nothing
  [ -r "$1" ] || return 0
  awk 'BEGIN { RS = "}" } /"name": *"«epistemic-protocols»"/ {
    if (match($0, /"rev": *"[0-9a-f]+"/)) { s = substr($0, RSTART, RLENGTH); sub(/.*"rev": *"/, "", s); sub(/"$/, "", s); print s; exit }
  }' "$1"
}
# The pin's one accepted form: in the one table of scripts/lean-gate/lakefile.toml holding the
# line `name = "epistemic-protocols"`, whose header is exactly `[[require]]`, exactly one rev
# line, and it reads `rev = "<40-hex commit SHA>"`. Any other spelling fails, naming that form.
pin_form='one line `rev = "<40-hex commit SHA>"` inside the [[require]] table holding `name = "epistemic-protocols"`'
required_rev() { # <lakefile.toml>: that line's SHA, or nothing when the file is not in the form
  [ -r "$1" ] || return 0
  local t=0 ep=() revs=() headers=("") line
  while IFS= read -r line || [ -n "$line" ]; do
    if [[ "$line" =~ ^[[:space:]]*\[ ]]; then t=$((t + 1)); headers+=("$line"); continue; fi
    [ "$line" = 'name = "epistemic-protocols"' ] && ep+=("$t")
    if [[ "$line" =~ ^[[:space:]]*rev[[:space:]]*= ]]; then revs+=("$t	$line"); fi
  done < "$1"
  [ "${#ep[@]}" -eq 1 ] && [ "${headers[${ep[0]}]}" = '[[require]]' ] || return 0
  local mine=() r
  for r in "${revs[@]+"${revs[@]}"}"; do
    [ "${r%%	*}" = "${ep[0]}" ] && mine+=("${r#*	}")
  done
  [ "${#mine[@]}" -eq 1 ] && [[ "${mine[0]}" =~ ^rev\ =\ \"([0-9a-f]{40})\"$ ]] || return 0
  echo "${BASH_REMATCH[1]}"
}
required="$(required_rev "$here/lakefile.toml")"
pinned="$(ep_rev "$here/lake-manifest.json")"
used="$(ep_rev "$PWD/lake-manifest.json")"
if [ -z "$required" ]; then
  echo "gate.sh: scripts/lean-gate/lakefile.toml does not pin epistemic-protocols in the accepted form — $pin_form" >&2
  exit 1
fi
if [ -z "$pinned" ] || [ "$required" != "$pinned" ]; then
  echo "gate.sh: scripts/lean-gate/lakefile.toml requires epistemic-protocols ${required:-<unreadable>}, but its lake-manifest.json records ${pinned:-<unreadable>} — run \`lake update\` in $here, then \`lake update lean_gate\` in each package" >&2
  exit 1
fi
if [ -z "$used" ] || [ "$pinned" != "$used" ]; then
  echo "gate.sh: this package builds the audit at epistemic-protocols ${used:-<unreadable>}, but scripts/lean-gate pins ${pinned:-<unreadable>} — run \`lake update lean_gate\` in $PWD" >&2
  exit 1
fi

inventory="$(mktemp)"
trap 'rm -f "$inventory"' EXIT
skip=(-not -path './.lake/*')
$has_contract && skip+=(-not -path './.contract/*')
find . -name '*.lean' "${skip[@]}" > "$inventory" \
  || { echo "gate.sh: could not list the package's Lean sources (find failed)" >&2; exit 1; }
sort -o "$inventory" "$inventory"
links="$(find . -type l -not -path './.lake/*')" \
  || { echo "gate.sh: could not list the package's symlinks (find failed)" >&2; exit 1; }
if [ -n "$links" ]; then
  echo "gate.sh: symlinks in the package: $(echo $links) — the gate reads a package's own files only" >&2
  exit 1
fi
stray=()
while IFS= read -r src; do
  covered=false
  for s in "${sources[@]}"; do
    if [ "$s" = "$src" ]; then covered=true; break; fi
  done
  $covered || stray+=("$src")
done < "$inventory"
if [ "${#stray[@]}" -gt 0 ]; then
  echo "gate.sh: Lean sources the gate does not audit: ${stray[*]} — make each a unit's module, or remove it" >&2
  exit 1
fi

lake build --wfail lean_gate/gate
lake build --wfail "${mods[@]}"
lake exe lean_gate/gate "$@"
for m in "${mods[@]}"; do
  lake env leanchecker "$m" </dev/null || { echo "gate.sh: the kernel replay rejected $m" >&2; exit 1; }
  echo "REPLAY $m: ok"
done
