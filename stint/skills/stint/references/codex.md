# When Codex is on either end

Read this when a Codex session is the creator, or when a Claude session must
reach a Codex thread. SKILL.md is written for a Claude Code creator; this file
carries what changes when the creator holds shell but no tool.

- **What divides the boundary is tool versus shell.** A tool is Claude Code's
  alone; a CLI command is not. `ListAgents`, `SendMessage` and `RemoteTrigger`
  are tools — and `RemoteTrigger` is also off inside any cloud session. The
  spawn line, `--remote-control`, `claude agents --json`, `logs`, `attach`,
  `stop`, `rm`, `claude -p --cloud` and reading the session registry are shell,
  and Codex reaches them.
- **From Codex, the independent-session route is the `--bg` spawn line.** It
  needs no terminal, and it covers the self-round wake, whose only requirement
  is a session that runs. `claude --cloud` cannot create a session from Codex:
  creating one requires an interactive terminal.
- **A `--bg` spawn does not retire on its own.** Its session goes idle after
  the turn, but its job stays until `claude rm` — so a Codex-driven
  launch names who runs `claude rm` once its work is done: the brief, or the
  Codex creator after its launch check (`references/harness.md`).
- **`claude -p "<msg>" --cloud <session_id|url>` sends one message to a cloud
  session that already exists** and returns without waiting for the reply.
  `claude -p "<task>" --environment <ccpool_…>` creates one headlessly, but only
  on a self-hosted pool.
- **A Codex-driven launch is fire-and-forget.** Drop the handshake clause from
  the brief — the creator is not a peer and the worker has no one to ACK.
- **Verify the launch with `claude agents --json`**: the row under the returned
  jobId is live and carries the expected name. That check replaces the ACK.

## Address an existing session by its receiving runtime

### Codex thread

`codex agents` opens the picker. CLI 0.179.0 has no `agents --json`.
For structured results, [App Server](https://developers.openai.com/codex/app-server/)
provides `thread/list` for stored threads, `thread/read` for one thread and
`thread/loaded/list` for IDs in that server's memory. Check status on the
server managing the thread. A stored row alone says nothing about activity.

For a local inventory, this read-only query worked on 0.179.0:

```sh
sqlite3 -readonly -json "${CODEX_HOME:-$HOME/.codex}/state_5.sqlite" \
  'SELECT id, title, model, cwd FROM threads WHERE archived = 0 ORDER BY updated_at DESC LIMIT 20'
```

From either shell, `codex queue --thread <UUID> --message "<text>"` queues
the message for the thread's next turn. Add `--resume` to request a wake.
A successful queue can still print a resume warning. Check the thread for
progress before reporting that work resumed.

### Claude Code session

Claude peers use `SendMessage`. From Codex, match the intended account,
session ID, job and status in `claude agents --json`. For a stopped session
follow SKILL.md §Resuming. For a live, idle background job, AIward uses
[interactive resume](https://code.claude.com/docs/en/sessions#resume-a-running-background-session)
in a terminal under that account from the job's working directory:

```sh
claude --resume <sessionId> "<message>"
```

The receipt `Sent your prompt to the background session (<job>)` confirms
acceptance by that job. A message from another agent carries no user approval.
