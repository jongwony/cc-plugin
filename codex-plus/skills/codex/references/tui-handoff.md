# Interactive TUI — a codex run in a terminal the user can see

Two situations open codex's interactive TUI in a terminal the user can see: the user asks
to see or join a run, and a `codex exec` run stops on a request that waits on an answer,
which `codex exec` cannot show. Every other step stays in `codex exec`.

## A new run the user asks to see

- **Launch from the work directory, with the prompt as the first turn**:
  `codex --no-daemon -C <DIR> -m <MODEL> -s <SANDBOX> -a <APPROVAL> -c model_reasoning_effort=<EFFORT> '<prompt>'`.
  Model, effort and sandbox are chosen as SKILL.md, Running a Task, steps 1–2 say. The TUI
  takes the effort only through `-c model_reasoning_effort`, and `-a` takes only
  `on-request` or `never`.
- **Keep the terminal open after codex exits.** codex ends at startup on a flag it
  rejects, and a terminal that closes with it takes the error along.
- **The TUI's status line shows the session id**; record it as SKILL.md step 5 says.

## Computer Use app approval — a `codex exec` run that needs the TUI

- **Signal**: a computer-use call such as `cua.getApp("<App>")` returns
  `Computer Use was not approved to use <App>`, with no prompt shown anywhere.
- **Open the session in a visible terminal**, from the session's directory, with the
  gated call as the only work of the turn:
  `codex --no-daemon resume <SESSION_ID> -m <MODEL> -s <SANDBOX> '<prompt that repeats only the gated call>'`.
  Pass the session's model and sandbox again. After `Allow` the same call returns
  `not approved` again in the headless continuation; after `Always allow` it succeeds
  there and in a new `codex exec` session.
- **The user approves the request in that terminal**, and the gated call runs in the
  TUI turn.
- **Once the gated call has succeeded in the TUI turn, continue headless with the work
  after it**: resume the session with
  `codex-run.sh -S <SESSION_ID>` as SKILL.md step 6 says. A session using
  `auto_review` keeps it through this hand-off, so the resumed run's escalation
  requests still go to it.

## Either way

- **On the way in, the TUI may first show `Hooks need review`.** `Continue without
  trusting (hooks won't run)` goes on to the turn, leaves the hook trust in
  `config.toml` as it was, and the hooks fail with `hook approval required`. Trusting
  them is the user's call.
- **Quit the TUI with `/quit`.** With `--no-daemon` the TUI process holds the session's
  lock (`$CODEX_HOME/thread-writer-locks/<SESSION_ID>.lock`), and quitting removes it.
  Without `--no-daemon`, the shared `codex app-server --managed-daemon` keeps the lock
  after the TUI quits, and the next resume fails with
  `thread <SESSION_ID> already has an active writer`.
