#!/usr/bin/env bash
# Generate one contract module per skills/*/SKILL.md Lean block, named after the
# block's one `namespace` NS (a block with none or several such lines fails; the rule
# counts, as text, the block's lines that open with `namespace` at column 0 followed by
# whitespace — a space or a tab — or the end of the line), then
# run the Lean gate (scripts/lean-gate/gate.sh) over each as a contract with its guarantees in MorningBrief/NS.lean. A block with
# no such module fails this script; a module under MorningBrief/ with no block
# fails the gate.
# Every SKILL.md, as scripts/lean-gate/skill-paths.sh lists them, is read by the shared
# block reader (scripts/lean-gate/lean-block.sh); a path or a SKILL.md either refuses
# fails this script.
# The SKILL.md blocks are the one source; .contract/ is generated and gitignored.
# Needs elan (lean + lake), pinned by lean-toolchain.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
rm -rf "$here/.contract"
mkdir -p "$here/.contract/SkillContract"
reader="$here/../../scripts/lean-gate/lean-block.sh"
units=()
paths="$(bash "$here/../../scripts/lean-gate/skill-paths.sh" "$here/..")"
while IFS= read -r skill; do
  [ -n "$skill" ] || continue
  state="$(bash "$reader" "$skill" < "$skill")"
  [ "${state%%$'\n'*}" = present ] || continue
  block="$(printf '%s\n' "$state" | tail -n +2)"
  # The block holds exactly one line opening `namespace` (lines named as SKILL.md lines,
  # after the block's ```lean fence, which the reader has made the file's one such line).
  # NS is that line's first identifier token; whatever follows it must not continue an
  # identifier or a dotted name (a space, a comment, end of line).
  matches="$(printf '%s\n' "$block" | grep -n -E '^namespace([[:space:]]|$)' || true)"
  if [ "$(printf '%s' "$matches" | grep -c '^')" -ne 1 ]; then
    fence="$(grep -n -m 1 -x '```lean' "$skill" | cut -d: -f1)"
    where="$(printf '%s\n' "$matches" | awk -F: -v f="$fence" 'NF { printf "%s%d", s, f + $1; s = ", " }')"
    echo "extract.sh: the lean block in $skill must hold exactly one line opening \`namespace\`; it holds ${where:-none} (SKILL.md lines)" >&2
    exit 1
  fi
  line="${matches#*:}"
  rest="${line#namespace}"
  rest="${rest#"${rest%%[![:space:]]*}"}"
  ns=""
  if [[ "$rest" =~ ^([A-Za-z_][A-Za-z0-9_]*)(.*)$ ]]; then
    ns="${BASH_REMATCH[1]}"
    after="${BASH_REMATCH[2]}"
    case "$after" in
      ""|[[:space:]]*|--*|/-*) ;;
      *) ns="" ;;
    esac
  fi
  [ -n "$ns" ] || { echo "extract.sh: the lean block in $skill opens \`$line\` — only one plain identifier ([A-Za-z_][A-Za-z0-9_]*) is accepted as its namespace, not a dotted or escaped name" >&2; exit 1; }
  out="$here/.contract/SkillContract/$ns.lean"
  [ -e "$out" ] && { echo "extract.sh: two lean blocks open namespace $ns" >&2; exit 1; }
  [ -e "$here/MorningBrief/$ns.lean" ] || { echo "extract.sh: the lean block in $skill has no MorningBrief/$ns.lean" >&2; exit 1; }
  printf '%s\n' "$block" > "$out"
  units+=("contract:$ns:SkillContract.$ns:MorningBrief.$ns")
done <<< "$paths"
[ "${#units[@]}" -gt 0 ] || { echo "extract.sh: no skill of this plugin carries a lean block" >&2; exit 1; }
cd "$here"
bash "$here/../../scripts/lean-gate/gate.sh" "${units[@]}"
