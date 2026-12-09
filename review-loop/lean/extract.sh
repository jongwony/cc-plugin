#!/usr/bin/env bash
# Generate the contract module from the SKILL.md Lean block, then run the Lean
# gate (scripts/lean-gate/gate.sh): build the theorems against it, audit both
# modules, and replay them through the kernel. The SKILL.md block is the one
# source; .contract/ is generated afresh on each run and gitignored. Needs elan (lean + lake), pinned by lean-toolchain.
# Every SKILL.md of the plugin, as scripts/lean-gate/skill-paths.sh lists them, is read
# by the shared block reader (scripts/lean-gate/lean-block.sh): a path or a SKILL.md
# either refuses fails this script, and so does
# a Lean block in another skill of the plugin, which has no unit here.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
reader="$here/../../scripts/lean-gate/lean-block.sh"
skill="$here/../skills/review-loop/SKILL.md"
paths="$(bash "$here/../../scripts/lean-gate/skill-paths.sh" "$here/..")"
while IFS= read -r other; do
  [ -n "$other" ] || continue
  state="$(bash "$reader" "$other" < "$other")"
  [ "$other" != "$skill" ] || continue
  if [ "${state%%$'\n'*}" = present ]; then
    echo "extract.sh: $other has a lean block, and this package audits only $skill" >&2
    exit 1
  fi
done <<< "$paths"
state="$(bash "$reader" "$skill" < "$skill")"
[ "${state%%$'\n'*}" = present ] || { echo "extract.sh: no lean block in $skill" >&2; exit 1; }
rm -rf "$here/.contract"
out="$here/.contract/SkillContract/ReviewLoop.lean"
mkdir -p "$(dirname "$out")"
printf '%s\n' "$state" | tail -n +2 > "$out"
[ -n "$(tr -d '[:space:]' < "$out")" ] || { echo "extract.sh: the lean block in $skill is empty" >&2; exit 1; }
cd "$here"
bash "$here/../../scripts/lean-gate/gate.sh" contract:ReviewLoop:SkillContract.ReviewLoop:ReviewLoop.Theorems
