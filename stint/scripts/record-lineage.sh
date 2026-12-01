#!/usr/bin/env bash
# Record one Stint edge: the calling session spawned <child-sessionId>.
# Usage: record-lineage.sh <child-sessionId> <child-name>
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

dir="$HOME/.claude/stint/lineage"
mkdir -p "$dir"
target="$dir/${parent}__${child}.json"
tmp="$(mktemp "$dir/.${child}.XXXXXX")"
trap 'rm -f "$tmp"' EXIT

python3 -I -c '
import json, sys, datetime
parent, child, name, out = sys.argv[1:5]
at = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
with open(out, "w", encoding="utf-8") as f:
    json.dump({"parent": parent, "child": child, "name": name, "recordedAt": at}, f, ensure_ascii=False)
    f.write("\n")
' "$parent" "$child" "$name" "$tmp"

mv -f "$tmp" "$target"
trap - EXIT
echo "$target"
