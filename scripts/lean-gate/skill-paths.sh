#!/usr/bin/env bash
# Usage: skill-paths.sh <plugin-dir>
# Prints the plugin's skills/*/SKILL.md paths, one per line: the inventory every
# <plugin>/lean/extract.sh reads, matching the one .github/scripts/lean-changed.sh takes from
# the tree. A directory whose name starts with `.` is listed too, so none is skipped; a skill
# directory whose name starts with `.` or holds a character outside [A-Za-z0-9._-], a
# symlinked skills directory, a symlinked skill directory and a symlinked SKILL.md each fail,
# named.
set -euo pipefail
[ "$#" -eq 1 ] || { echo "skill-paths.sh: usage: skill-paths.sh <plugin-dir>" >&2; exit 2; }
[ ! -L "$1/skills" ] || { echo "skill-paths.sh: $1/skills is a symlink — a plugin's skills directory is a directory of its own" >&2; exit 1; }
shopt -s dotglob nullglob
for d in "$1"/skills/*; do
  [ -e "$d/SKILL.md" ] || [ -L "$d/SKILL.md" ] || continue
  name="${d##*/}"
  if ! [[ "$name" =~ ^[A-Za-z0-9._-]+$ ]] || [[ "$name" == .* ]]; then
    echo "skill-paths.sh: skill directory not allowed: $d — its name is [A-Za-z0-9._-] and does not start with ." >&2
    exit 1
  fi
  [ ! -L "$d" ] || { echo "skill-paths.sh: $d is a symlink — a skill directory is a directory of its own" >&2; exit 1; }
  [ ! -L "$d/SKILL.md" ] || { echo "skill-paths.sh: $d/SKILL.md is a symlink — a SKILL.md is a file of its own" >&2; exit 1; }
  printf '%s\n' "$d/SKILL.md"
done
