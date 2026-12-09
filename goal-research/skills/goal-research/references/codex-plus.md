# Codex Invocation through codex-plus

One realization of the handoff on codex. It is platform realization, not contract: the contract
stays in `SKILL.md`. The run goes through the codex-plus plugin — the wrapper of its active
install launches and resumes the session, and the session's own rollout file is the tool record.
The wrapper's absolute path is `scripts/codex-run.sh` two levels above the base directory the
codex-plus `codex` skill announces when this session invokes it, before Launch and again whenever
that path is no longer in context, only to locate the wrapper: this reference's Launch and Continue
govern the run, not that skill's Running a Task. Each command below sets `codex_run` to that path
itself, since shell state does not carry between calls. This session runs
the wrapper itself, each pass in the background (`run_in_background`), Launch's included; the
options are the wrapper's, checked against `"$codex_run" -h`.

## Launch

Write the brief to a file in a run directory of this session's own, one per thread, and launch with
the working directory every later pass will use.

```bash
codex_run=<absolute path to codex-run.sh>
"$codex_run" -m "$model" -r "$effort" -C "$work_dir" -o "$run_dir/p0.last.txt" \
  "$run_dir/brief.txt" > "$run_dir/p0.stdout.txt" 2> "$run_dir/p0.stderr.txt"
```

The session id is the `session id: <uuid>` line in
`p0.stderr.txt`.

## Continue

The goal turn follows the codex-plus `codex` skill's Goal Requests, with the goal condition as its
intention and inquire named without its `$`.

```bash
codex_run=<absolute path to codex-run.sh>
"$codex_run" -S "$thread_id" -m "$model" -r "$effort" -C "$work_dir" \
  -o "$run_dir/p$pass.last.txt" "$run_dir/message-$pass.txt" \
  > "$run_dir/p$pass.stdout.txt" 2> "$run_dir/p$pass.stderr.txt"
```

The host's background limit can stop a pass, which ends it without a return (`SKILL.md` Phase 3). A pass that has stopped progressing is this session's to stop. Stopping a pass in flight ends the `codex` process whose arguments carry that
thread's run directory; the pass's session id stays in its stderr file.

## Read

The thread's tool record is its rollout file, which every resumed
pass appends to, found by session id:

```bash
rollout=$(find -H "${CODEX_HOME:-$HOME/.codex}/sessions" -name "rollout-*-$thread_id.jsonl")
```

A run the thread spawned writes its own rollout under the same `sessions` directory; its first line
names the parent at `session_meta.payload.source.subagent.thread_spawn.parent_thread_id`. The
verifier reads these rollouts with the thread's (`SKILL.md` Phase 3).

## Tavily

The run reaches Tavily through the MCP server codex is configured with, and whether Tavily is
available shows in the run's own Tavily calls. The configuration and the credentials it holds are
not part of the research or the check, so they stay unread. The wrapper takes no MCP overrides,
which keeps the server URL and its credentials out of the process arguments.
