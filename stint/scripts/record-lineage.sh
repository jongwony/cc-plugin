#!/usr/bin/env bash
# Record one Stint edge: the calling session spawned <child-sessionId>.
# Writes $HOME/.claude/stint/lineage/<parent>__<child>.json, read by the stint band.
set -euo pipefail

die() { echo "record-lineage: $*" >&2; exit 1; }

uuid_re='^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
job_re='^[0-9a-f]{8}$'

[ "$#" -eq 4 ] || die "usage: record-lineage.sh <child-sessionId> <child-name> <child-jobId> <child-config-dir>"
child="$1"
name="$2"
child_job_id="$3"
child_config="$4"
parent="${CLAUDE_CODE_SESSION_ID:-}"

[ -n "$parent" ] || die "CLAUDE_CODE_SESSION_ID is unset; run this from the spawning Claude session"
[[ "$parent" =~ $uuid_re ]] || die "parent session id is not a UUID: $parent"
[[ "$child" =~ $uuid_re ]] || die "child session id is not a UUID: $child"
[ "$parent" != "$child" ] || die "a session cannot be its own parent: $child"
[[ "$child_job_id" =~ $job_re ]] || die "child jobId is not 8 lowercase hex digits: $child_job_id"
case "$child_config" in
  /*) ;;
  *) die "child configuration directory is not absolute: $child_config" ;;
esac
command -v python3 >/dev/null 2>&1 || die "python3 is required"

# Exits 0 when <job>/state.json names <sessionId>, non-zero otherwise; prints nothing.
job_of() {
  python3 -I -c '
import json, sys
job, session = sys.argv[1:3]
try:
    with open(job + "/state.json", encoding="utf-8") as f:
        state = json.load(f)
except (OSError, ValueError):
    sys.exit(1)
sys.exit(0 if isinstance(state, dict) and state.get("sessionId") == session else 1)
' "$1" "$2"
}

# The physical path of a configuration directory, every link resolved; fails where it cannot be
# entered or where it holds a line terminator, which the band does not accept in a recorded path.
physical_config() {
  local p
  p="$(cd -P -- "$1" >/dev/null && pwd -P)" || return 1
  case "$p" in
    *$'\n'* | *$'\r'* | *$'\xe2\x80\xa8'* | *$'\xe2\x80\xa9'*) return 1 ;;
  esac
  printf '%s\n' "$p"
}

# The recorded job directory is built as <physical config>/jobs/<jobId>, so its form holds by
# construction whatever `jobs` itself links to.
child_config="$(physical_config "$child_config")" \
  || die "cannot resolve the child configuration directory to a path without line terminators: $4"
child_job="$child_config/jobs/$child_job_id"
job_of "$child_job" "$child" \
  || die "no job state at $child_job/state.json naming $child; pass the jobId row's id and the spawn's configuration directory"

# The parent's: $CLAUDE_JOB_DIR when it is <config>/jobs/<8 hex> and its state.json names the
# parent; empty otherwise (an interactive parent).
parent_job=""
pjob="${CLAUDE_JOB_DIR:-}"
pjob="${pjob%/}"
pjob_id="${pjob##*/}"
pjobs="${pjob%/*}"
if [[ "$pjob" == /* && "$pjob_id" =~ $job_re && "${pjobs##*/}" == jobs ]] && job_of "$pjob" "$parent"; then
  if pconfig="$(physical_config "${pjobs%/*}")"; then
    parent_job="$pconfig/jobs/$pjob_id"
  fi
fi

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
    "childJobDir": child_job,
}
with open(out, "w", encoding="utf-8") as f:
    json.dump(record, f, ensure_ascii=False)
    f.write("\n")
' "$parent" "$child" "$name" "$parent_job" "$child_job" "$tmp"

mv -f "$tmp" "$target"
trap - EXIT
echo "$target"
