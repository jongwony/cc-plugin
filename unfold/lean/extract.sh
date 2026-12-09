#!/usr/bin/env bash
# Build the promise-unit model and run the Lean gate over it
# (scripts/lean-gate/gate.sh). The Lean workflow finds a package by this file
# and runs it; unfold has no SKILL.md Lean block, so there is no contract to
# extract and the model is the package's one source. Every SKILL.md, as
# scripts/lean-gate/skill-paths.sh lists them, is read by the shared block reader
# (scripts/lean-gate/lean-block.sh): a path or a SKILL.md either refuses, or one that
# gains a Lean block, fails this script — the package then needs contract extraction.
# Needs elan (lean + lake), which reads its toolchain from lean-toolchain:
#   curl https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh -sSf | sh
#   source "$HOME/.elan/env"
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
reader="$here/../../scripts/lean-gate/lean-block.sh"
paths="$(bash "$here/../../scripts/lean-gate/skill-paths.sh" "$here/..")"
while IFS= read -r skill; do
  [ -n "$skill" ] || continue
  state="$(bash "$reader" "$skill" < "$skill")"
  if [ "${state%%$'\n'*}" = present ]; then
    echo "extract.sh: $skill has a lean block; extract it as a contract module before building" >&2
    exit 1
  fi
done <<< "$paths"
cd "$here"
bash "$here/../../scripts/lean-gate/gate.sh" model:PromiseUnit.Model
