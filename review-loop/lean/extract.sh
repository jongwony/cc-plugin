#!/usr/bin/env bash
# Generate the contract module from the SKILL.md Lean block, then run the Lean
# gate (scripts/lean-gate/gate.sh): build the theorems against it, audit both
# modules, and replay them through the kernel. The SKILL.md block is the one
# source; .contract/ is generated and gitignored. Needs elan (lean + lake), pinned by lean-toolchain.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
skill="$here/../skills/review-loop/SKILL.md"
out="$here/.contract/SkillContract/ReviewLoop.lean"
mkdir -p "$(dirname "$out")"
awk '/^```lean$/{on=1; next} on && /^```$/{exit} on{print}' "$skill" > "$out"
[ -s "$out" ] || { echo "extract.sh: no lean block in $skill" >&2; exit 1; }
cd "$here"
bash "$here/../../scripts/lean-gate/gate.sh" contract:ReviewLoop:SkillContract.ReviewLoop:ReviewLoop.Theorems
