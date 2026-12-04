#!/usr/bin/env bash
# Build the promise-unit model. The Lean workflow finds a package by this file
# and runs it; unfold has no SKILL.md Lean block, so there is no contract to
# extract and the model is the package's one source. Needs elan (lean + lake),
# which reads its toolchain from lean-toolchain:
#   curl https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh -sSf | sh
#   source "$HOME/.elan/env"
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cd "$here"
lake build --wfail
