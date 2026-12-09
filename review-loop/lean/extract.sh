#!/usr/bin/env bash
# Generate the contract module from the SKILL.md Lean block, then run the Lean
# gate (scripts/lean-gate/gate.sh): build the theorems against it, audit both
# modules, and replay them through the kernel. The SKILL.md block is the one
# source; .contract/ is generated and gitignored. Needs elan (lean + lake), pinned by lean-toolchain.
# A Lean block in another skill of the plugin fails this script: it has no unit here.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
skill="$here/../skills/review-loop/SKILL.md"
for other in "$here"/../skills/*/SKILL.md; do
  [ -e "$other" ] && [ "$other" != "$skill" ] || continue
  if grep -q '^```lean$' "$other"; then
    echo "extract.sh: $other has a lean block, and this package audits only $skill" >&2
    exit 1
  fi
done
out="$here/.contract/SkillContract/ReviewLoop.lean"
mkdir -p "$(dirname "$out")"
awk '/^```lean$/{on=1; next} on && /^```$/{exit} on{print}' "$skill" > "$out"
[ -s "$out" ] || { echo "extract.sh: no lean block in $skill" >&2; exit 1; }
cd "$here"
bash "$here/../../scripts/lean-gate/gate.sh" contract:ReviewLoop:SkillContract.ReviewLoop:ReviewLoop.Theorems
