#!/bin/bash
# Runs the shim on two made-up sessions, and checks that the user's clipboard did not change, by its change
# count alone: nothing here reads or writes what it holds. Run it while nobody copies on this Mac.
set -u
unset -f pbcopy pbpaste
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
count() { /usr/bin/osascript -l JavaScript -e "ObjC.import('AppKit'); \$.NSPasteboard.generalPasteboard.changeCount"; }
is() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: not [$3]"; exit 1; fi; } # what came is not shown, and nothing runs after it: it could be the user's
end() { echo "{\"session_id\":\"$1\"}" | "$root/scripts/session-end.sh"; }

before="$(count)"
[[ "$before" =~ ^[0-9]+$ ]] || { echo "FAIL the change count of the user's clipboard could not be read"; exit 1; }
told="$(CLAUDE_ENV_FILE="$tmp/env" "$root/scripts/session-start.sh")"
# shellcheck source=/dev/null
. "$tmp/env"
for n in pbcopy pbpaste; do
  [ "$(type -P "$n")" = "$root/shim/$n" ] || { echo "FAIL $n is not the shim: stopped before any copy or paste"; exit 1; }
done
echo "ok   pbcopy and pbpaste are the shim"
is "the session is told at its start" "$(grep -c -- '-pboard general' <<<"$told")" 1
is "it is told also where PATH could not be set" "$(CLAUDE_ENV_FILE="$tmp/none/env" "$root/scripts/session-start.sh" 2>/dev/null; echo $?)" "$told
0"
is "a subagent is told the same" "$("$root/scripts/session-start.sh" subagent | python3 -c 'import json,sys; print(json.load(sys.stdin)["hookSpecificOutput"]["additionalContext"])')" "$told"
a="test-a-$$" b="test-b-$$"
as() { local s="$1"; shift; CLAUDE_CODE_SESSION_ID="$s" "$@"; }

as "$a" pbpaste >"$tmp/out" 2>"$tmp/err"; is "a paste before any copy fails" "$?" 1
is "it prints nothing" "$(wc -c <"$tmp/out" | tr -d ' ')" 0
is "it names the way to the user's clipboard" "$(grep -c -- '-pboard general' "$tmp/err")" 1

printf 'one' | as "$a" pbcopy 2>"$tmp/err"; is "copy" "$?" 0
is "the copy says whose clipboard it went to" "$(grep -c "the user's is unchanged" "$tmp/err")" 1
printf 'two' | as "$b" pbcopy 2>/dev/null
is "session a pastes its own" "$(as "$a" pbpaste 2>/dev/null)" one
is "session b pastes its own" "$(as "$b" pbpaste 2>/dev/null)" two
is "a paste with stderr joined to it is the text alone" "$(as "$a" pbpaste 2>&1)" one
is "a copy with stderr closed succeeds" "$(printf 'one' | as "$a" pbcopy 2>&-; echo $?)" 0
is "sh -c" "$(as "$a" sh -c pbpaste 2>/dev/null)" one
is "python subprocess" "$(as "$a" python3 -c 'import subprocess; print(subprocess.run(["pbpaste"], capture_output=True, text=True).stdout)')" one

printf '\xea\xb0\x80 \xff\x00z\n\n' > "$tmp/bytes"
as "$a" pbcopy < "$tmp/bytes" 2>/dev/null; as "$a" pbpaste 2>/dev/null > "$tmp/out"
cmp -s "$tmp/bytes" "$tmp/out"; is "bytes come back as they went in" "$?" 0
head -c 1000000 /dev/zero | tr '\0' x | as "$a" pbcopy 2>/dev/null
is "a reader that closes early gets its bytes" "$(as "$a" pbpaste 2>"$tmp/err" | head -c 3)" xxx
is "and that is no failed paste" "$(wc -c <"$tmp/err" | tr -d ' ')" 0
as "$a" pbcopy < /dev/null 2>/dev/null; as "$a" pbpaste >"$tmp/out" 2>/dev/null; is "an empty copy pastes" "$?" 0
is "as empty" "$(wc -c <"$tmp/out" | tr -d ' ')" 0

if command -v nvim >/dev/null; then
  printf 'yanked\n' > "$tmp/v"
  as "$a" nvim --headless -u NONE --cmd 'set clipboard=unnamedplus' "$tmp/v" +yank +put +'wq' >/dev/null 2>&1
  is "nvim yanks to the session's and puts from it" "$(tr '\n' ' ' <"$tmp/v")" "yanked yanked "
  is "nvim's yank is in the session's" "$(as "$a" pbpaste 2>/dev/null)" yanked
fi

end "$a"; end "$b"
as "$a" pbpaste >/dev/null 2>"$tmp/err"; is "nothing is left after the session" "$(grep -c 'clipboard is empty' "$tmp/err")" 1

# What goes on to the real commands, seen on a copy of the shim whose real commands are stand-ins.
mkdir -p "$tmp/p/shim" "$tmp/p/scripts" "$tmp/real"
for n in pbcopy pbpaste; do
  printf '#!/bin/bash\necho "real %s $*"\n' "$n" > "$tmp/real/$n"
  sed "s#/usr/bin/\$name#$tmp/real/\$name#" "$root/shim/pbcopy" > "$tmp/p/shim/$n"
done
chmod +x "$tmp"/real/* "$tmp"/p/shim/*
for n in pbcopy pbpaste; do
  grep -qxF "real=\"$tmp/real/\$name\"" "$tmp/p/shim/$n" || { echo "FAIL the copy of $n does not name its stand-in: stopped before running it"; exit 1; }
done
is "-pboard general goes to the user's (paste)" "$(as "$a" "$tmp/p/shim/pbpaste" -pboard general)" "real pbpaste -pboard general"
is "-pboard general goes to the user's (copy)" "$(as "$a" "$tmp/p/shim/pbcopy" -pboard general </dev/null)" "real pbcopy -pboard general"
is "help is asked of the real one in its own spelling" "$(as "$a" "$tmp/p/shim/pbpaste" --help)" "real pbpaste -help"
for o in --pboard -pboard=general; do
  is "$o is refused" "$(as "$a" "$tmp/p/shim/pbpaste" "$o" general 2>"$tmp/err"; echo $?)" 2
done
# shellcheck disable=SC2016
is "Claude Code's own copy goes to the user's" "$(as "$a" bash -c 'exec -a claude /bin/bash -c "\"\$1\"; :" - "$1"' - "$tmp/p/shim/pbcopy" </dev/null)" "real pbcopy "
is "without a session id the user's is left alone" "$(as "" "$tmp/p/shim/pbpaste" 2>"$tmp/err"; echo $?)" 1
is "and the call says so" "$(grep -c 'CLAUDE_CODE_SESSION_ID is not set' "$tmp/err")" 1

is "the user's clipboard did not change" "$(count)" "$before"
