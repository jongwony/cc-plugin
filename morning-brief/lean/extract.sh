#!/usr/bin/env bash
# Generate one contract module per skills/*/SKILL.md Lean block, named after the
# block's first `namespace` NS, then run the Lean gate (scripts/lean-gate/gate.sh)
# over each as a contract with its guarantees in MorningBrief/NS.lean. A block with
# no such module fails this script; a module under MorningBrief/ with no block
# fails the gate.
# Every SKILL.md is read by the shared block reader (scripts/lean-gate/lean-block.sh);
# one it refuses fails this script.
# The SKILL.md blocks are the one source; .contract/ is generated and gitignored.
# Needs elan (lean + lake), pinned by lean-toolchain.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
rm -rf "$here/.contract"
mkdir -p "$here/.contract/SkillContract"
reader="$here/../../scripts/lean-gate/lean-block.sh"
units=()
for skill in "$here"/../skills/*/SKILL.md; do
  [ -e "$skill" ] || continue
  state="$(bash "$reader" "$skill" < "$skill")"
  [ "${state%%$'\n'*}" = present ] || continue
  block="$(printf '%s\n' "$state" | tail -n +2)"
  ns="$(printf '%s\n' "$block" | sed -nE 's/^namespace[[:space:]]+([A-Za-z0-9_]+)[[:space:]]*(--.*)?$/\1/p' | head -n 1)"
  [ -n "$ns" ] || { echo "extract.sh: the lean block in $skill opens no namespace" >&2; exit 1; }
  out="$here/.contract/SkillContract/$ns.lean"
  [ -e "$out" ] && { echo "extract.sh: two lean blocks open namespace $ns" >&2; exit 1; }
  [ -e "$here/MorningBrief/$ns.lean" ] || { echo "extract.sh: the lean block in $skill has no MorningBrief/$ns.lean" >&2; exit 1; }
  printf '%s\n' "$block" > "$out"
  units+=("contract:$ns:SkillContract.$ns:MorningBrief.$ns")
done
[ "${#units[@]}" -gt 0 ] || { echo "extract.sh: no skill of this plugin carries a lean block" >&2; exit 1; }
cd "$here"
bash "$here/../../scripts/lean-gate/gate.sh" "${units[@]}"
