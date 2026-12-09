#!/usr/bin/env bash
# Usage: lean-changed.sh <base-sha> <head-sha>
# Prints a JSON array of the Lean package directories (<plugin>/lean, one per
# <plugin>/lean/extract.sh in the head tree, the tree the build compiles) that need
# building between base and head. A package builds when anything under it changed,
# when the ```lean block of a skills/*/SKILL.md of its plugin differs between the
# two revisions (a SKILL.md present on one side only counts as differing), or when
# this gate, the Lean workflow or the shared Lean gate (scripts/lean-gate) changed.
# An all-zero or unreachable base builds every package. An unresolvable head, a
# package directory name or a skills/*/SKILL.md path segment outside [A-Za-z0-9._-],
# a skill directory whose name starts with `.` (the extractors list those too, as
# scripts/lean-gate/skill-paths.sh, so the two inventories agree), a symlinked skills
# directory, skill directory or SKILL.md, a skills/*/SKILL.md at head that
# carries a ```lean block in a plugin with no lean/extract.sh, or one the shared block
# reader (scripts/lean-gate/lean-block.sh) refuses, or a <plugin>/lean/extract.sh that
# does not run scripts/lean-gate/gate.sh, fails the gate. Blocks are read by
# that reader alone, here and in every extract.sh; a block's presence counts as well as
# its text.
set -euo pipefail
base="$1"
head="$2"

git cat-file -e "${head}^{commit}" 2>/dev/null || { echo "lean-changed.sh: head $head does not resolve" >&2; exit 1; }

exists() { # <rev> <path>
  git cat-file -e "$1:$2" 2>/dev/null
}

reader="$(cd "$(dirname "$0")/../../scripts/lean-gate" && pwd)/lean-block.sh"

block() { # <rev> <path>: the reader's `absent`, or `present` and the block; a SKILL.md
  # the reader refuses reads as `unreadable` (head's are refused before this is called)
  { git show "$1:$2" 2>/dev/null | bash "$reader" "$2" 2>/dev/null; } || echo unreadable
}

changed() { # <path>...: anything under these paths changed between base and head; a git
  # failure fails the script rather than reading as no change
  local out
  out="$(git diff --name-only "$base" "$head" -- "$@")" \
    || { echo "lean-changed.sh: git diff $base $head failed" >&2; exit 1; }
  [ -n "$out" ]
}

skills() { # <rev> <plugin>: that plugin's skills/*/SKILL.md paths at rev; a git failure
  # fails, no match is empty
  local out
  out="$(git ls-tree -r --name-only "$1" -- "$2/skills")" \
    || { echo "lean-changed.sh: git ls-tree $1 -- $2/skills failed" >&2; exit 1; }
  printf '%s\n' "$out" | grep -E '^[^/]+/skills/[^/]+/SKILL\.md$' || true
}

packages=()
while IFS= read -r pkg; do
  [[ "$pkg" =~ ^[A-Za-z0-9._-]+/lean$ ]] || { echo "lean-changed.sh: package name not allowed: $pkg" >&2; exit 1; }
  packages+=("$pkg")
done < <(git ls-tree -r --name-only "$head" | grep -E '^[^/]+/lean/extract\.sh$' | sed 's#/extract\.sh$##' || true)

# Every package's extract.sh runs the shared gate; one that does not would build green
# without the audit or the kernel replay.
for pkg in "${packages[@]+"${packages[@]}"}"; do
  script="$(git show "$head:$pkg/extract.sh")"
  grep -qE '^[^#]*scripts/lean-gate/gate\.sh' <<<"$script" \
    || { echo "lean-changed.sh: $pkg/extract.sh does not run scripts/lean-gate/gate.sh" >&2; exit 1; }
done

# Every entry at head, NUL-delimited with its mode; each skills/*/SKILL.md is read by
# the shared block reader: one
# it refuses fails here, and one carrying a block needs its plugin's lean/extract.sh.
# A git failure listing the tree fails closed.
skillpaths="$(mktemp)"
trap 'rm -f "$skillpaths"' EXIT
git ls-tree -r -z "$head" > "$skillpaths"
while IFS= read -r -d '' entry; do
  mode="${entry%% *}"
  skill="${entry#*$'\t'}"
  if [ "$mode" = 120000 ] && [[ "$skill" =~ ^[^/]+/skills(/[^/]+(/SKILL\.md)?)?$ ]]; then
    echo "lean-changed.sh: $skill is a symlink — a skills directory, a skill directory and its SKILL.md are files of their own" >&2
    exit 1
  fi
  [[ "$skill" =~ ^[^/]+/skills/[^/]+/SKILL\.md$ ]] || continue
  [[ "$skill" =~ ^[A-Za-z0-9._-]+/skills/[A-Za-z0-9_-][A-Za-z0-9._-]*/SKILL\.md$ ]] \
    || { echo "lean-changed.sh: skill path not allowed: $skill — each segment is [A-Za-z0-9._-], and a skill directory's name does not start with ." >&2; exit 1; }
  state="$(git show "$head:$skill" | bash "$reader" "$skill")" \
    || { echo "lean-changed.sh: $skill is refused by the lean block reader" >&2; exit 1; }
  [ "${state%%$'\n'*}" = present ] || continue
  # The same set the package list above takes: a file (blob) at <plugin>/lean/extract.sh.
  [ "$(git cat-file -t "$head:${skill%%/*}/lean/extract.sh" 2>/dev/null)" = blob ] \
    || { echo "lean-changed.sh: $skill carries a lean block, but ${skill%%/*}/lean/extract.sh is not a file" >&2; exit 1; }
done < "$skillpaths"

all=false
if [[ "$base" =~ ^0+$ ]] || ! git cat-file -e "${base}^{commit}" 2>/dev/null; then
  all=true
elif changed .github/workflows/lean.yml .github/scripts/lean-changed.sh scripts/lean-gate; then
  all=true
fi

out=()
for pkg in "${packages[@]+"${packages[@]}"}"; do
  plugin="${pkg%/lean}"
  if $all || changed "$pkg"; then
    out+=("$pkg")
    continue
  fi
  list="$( { skills "$base" "$plugin"; skills "$head" "$plugin"; } | sort -u)"
  while IFS= read -r skill; do
    [ -n "$skill" ] || continue
    if ! exists "$base" "$skill" || ! exists "$head" "$skill" \
       || [ "$(block "$base" "$skill")" != "$(block "$head" "$skill")" ]; then
      out+=("$pkg")
      break
    fi
  done <<< "$list"
done

printf '['
sep=''
for p in "${out[@]+"${out[@]}"}"; do
  printf '%s"%s"' "$sep" "$p"
  sep=','
done
printf ']\n'
