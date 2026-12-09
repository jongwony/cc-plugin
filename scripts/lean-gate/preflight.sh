#!/usr/bin/env bash
# Usage: preflight.sh <file.lean>...
# The gate's pre-build text check (gate.sh runs it before anything is built): building a
# Lean source runs its elaboration-time code, so a source that can execute code or change
# how Lean reads it is refused before Lake sees it. Each file is read with its comments
# (`--`, nested `/- -/`, doc comments included), string literals (plain, interpolated —
# whose `{…}` parts are code and are read — and raw) and char literals set aside, and any
# of these tokens left fails, named with file:line:
#   #eval #eval! #exit run_cmd run_elab run_meta initialize builtin_initialize macro syntax
#   elab notation infix infixl infixr prefix postfix set_option, and any <word>_rules; and
#   inside an attribute list (`@[…]`, `attribute […]`) init and builtin_init, the attribute
#   form of initialize.
# This list is cc-plugin's own, after epistemic-protocols' LEAN_FORBIDDEN
# (scripts/static-checks/lean-bridge.js), which no Lake dependency exposes; it is to be
# replaced by epistemic-protocols' parser allowlist once that lands. A token after `.`
# (a field or namespace member) is not a command and is not read as one.
set -euo pipefail
[ "$#" -gt 0 ] || exit 0
LC_ALL=C awk '
  function isid(c) { return c ~ /[A-Za-z0-9_]/ || c == "'"'"'" || c == "!" || c == "?" }
  function forbidden(t) {
    sub(/[!?]+$/, "", t)
    if (t ~ /_rules$/ && t != "_rules") return 1
    # `initialize` is the command form of the `init` attribute; inside an attribute list
    # (`@[…]`, `attribute […]`) `init` and `builtin_init` run code at import just the same.
    if (ab > 0 && (t == "init" || t == "builtin_init")) return 1
    return (t in bad)
  }
  BEGIN {
    n = split("#eval #exit run_cmd run_elab run_meta initialize builtin_initialize macro syntax elab notation infix infixl infixr prefix postfix set_option", w, " ")
    for (i = 1; i <= n; i++) bad[w[i]] = 1
    found = 0
  }
  FNR == 1 {
    # Each file starts in code: an unterminated literal or comment in one file does not
    # carry into the next.
    sp = 1; kind[1] = "C"; br[1] = -1; bc = 0; raw = -1; ab = 0; pendattr = 0
  }
  {
    line = $0; L = length(line); i = 1; prev = ""
    while (i <= L) {
      c = substr(line, i, 1)
      if (raw >= 0) {
        # Inside r#…"…"#…: ends at `"` followed by the same number of `#`.
        if (c == "\"") {
          k = 0; while (k < raw && substr(line, i + 1 + k, 1) == "#") k++
          if (k == raw) { i += 1 + raw; raw = -1; prev = "\""; continue }
        }
        i++; continue
      }
      if (kind[sp] == "S") {
        if (c == "\\") { i += 2; continue }
        if (c == "\"") { sp--; i++; prev = "\""; continue }
        if (interp[sp] && c == "{") { sp++; kind[sp] = "C"; br[sp] = 1; i++; prev = "{"; continue }
        i++; continue
      }
      # Code.
      if (bc > 0) {
        if (substr(line, i, 2) == "/-") { bc++; i += 2; continue }
        if (substr(line, i, 2) == "-/") { bc--; i += 2; continue }
        i++; continue
      }
      two = substr(line, i, 2)
      if (two == "--") break
      if (two == "/-") { bc = 1; i += 2; continue }
      if (c == "\"") {
        sp++; kind[sp] = "S"; interp[sp] = (prev == "!"); i++; continue
      }
      if (c == "r" && !isid(prev) && prev != ".") {
        k = 0; while (substr(line, i + 1 + k, 1) == "#") k++
        if (substr(line, i + 1 + k, 1) == "\"") { raw = k; i += 2 + k; continue }
      }
      if (c == "'"'"'" && !isid(prev)) {
        if (substr(line, i + 1, 1) == "\\") j = index(substr(line, i + 3), "'"'"'") + i + 2
        else { j = index(substr(line, i + 2, 5), "'"'"'"); if (j > 0) j += i + 1 }
        if (j > i + 1) { i = j + 1; prev = "'"'"'"; continue }
      }
      if (c == "{" && br[sp] > 0) { br[sp]++; i++; prev = c; continue }
      if (c == "}" && br[sp] > 0) {
        br[sp]--
        if (br[sp] == 0) sp--
        i++; prev = c; continue
      }
      # An attribute list: `@[…]`, or `[…]` right after the word `attribute`.
      if (c == "[") {
        if (prev == "@" || pendattr || ab > 0) ab++
        pendattr = 0; i++; prev = c; continue
      }
      if (c == "]" && ab > 0) { ab--; i++; prev = c; continue }
      if ((c ~ /[A-Za-z_#]/) && !isid(prev) && prev != ".") {
        j = i + 1
        while (j <= L && isid(substr(line, j, 1))) j++
        t = substr(line, i, j - i)
        if (forbidden(t)) {
          print "preflight.sh: " FILENAME ":" FNR ": `" t "` — this gate refuses code that runs at elaboration or changes how Lean reads the source" > "/dev/stderr"
          found = 1
        }
        pendattr = (t == "attribute")
        prev = substr(line, j - 1, 1); i = j; continue
      }
      if (c != " " && c != "\t") pendattr = 0
      prev = c; i++
    }
  }
  END { exit found }
' "$@"
