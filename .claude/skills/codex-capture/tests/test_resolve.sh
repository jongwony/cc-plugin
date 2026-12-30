#!/bin/sh
# Resolver test over a temporary Codex home; HOME also points there so a bug
# cannot fall through to the real install.
set -eu

resolver="$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)/resolve.sh"
tmp=$(mktemp -d "${TMPDIR:-/tmp}/codex-capture-test.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
fail=0

make_install() { # <marketplace> <version>
  d="$tmp/codex/plugins/cache/$1/capture/$2"
  mkdir -p "$d/skills/cirro-setup/scripts"
  printf '#!/bin/sh\necho fake\n' > "$d/skills/cirro-setup/scripts/cirro.sh"
}

run() { HOME="$tmp/home" CODEX_HOME="$tmp/codex" sh "$resolver"; }

check() { # <name> <expected suffix>
  got=$(run 2>/dev/null) || got="<exit $?>"
  case "$got" in
    *"$2") echo "ok   - $1 -> ${got#*/plugins/cache/}" ;;
    *) echo "FAIL - $1: expected *$2, got $got"; fail=1 ;;
  esac
}

mkdir -p "$tmp/home"

if run >/dev/null 2>&1; then echo "FAIL - empty cache resolved"; fail=1
else echo "ok   - empty cache exits non-zero"; fi

make_install openai-curated-remote 0.2.6
check "single install" "/capture/0.2.6"

make_install openai-curated-remote 0.2.9
make_install openai-curated-remote 0.2.10
check "numeric, not lexical (0.2.10 > 0.2.9)" "/capture/0.2.10"

mkdir -p "$tmp/codex/plugins/cache/openai-curated-remote/capture/0.9.0/skills"
check "incomplete install skipped" "/capture/0.2.10"

make_install openai-curated-remote latest
make_install openai-curated-remote 1.0.0-rc1
check "non-version names skipped" "/capture/0.2.10"

make_install other-market 0.3.0
check "any marketplace considered" "other-market/capture/0.3.0"

make_install openai-curated-remote 0.3
make_install openai-curated-remote 0.3.0.1
check "short and long versions compared by field" "openai-curated-remote/capture/0.3.0.1"

exit $fail
