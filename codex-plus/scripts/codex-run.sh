#!/bin/bash
# codex-run.sh — Parameterized CLI wrapper for codex exec.
# Single entry point for all codex invocations. Run with -h for usage.

set -euo pipefail

# `cd` consults CDPATH for a relative target and then echoes the directory it
# picked to stdout — which would silently corrupt the command substitutions
# below. Neutralize it once, and use `cd -P` everywhere: the kernel resolves
# `symlink/..` physically when it opens a file, so logical `cd` would pin a
# different directory than the one the path actually names.
CDPATH=

# Defaults
readonly DEFAULT_MODEL="gpt-6.3-astra"
# medium is a starting point, not a ceiling. Raising effort is a per-call
# judgment made from the task in front of the caller; a default cannot read the
# task, so pinning the top of the ladder here spends it on every run that never
# needed it. OpenAI's own guidance for the current generation is to start at
# medium and compare against neighbours on representative work rather than
# assume the highest effort wins. Callers escalate to high, xhigh, max or ultra
# deliberately.
#
# The default model's ladder is what `codex debug models` reports for it. It
# has no `none` rung — passing one is codex's error to report, not this
# script's to pre-empt.
readonly DEFAULT_EFFORT="medium"
# Every sandbox runs with the network on: read-only and workspace-write through
# the sandbox_mode block below. On macOS that is by way of codex's own HTTP(S)
# proxy, which keeps unix sockets closed but for the ones --unix-socket or the
# codex config opens.
readonly DEFAULT_SANDBOX="workspace-write"
# The permission profile a read-only run goes through. read-only's network
# switch is a profile's, not a sandbox_mode table's.
readonly READ_ONLY_PROFILE="codex_plus_read_only"

MODEL="$DEFAULT_MODEL"
EFFORT="$DEFAULT_EFFORT"
SANDBOX="$DEFAULT_SANDBOX"
SESSION_ID=""
CWD=""
OUTPUT_FILE=""
TIER=""
NO_SUBAGENTS=""
DAEMON=""
UNIX_SOCKETS=()

usage() {
  LC_ALL=C sed -e "s/@DEFAULT_MODEL@/$DEFAULT_MODEL/g" -e "s/@DEFAULT_EFFORT@/$DEFAULT_EFFORT/g" <<'USAGE'
Usage: codex-run.sh [options] <prompt_file>

Options:
  -m, --model MODEL      Model name (default: @DEFAULT_MODEL@)
  -r, --effort EFFORT    Reasoning effort: low|medium|high|xhigh|max|ultra|
                         persistent, as the model's ladder in
                         `codex debug models` lists them. The ladder is codex's
                         listing; codex reports an effort the model rejects when
                         the run starts (default: @DEFAULT_EFFORT@, a starting
                         point rather than a ceiling — escalate per task)
  -t, --service-tier TIER
                         Request a codex service tier: a name the model's
                         additional_speed_tiers lists in `codex debug models`,
                         or default for the standard tier. codex has no tier
                         flag of its own, so this sets the service_tier config
                         key. A resumed turn keeps the session's tier whatever
                         -t says (codex 0.179.0). Omitted, the codex
                         config's service_tier applies. It is a request, not a
                         guarantee: where the model does not advertise the tier,
                         codex omits it and says so in a `warning:` line on
                         stderr; where the tier's feature is off in
                         `codex features list` (fast_mode, ultrafast_mode),
                         codex omits it without a word
  -s, --sandbox SANDBOX  Sandbox: read-only|workspace-write|danger-full-access
                         (default: workspace-write, which this wrapper always
                         runs with network access enabled). read-only runs
                         with network access through the permission profile
                         codex_plus_read_only, with approval_policy never;
                         codex's stderr line `sandbox: read-only (network
                         access enabled)` shows it. On macOS, in both, the
                         network is HTTP(S) through codex's proxy, for programs
                         that follow the proxy variables, and localhost
                         directly. Direct DNS and TCP, git over ssh included,
                         and unix sockets that the codex config does not open
                         are refused
      --unix-socket PATH Leave the existing unix socket at PATH, absolute, open
                         to a run sandboxed on macOS, or, where PATH is an
                         existing directory, every socket under it, one made
                         later included. Repeatable; pass it again on a resume.
                         What listens there acts outside the sandbox
  -C, --cwd DIR          Working directory for codex (default: the caller's; on
                         a resume, the session's own, as of codex 0.179.0)
  -S, --session-id ID    Resume a specific session by UUID (deterministic;
                         the only resume path — there is no --last fallback).
                         A resumed turn does not inherit the session's model or
                         effort: pass -m and -r again to stay on them, or the
                         turn runs on the -m and -r defaults above. Pass -s
                         again too: a resumed turn runs under the -s given now
                         (default workspace-write, as for a new session)
  -o, --output-last-message FILE
                         Also write codex's final message to FILE (deterministic
                         capture, decoupled from stdout banner noise)
      --no-subagents     Run without the sub-agents codex would otherwise spawn
                         on its own (sets agents.enabled=false). Pass it again
                         on resume where the session started with it. The
                         codex CLI check it needs: the codex skill's Quick
                         Reference, "No self-spawned sub-agents"
      --daemon           Set a new session up on codex's shared app-server
                         daemon and run it there through `codex exec --remote`,
                         so it can be opened in a terminal while it runs. Not
                         with -S, and not for a goal-backed run. Where it differs from a run without it: the
                         codex skill's references/tui-handoff.md. Needs python3
                         and a running codex daemon
  -h, --help             Show this help

codex prints "session id: <uuid>" to stderr on every run. stderr is not
suppressed, so the caller reads that line directly and resumes
that exact session later with -S. Resume is always by explicit id — there is
no most-recent fallback, so it is never a race under parallel sessions.

Examples (<scratchpad> = the calling session's scratchpad directory):
  codex-run.sh <scratchpad>/codex_prompt_a3f9.txt
  codex-run.sh -m gpt-6-luna -r xhigh -t fast <scratchpad>/codex_prompt_a3f9.txt
  codex-run.sh -m gpt-6.2-sol -t ultrafast <scratchpad>/codex_prompt_a3f9.txt
  codex-run.sh -S 019e3eff-c191-7401-bffb-bb8c31ac37c7 <scratchpad>/codex_prompt_a3f9.txt
USAGE
  exit "${1:-0}"
}

# Parse options.
#
# -S, -C and -o are checked for emptiness, not merely for presence: each is
# tested with -n further down, so an empty value there is indistinguishable from
# the option never being passed. A caller whose variable came up empty would
# silently get a new session, its own cwd, or no capture at all. -t is checked
# against a tier name's character set, which also excludes an empty value: the
# value lands inside a TOML string, where a quote or a space would change what
# codex reads, and a leading dash would mean the next option was taken as the
# tier. -m/-r/-s carry no such check — their values are always handed through
# to codex, so an empty one is codex's to reject in the open rather than
# something this script swallows. The asymmetry is the point; it is not an
# oversight to even out.
while [[ $# -gt 0 ]]; do
  case "$1" in
    -m|--model) [[ $# -ge 2 ]] || { echo "Error: $1 requires a value" >&2; usage 1; }; MODEL="$2"; shift 2 ;;
    -r|--effort) [[ $# -ge 2 ]] || { echo "Error: $1 requires a value" >&2; usage 1; }; EFFORT="$2"; shift 2 ;;
    -t|--service-tier) [[ $# -ge 2 && "$2" =~ ^[A-Za-z0-9][A-Za-z0-9_-]*$ ]] || { echo "Error: $1 requires a tier name of letters, digits, _ or -" >&2; usage 1; }; TIER="$2"; shift 2 ;;
    -s|--sandbox) [[ $# -ge 2 ]] || { echo "Error: $1 requires a value" >&2; usage 1; }; SANDBOX="$2"; shift 2 ;;
    -C|--cwd) [[ $# -ge 2 && -n "$2" ]] || { echo "Error: $1 requires a non-empty value" >&2; usage 1; }; CWD="$2"; shift 2 ;;
    -S|--session-id) [[ $# -ge 2 && -n "$2" ]] || { echo "Error: $1 requires a non-empty value" >&2; usage 1; }; SESSION_ID="$2"; shift 2 ;;
    -o|--output-last-message) [[ $# -ge 2 && -n "$2" ]] || { echo "Error: $1 requires a non-empty value" >&2; usage 1; }; OUTPUT_FILE="$2"; shift 2 ;;
    --unix-socket) [[ $# -ge 2 && "$2" == /* && "$2" != *[\"\\]* ]] || { echo "Error: $1 requires an absolute path without \" or \\" >&2; usage 1; }; UNIX_SOCKETS+=("$2"); shift 2 ;;
    --no-subagents) NO_SUBAGENTS=1; shift ;;
    --daemon) DAEMON=1; shift ;;
    -h|--help) usage 0 ;;
    -*) echo "Unknown option: $1" >&2; usage 1 ;;
    *) [[ -z "${PROMPT_FILE:-}" ]] || { echo "Error: only one prompt file is accepted, got \"$PROMPT_FILE\" and \"$1\"" >&2; usage 1; }; PROMPT_FILE="$1"; shift ;;
  esac
done

if [[ -n "$DAEMON" && -n "$SESSION_ID" ]]; then
  echo "Error: --daemon starts a new session and does not take -S: start a new --daemon run, or resume the session without --daemon once the daemon has let it go (about a minute after its last turn, with no terminal open on it)" >&2
  exit 1
fi

# Validate prompt file
if [[ -z "${PROMPT_FILE:-}" ]]; then
  echo "Error: prompt_file is required" >&2
  usage 1
fi

if [[ ! -f "$PROMPT_FILE" ]]; then
  echo "Error: prompt file not found: $PROMPT_FILE" >&2
  exit 1
fi

# Resolve paths to absolute BEFORE the resume branch changes directory below —
# a relative path would otherwise be re-resolved against the new cwd, silently
# reading the wrong prompt or writing the answer somewhere else. The resolution
# runs through command substitution, which strips trailing newlines: a path
# ending in one would resolve to a different sibling and read it without a word.
# Reject that shape up front instead. Every path operand is passed after `--`,
# so a leading dash is a directory name here, never an option.
if [[ "$PROMPT_FILE" == *$'\n'* || "$OUTPUT_FILE" == *$'\n'* ]]; then
  echo "Error: paths containing newlines are not supported" >&2
  exit 1
fi
PROMPT_FILE="$(cd -P -- "$(dirname -- "$PROMPT_FILE")" && pwd -P)/$(basename -- "$PROMPT_FILE")"
if [[ -n "$OUTPUT_FILE" ]]; then
  OUTPUT_DIR="$(cd -P -- "$(dirname -- "$OUTPUT_FILE")" 2>/dev/null && pwd -P)" || {
    echo "Error: output directory not found: $(dirname -- "$OUTPUT_FILE")" >&2
    exit 1
  }
  OUTPUT_FILE="$OUTPUT_DIR/$(basename -- "$OUTPUT_FILE")"
fi

# A relative home is resolved too, and the commands printed for the user name it
# in full. One that does not exist stays codex's to report.
if [[ -n "${CODEX_HOME:-}" && "$CODEX_HOME" != /* ]]; then
  export CODEX_HOME="$PWD/$CODEX_HOME"
fi

# Resolve codex itself before the resume branch cd's below: PATH lookup happens
# at exec time, so a relative PATH entry would be re-rooted at the new directory
# and could hand the prompt to an entirely different binary.
CODEX_BIN="$(command -v codex)" || {
  echo "Error: codex not found on PATH" >&2
  exit 1
}
[[ "$CODEX_BIN" == /* ]] || CODEX_BIN="$PWD/$CODEX_BIN"

# Where it is set, Rex's codex hook tells the model to run its commands through
# the terminal app.
unset REX_BLOCK

if [[ -n "$DAEMON" ]]; then
  HELPER="$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)/codex-daemon-run.py"
  # The trailing x keeps a newline that ends the directory's name.
  RUN_DIR="$(cd -P -- "${CWD:-.}" && pwd -P && echo x)" || exit 1
  RUN_DIR="${RUN_DIR%$'\n'x}"
  DAEMON_ARGS=(--codex "$CODEX_BIN" --model="$MODEL" --effort="$EFFORT" --sandbox="$SANDBOX" --cwd "$RUN_DIR")
  [[ -n "$TIER" ]] && DAEMON_ARGS+=(--tier "$TIER")
  [[ -n "$NO_SUBAGENTS" ]] && DAEMON_ARGS+=(--no-subagents)
  for path in ${UNIX_SOCKETS[@]+"${UNIX_SOCKETS[@]}"}; do DAEMON_ARGS+=(--unix-socket "$path"); done
  # The helper prints the daemon's socket path, then the session id.
  SETUP="$(python3 "$HELPER" "${DAEMON_ARGS[@]}")" || exit 1
  SOCKET="${SETUP%$'\n'*}"
  THREAD="${SETUP##*$'\n'}"
  EXEC_ARGS=(exec --remote "unix://$SOCKET" --skip-git-repo-check)
  [[ -n "$OUTPUT_FILE" ]] && EXEC_ARGS+=(--output-last-message "$OUTPUT_FILE")
  # Each codex home has its own daemon and sessions.
  HOME_PREFIX=""
  [[ -n "${CODEX_HOME:-}" ]] && HOME_PREFIX="CODEX_HOME='"${CODEX_HOME//\'/\'\\\'\'}"' "
  # A turn outlives its client. Archiving shuts the session and its sub-agents
  # down; unarchiving makes it resumable again.
  stop() {
    trap '' TERM HUP INT
    if [[ -n "${!:-}" ]]; then
      kill -TERM $! 2>/dev/null || true
      wait $! || true
      if "$CODEX_BIN" archive --remote "unix://$SOCKET" "$THREAD" >&2; then
        "$CODEX_BIN" unarchive --remote "unix://$SOCKET" "$THREAD" >&2 ||
          echo "Error: session $THREAD is stopped but archived; to resume it, first run: ${HOME_PREFIX}codex unarchive $THREAD" >&2
      else
        echo "Error: the stop failed; to stop session $THREAD, run: ${HOME_PREFIX}codex archive $THREAD" >&2
      fi
    fi
    exit "$1"
  }
  trap 'stop 143' TERM
  trap 'stop 129' HUP
  trap 'stop 130' INT
  "$CODEX_BIN" "${EXEC_ARGS[@]}" resume "$THREAD" - < "$PROMPT_FILE" &
  STATUS=0
  wait $! || STATUS=$?
  trap - TERM HUP INT
  exit $STATUS
fi

# Build codex argv. Resume iff a session id was given.
CODEX_ARGS=(exec --skip-git-repo-check)
[[ -n "$OUTPUT_FILE" ]] && CODEX_ARGS+=(--output-last-message "$OUTPUT_FILE")
[[ -n "$TIER" ]] && CODEX_ARGS+=(--config "service_tier=\"$TIER\"")
[[ -n "$NO_SUBAGENTS" ]] && CODEX_ARGS+=(--config "agents.enabled=false")
# sandbox_mode goes in every mode: `codex exec resume` has no --sandbox. Among
# this wrapper's own -c overrides, default_permissions wins over sandbox_mode,
# so a read-only run keeps its profile. The mode and the network are separate
# switches, and each mode keeps its own: workspace-write in the
# sandbox_workspace_write table, read-only only in a permission profile
# extending :read-only. approval_policy=never on read-only: under a codex
# config's on-request, the model can ask to run a command outside the sandbox.
CODEX_ARGS+=(--config "sandbox_mode=\"$SANDBOX\"")
# macOS only: on Linux the proxy also cuts localhost, and a socket named to it
# stays closed.
if [[ "$OSTYPE" == darwin* && "$SANDBOX" != "danger-full-access" ]]; then
  SOCKET_RULES=""
  for path in ${UNIX_SOCKETS[@]+"${UNIX_SOCKETS[@]}"}; do SOCKET_RULES+="\"$path\"=\"allow\","; done
  CODEX_ARGS+=(--config "features.network_proxy={enabled=true,domains={\"*\"=\"allow\"},allow_local_binding=true,enable_socks5=false,unix_sockets={${SOCKET_RULES%,}}}")
fi
case "$SANDBOX" in
  workspace-write) CODEX_ARGS+=(--config "sandbox_workspace_write.network_access=true") ;;
  read-only) CODEX_ARGS+=(
      --config "default_permissions=\"$READ_ONLY_PROFILE\""
      --config "permissions.$READ_ONLY_PROFILE.extends=\":read-only\""
      --config "permissions.$READ_ONLY_PROFILE.network.enabled=true"
      --config "approval_policy=\"never\"") ;;
esac
if [[ -n "$SESSION_ID" ]]; then
  # A resumed turn does NOT inherit the session's model or effort. codex reads
  # both from the flags and config in force at resume time, so passing nothing
  # runs the turn on whatever ~/.codex/config.toml happens to say — a different
  # model from the one the session was recorded with, and codex says so itself:
  # "This session was recorded with model X but is resuming with Y". Forward
  # them, so the resumed turn runs on what the caller asked for. `-m` and `-c`
  # are both accepted by `codex exec resume`.
  #
  # The caller must pass -m/-r again to stay on the same model, exactly as with
  # -C below; this script keeps no memory of a session it did not start.
  CODEX_ARGS+=(-m "$MODEL" --config "model_reasoning_effort=$EFFORT")
  # The directory goes to codex by its physical path; without -C, codex runs the
  # turn in the one the session was recorded with.
  if [[ -n "$CWD" ]]; then
    cd -P -- "$CWD"
    CODEX_ARGS+=(-C "$PWD")
  fi
  CODEX_ARGS+=(resume "$SESSION_ID")
else
  CODEX_ARGS+=(-m "$MODEL" --config "model_reasoning_effort=$EFFORT")
  # --sandbox overrides default_permissions, so read-only reaches codex through
  # its profile and the sandbox_mode key alone.
  [[ "$SANDBOX" != "read-only" ]] && CODEX_ARGS+=(--sandbox "$SANDBOX")
  [[ -n "$CWD" ]] && CODEX_ARGS+=(-C "$CWD")
fi

# Hand off to codex. stdout = readable agent answer; stderr = codex banner,
# which includes "session id: <uuid>". Neither is suppressed: the caller
# reads the session id (and any failure) straight from the output,
# so no in-script regex extraction is needed. exec propagates codex's exit
# code unchanged.
exec "$CODEX_BIN" "${CODEX_ARGS[@]}" < "$PROMPT_FILE"
