#!/usr/bin/env bash
# Usage: lean-block.sh <label> < SKILL.md
# The one reader of a SKILL.md's Lean block, for .github/scripts/lean-changed.sh and every
# <plugin>/lean/extract.sh. Prints `absent`, or `present` followed by the block's lines.
# Fences are read as CommonMark reads them (up to 3 spaces of indentation, ``` or ~~~, three
# or more markers; a fence's content is not read for fences). A fence whose info string begins
# with `lean` must be exactly ```lean at column 0, closed by ``` at column 0; any other such
# fence, an unclosed Lean block, or a second Lean block fails, naming <label> and the line.
# Any line holding ``` or ~~~ followed by optional spaces or tabs and lean (any case) other than
# that opening fence fails as well, wherever it stands — in a blockquote, a list item, an
# indent, or inside another fence. Those two rules are what it checks; a fence spelled another
# way (a character reference or an attribute in its info string) is not recognised as Lean.
# Input holding a NUL byte fails before it is read, since awk and shell variables would cut it.
set -euo pipefail
[ "$#" -eq 1 ] || { echo "lean-block.sh: usage: lean-block.sh <label> < SKILL.md" >&2; exit 2; }
input="$(mktemp)"
trap 'rm -f "$input"' EXIT
cat > "$input"
if [ "$(LC_ALL=C tr -d '\000' < "$input" | wc -c)" -ne "$(wc -c < "$input")" ]; then
  echo "lean-block.sh: $1: holds a NUL byte" >&2
  exit 1
fi
LC_ALL=C awk -v label="$1" '
  function fail(msg) { print "lean-block.sh: " label ":" NR ": " msg > "/dev/stderr"; bad = 1; exit 1 }
  # Leading spaces (0-3) and the marker run of a fence line, or 0 when the line opens none.
  function fence(line,    ind, rest, ch, n) {
    match(line, /^ */); ind = RLENGTH
    if (ind > 3) return 0
    rest = substr(line, ind + 1)
    ch = substr(rest, 1, 1)
    if (ch != "`" && ch != "~") return 0
    n = 0
    while (substr(rest, n + 1, 1) == ch) n++
    if (n < 3) return 0
    f_ind = ind; f_ch = ch; f_n = n; f_info = substr(rest, n + 1)
    if (ch == "`" && index(f_info, "`") > 0) return 0
    sub(/^[ \t]+/, "", f_info); sub(/[ \t]+$/, "", f_info)
    return 1
  }
  BEGIN { open = 0; lean = 0; count = 0; bad = 0 }
  {
    low = tolower($0)
    if (low ~ /(```|~~~)[ \t]*lean/ && (open || $0 != "```lean"))
      fail("a line holds a ``` or ~~~ fence marker followed by lean but is not the opening fence of the lean block (exactly ```lean at column 0, outside any other fence)")
    if (open) {
      if (fence($0) && f_ch == o_ch && f_n >= o_n && f_info == "") {
        if (lean && $0 != "```") fail("the lean block closes with a fence that is not exactly ``` at column 0")
        open = 0; lean = 0
        next
      }
      if (lean) body[++nbody] = $0
      next
    }
    if (!fence($0)) next
    open = 1; o_ch = f_ch; o_n = f_n
    if (tolower(substr(f_info, 1, 4)) == "lean") {
      if ($0 != "```lean") fail("a fence opening a lean block is not exactly ```lean at column 0")
      if (++count > 1) fail("a second lean block — a SKILL.md carries at most one")
      lean = 1
    }
  }
  END {
    if (bad) exit 1
    if (open && lean) fail("the lean block is never closed")
    if (count == 0) { print "absent"; exit 0 }
    print "present"
    for (i = 1; i <= nbody; i++) print body[i]
  }
' "$input"
