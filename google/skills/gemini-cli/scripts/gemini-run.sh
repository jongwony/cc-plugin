#!/bin/bash
# gemini-run.sh — headless Gemini CLI wrapper: one prompt file in, answer +
# token counts + session id out. Run with -h for usage.

set -euo pipefail
CDPATH=
# A descriptor the caller closed counts as output discarded.
true >&2 || exec 2>/dev/null
{ true 2>&1; } 2>/dev/null || exec >/dev/null

APPROVAL="plan"
MODEL=""
CWD=""
RESUME_ID=""
TIMEOUT=0
ANY_AUTH=0
PROMPT_FILE=""
# Seconds between SIGTERM and SIGKILL when a run is stopped.
readonly KILL_GRACE=5

usage() {
  cat <<'USAGE'
Usage: gemini-run.sh -m MODEL [options] <prompt_file>

Options:
  -m, --model MODEL       Model id (required; no default)
  -a, --approval MODE     plan|default|auto_edit|yolo (default: plan — read-only
                          tools; web search is available in plan)
  -C, --cwd DIR           Directory gemini runs in. Sessions are stored per
                          directory, so pass the same DIR again when resuming
  -S, --session-id UUID   Resume this session (a UUID this script printed).
                          Without -S a new session starts under a fresh UUID
  -t, --timeout SECONDS   Stop the CLI after SECONDS; exit 124 (default: none).
                          Bounds the CLI's run, not the delivery of its output
      --any-auth          Run even when a settings file selects an auth method
                          other than the API key (see references/auth.md)
  -h, --help              Show this help

The prompt file is fed to gemini on stdin. Requires GEMINI_API_KEY in the
environment, and `gemini` and `node` on PATH.

State: the CLI's settings and sessions live under $GEMINI_CLI_HOME/.gemini.
Unset, GEMINI_CLI_HOME defaults to ~/.local/state/gemini-cli-skill,
created with settings that select the API key. Keep the same GEMINI_CLI_HOME
across a session's runs.

Output (stdout):
  the model's answer
  TOKENS <model>: <the CLI's token counts for that model, as JSON>
  SESSION_ID: <uuid>       only after a successful run whose session was stored;
                           a failed or timed-out run prints none
Output (stderr), on success too:
  what the CLI wrote to stderr, or to stdout before its JSON result, and all
  of its stdout when a run names no error and either fails or yields no answer;
  its warnings as "Warning: <text>"; and why a run failed. Delivered before
  stdout, so a caller that pipes both reads them at the same time
Exit status: gemini's own when it fails, 1 when it exits 0 but reports an
error or gives no JSON result, or when this script's output, stderr included,
could not be written, 124 on timeout, 128+N when this script is stopped by
signal N, which discards what the CLI wrote.
USAGE
  exit "${1:-0}"
}

need() { [[ $# -ge 2 && -n "$2" ]] || { echo "Error: $1 requires a non-empty value" >&2; usage 1; }; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    -m|--model) need "$@"; MODEL="$2"; shift 2 ;;
    -a|--approval) need "$@"; APPROVAL="$2"; shift 2 ;;
    -C|--cwd) need "$@"; CWD="$2"; shift 2 ;;
    -S|--session-id) need "$@"; RESUME_ID="$2"; shift 2 ;;
    -t|--timeout) need "$@"; TIMEOUT="$2"; shift 2 ;;
    --any-auth) ANY_AUTH=1; shift ;;
    -h|--help) usage 0 ;;
    -*) echo "Unknown option: $1" >&2; usage 1 ;;
    *) [[ -z "$PROMPT_FILE" ]] || { echo "Error: only one prompt file is accepted" >&2; usage 1; }; PROMPT_FILE="$1"; shift ;;
  esac
done

[[ -n "$MODEL" ]] || { echo "Error: -m MODEL is required" >&2; usage 1; }
[[ -n "$PROMPT_FILE" && -f "$PROMPT_FILE" ]] || { echo "Error: prompt file not found: ${PROMPT_FILE:-<none>}" >&2; exit 1; }
[[ "$TIMEOUT" =~ ^[0-9]+$ ]] || { echo "Error: --timeout takes whole seconds" >&2; exit 1; }
TIMEOUT=$((10#$TIMEOUT))
readonly UUID_RE='^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
[[ -z "$RESUME_ID" || "$RESUME_ID" =~ $UUID_RE ]] || { echo "Error: -S takes a session UUID" >&2; exit 1; }
[[ -n "${GEMINI_API_KEY:-}" ]] || { echo "Error: GEMINI_API_KEY is not set" >&2; exit 1; }

# Resolve everything path-like before the cd below, so a relative PATH entry or
# prompt path cannot re-resolve against the new directory.
abs_bin() { local p; p="$(command -v "$1")" || return 1; [[ "$p" == /* ]] || p="$PWD/$p"; printf '%s' "$p"; }
GEMINI_BIN="$(abs_bin gemini)" || { echo "Error: gemini not found on PATH" >&2; exit 1; }
NODE_BIN="$(abs_bin node)" || { echo "Error: node not found on PATH" >&2; exit 1; }
PROMPT_FILE="$(cd -P -- "$(dirname -- "$PROMPT_FILE")" && pwd -P)/$(basename -- "$PROMPT_FILE")"

# Unset GEMINI_CLI_HOME → the skill's own state dir, whose settings select the API key.
if [[ -z "${GEMINI_CLI_HOME:-}" ]]; then
  GEMINI_CLI_HOME="$HOME/.local/state/gemini-cli-skill"
  mkdir -p -- "$GEMINI_CLI_HOME/.gemini"
  [[ -f "$GEMINI_CLI_HOME/.gemini/settings.json" ]] ||
    printf '%s\n' '{"security":{"auth":{"selectedType":"gemini-api-key"}}}' >"$GEMINI_CLI_HOME/.gemini/settings.json"
fi
export GEMINI_CLI_HOME
[[ -n "$CWD" ]] && cd -P -- "$CWD"

STATE_DIR="$GEMINI_CLI_HOME/.gemini"

# Fail closed on auth: in headless mode an auth method selected in a settings
# file wins over GEMINI_API_KEY, and a cached sign-in then succeeds silently
# under that account. Check each settings file the CLI documents.
if [[ "$ANY_AUTH" == 0 ]]; then
  if [[ "$(uname)" == Darwin ]]; then
    SYSTEM_SETTINGS="${GEMINI_CLI_SYSTEM_SETTINGS_PATH:-/Library/Application Support/GeminiCli/settings.json}"
  else
    SYSTEM_SETTINGS="${GEMINI_CLI_SYSTEM_SETTINGS_PATH:-/etc/gemini-cli/settings.json}"
  fi
  MISMATCH="$("$NODE_BIN" -e '
    const fs = require("fs");
    for (const f of process.argv.slice(1)) {
      let t; try { t = fs.readFileSync(f, "utf8"); } catch (_) { continue; }
      const m = t.match(/"selectedType"\s*:\s*"([^"]+)"/);
      if (m && m[1] !== "gemini-api-key") console.log(f + ": " + m[1]);
    }' "$STATE_DIR/settings.json" "$PWD/.gemini/settings.json" "$SYSTEM_SETTINGS")"
  if [[ -n "$MISMATCH" ]]; then
    echo "Error: a settings file selects an auth method other than the API key, which would override GEMINI_API_KEY:" >&2
    echo "$MISMATCH" >&2
    echo "See references/auth.md, or pass --any-auth to run with it anyway." >&2
    exit 1
  fi
fi

if [[ -n "$RESUME_ID" ]]; then
  SESSION="$(printf '%s' "$RESUME_ID" | tr 'A-Z' 'a-z')"
  SESSION_ARGS=(--resume "$SESSION")
else
  SESSION="$(uuidgen 2>/dev/null || "$NODE_BIN" -e 'console.log(require("crypto").randomUUID())')"
  SESSION="$(printf '%s' "$SESSION" | tr 'A-Z' 'a-z')"
  SESSION_ARGS=(--session-id "$SESSION")
fi

# The CLI stores a session under its state dir; only a stored one resumes.
session_stored() {
  local f
  while IFS= read -r f; do
    grep -q -- "$SESSION" "$f" 2>/dev/null && return 0
  done < <(find "$STATE_DIR/tmp" -type f -name "*${SESSION:0:8}*" 2>/dev/null)
  return 1
}

OUT="$(mktemp)"; ERR="$(mktemp)"
PID=""
PARSER=""
stop_group() {
  [[ -n "$PID" ]] || return 0
  kill -TERM -- "-$PID" 2>/dev/null || true
  local i
  for ((i = 0; i < KILL_GRACE * 10; i++)); do
    kill -0 -- "-$PID" 2>/dev/null || return 0
    sleep 0.1
  done
  kill -KILL -- "-$PID" 2>/dev/null || true
}
stop_parser() { [[ -z "$PARSER" ]] || kill -TERM "$PARSER" 2>/dev/null || true; }
trap 'stop_group; stop_parser; rm -f "$OUT" "$ERR"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

# Job control gives gemini and everything it spawns a process group of their
# own, so a stop reaches the whole tree. The prompt goes in on stdin and -p
# carries nothing: no prompt text is read as an option or placed in argv.
set -m
"$GEMINI_BIN" --skip-trust --approval-mode "$APPROVAL" -m "$MODEL" -o json \
  "${SESSION_ARGS[@]}" -p "" <"$PROMPT_FILE" >"$OUT" 2>"$ERR" &
PID=$!
set +m

TIMED_OUT=0
if (( TIMEOUT > 0 )); then
  START=$SECONDS
  while kill -0 "$PID" 2>/dev/null; do
    if (( SECONDS - START >= TIMEOUT )); then TIMED_OUT=1; stop_group; break; fi
    sleep 1
  done
fi
set +e; wait "$PID" 2>/dev/null; STATUS=$?; set -e
stop_group
PID=""

TIMED_OUT_AFTER=""
if [[ "$TIMED_OUT" == 1 ]]; then STATUS=124; TIMED_OUT_AFTER="$TIMEOUT"; fi
STORED_SESSION=""
if [[ "$STATUS" == 0 ]] && session_stored; then STORED_SESSION="$SESSION"; fi

# Runs in the background, in this script's process group.
"$NODE_BIN" -e '
const fs = require("fs");
const [out, err, status, timedOutAfter, session] = process.argv.slice(1);
const raw = fs.readFileSync(out, "utf8");
// The CLI result is all of stdout, or all of it from the first line that starts
// with "{", and has an error or a string response.
let d = null, outside = "";
try { d = JSON.parse(raw); } catch (_) {
  const i = raw.search(/^\{/m);
  if (i >= 0) { try { d = JSON.parse(raw.slice(i)); outside = raw.slice(0, i); } catch (_) {} }
}
if (!d?.error && typeof d?.response !== "string") d = null;
const named = d?.error;
const response = typeof d?.response === "string" ? d.response : "";
const answered = response.trim();
const failed = !d || named || Number(status) !== 0;
process.exitCode = Number(status) !== 0 ? Number(status) : failed ? 1 : 0;

let notes = "";
const note = (t) => { if (t.trim()) notes += t.endsWith("\n") ? t : t + "\n"; };
note(fs.readFileSync(err, "utf8"));
note(named || (answered && !failed) ? outside : raw);
if (named) note(JSON.stringify(named));
else if (failed && !timedOutAfter) note("Error: the CLI exited " + status + (Number(status) === 0 ? " without a JSON result" + (raw.trim() ? "; what it printed is above" : "") : ""));
for (const w of d?.warnings || []) note("Warning: " + w);
if (!failed && !answered) note("Warning: the CLI returned an empty answer");
if (timedOutAfter) note("Error: timed out after " + timedOutAfter + "s");

let answer = response ? response + "\n" : "";
const models = d?.stats?.models || {};
for (const [m, s] of Object.entries(models)) answer += "TOKENS " + m + ": " + JSON.stringify(s.tokens || s) + "\n";

// Resolves once the text is delivered, to the error where it was not.
const send = (stream, text) => new Promise((resolve) => {
  const done = (e) => resolve(e?.code === "EBADF" ? null : e); // EBADF: closed by the caller
  if (!text) return done();
  if (!fs.fstatSync(stream.fd).isFile()) return stream.write(text, done);
  try { fs.writeFileSync(stream.fd, text); done(); } catch (e) { done(e); }
});
// A failed write on one stream leaves the other stream and a non-zero status as they are.
for (const stream of [process.stdout, process.stderr]) stream.on("error", () => {});
const writeFailed = () => { if (!process.exitCode) process.exitCode = 1; };
(async () => {
  if (await send(process.stderr, notes)) writeFailed();
  if (!process.exitCode && session) answer += "SESSION_ID: " + session + "\n";
  const lost = await send(process.stdout, answer);
  if (lost) {
    writeFailed();
    await send(process.stderr, "Error: the output could not be written: " + lost.message + "\n");
  }
})();
' "$OUT" "$ERR" "$STATUS" "$TIMED_OUT_AFTER" "$STORED_SESSION" &
PARSER=$!
set +e; wait "$PARSER" 2>/dev/null; RC=$?; set -e
PARSER=""
exit "$RC"
