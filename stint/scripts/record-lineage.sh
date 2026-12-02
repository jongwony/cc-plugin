#!/usr/bin/env bash
# Record one Stint edge: the calling session spawned <child-sessionId>.
# Writes $HOME/.claude/stint/lineage/<parent>__<child>.json, read by the stint band.
set -euo pipefail

die() { echo "record-lineage: $*" >&2; exit 1; }

uuid_re='^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'

[ "$#" -eq 2 ] || die "usage: record-lineage.sh <child-sessionId> <child-name>"
child="$1"
name="$2"
parent="${CLAUDE_CODE_SESSION_ID:-}"

[ -n "$parent" ] || die "CLAUDE_CODE_SESSION_ID is unset; run this from the spawning Claude session"
[[ "$parent" =~ $uuid_re ]] || die "parent session id is not a UUID: $parent"
[[ "$child" =~ $uuid_re ]] || die "child session id is not a UUID: $child"
[ "$parent" != "$child" ] || die "a session cannot be its own parent: $child"
command -v python3 >/dev/null 2>&1 || die "python3 is required"

# The job directory a session id names, first found among the configuration directories;
# empty when none holds one (an interactive session).
job_dir() {
  local short="${1:0:8}" d
  for d in ${CLAUDE_CONFIG_DIR:+"$CLAUDE_CONFIG_DIR"} "$HOME"/.claude*; do
    if [ -d "$d/jobs/$short" ]; then
      (cd "$d/jobs/$short" && pwd -P) || printf '%s\n' "$d/jobs/$short"
      return
    fi
  done
}
parent_job="$(job_dir "$parent")"
child_job="$(job_dir "$child")"

dir="$HOME/.claude/stint/lineage"
mkdir -p "$dir"
target="$dir/${parent}__${child}.json"
tmp="$(mktemp "$dir/.${child}.XXXXXX")"
trap 'rm -f "$tmp"' EXIT

python3 -I -c '
import json, sys, datetime
parent, child, name, parent_job, child_job, out = sys.argv[1:7]
at = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
record = {
    "parent": parent,
    "child": child,
    "name": name,
    "recordedAt": at,
    "parentJobDir": parent_job or None,
    "childJobDir": child_job or None,
}
with open(out, "w", encoding="utf-8") as f:
    json.dump(record, f, ensure_ascii=False)
    f.write("\n")
' "$parent" "$child" "$name" "$parent_job" "$child_job" "$tmp"

mv -f "$tmp" "$target"
trap - EXIT
echo "$target"
