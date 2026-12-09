#!/usr/bin/env bash
# Generate one contract module per skills/*/SKILL.md Lean block, named after the
# block's first `namespace` NS, then run the Lean gate (scripts/lean-gate/gate.sh)
# over each as a contract with its guarantees in NS/Theorems.lean. A block with no
# Theorems module, or a Theorems module with no block, fails this script.
# The SKILL.md blocks are the one source; .contract/ is generated and gitignored.
# Needs elan (lean + lake), pinned by lean-toolchain.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
rm -rf "$here/.contract"
mkdir -p "$here/.contract/SkillContract"
units=()
seen=" "
for skill in "$here"/../skills/*/SKILL.md; do
  [ -e "$skill" ] || continue
  grep -q '^```lean$' "$skill" || continue
  block="$(awk '/^```lean$/{on=1; next} on && /^```$/{exit} on{print}' "$skill")"
  ns="$(printf '%s\n' "$block" | sed -n 's/^namespace \([A-Za-z0-9_]*\)$/\1/p' | head -n 1)"
  [ -n "$ns" ] || { echo "extract.sh: the lean block in $skill opens no namespace" >&2; exit 1; }
  out="$here/.contract/SkillContract/$ns.lean"
  [ -e "$out" ] && { echo "extract.sh: two lean blocks open namespace $ns" >&2; exit 1; }
  [ -e "$here/$ns/Theorems.lean" ] || { echo "extract.sh: the lean block in $skill has no $ns/Theorems.lean" >&2; exit 1; }
  printf '%s\n' "$block" > "$out"
  units+=("contract:$ns:SkillContract.$ns:$ns.Theorems")
  seen="$seen$ns "
done
[ "${#units[@]}" -gt 0 ] || { echo "extract.sh: no skill of this plugin carries a lean block" >&2; exit 1; }
for thm in "$here"/*/Theorems.lean; do
  [ -e "$thm" ] || continue
  ns="$(basename "$(dirname "$thm")")"
  case "$seen" in *" $ns "*) ;; *) echo "extract.sh: $ns/Theorems.lean has no SKILL.md lean block" >&2; exit 1 ;; esac
done
cd "$here"
bash "$here/../../scripts/lean-gate/gate.sh" "${units[@]}"
