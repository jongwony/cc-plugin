# Interactive TUI — a codex run in a terminal the user can see

Two situations open codex's interactive TUI in a terminal the user can see: the user asks
for a new run there, and a `codex exec` run stops on a request that waits on an answer,
which `codex exec` cannot show. Every other step stays in `codex exec`.

## A new run the user asks to see

- **Launch from the work directory, with the prompt as the first turn**:
  `codex --no-daemon -C <DIR> -m <MODEL> -s <SANDBOX> -a on-request -c model_reasoning_effort=<EFFORT> -c service_tier=<TIER> -c sandbox_workspace_write.network_access=true -- "$(cat <prompt file>)"`.
  Model, effort, tier, sandbox and the prompt file come from SKILL.md, Running a Task,
  steps 1–3; leave `-c service_tier` out where step 1 gives no tier. Unlike the wrapper's,
  a `-s read-only` run launched this way has no network.
- **Keep the terminal open after codex exits.** codex ends at startup on a flag it
  rejects, and a terminal that closes with it takes the error along.
- **The session id is the `id` of the run's line in `$CODEX_HOME/session_index.jsonl`**,
  there while the TUI is open; codex also prints it when the TUI quits. Record it as
  SKILL.md step 5 says.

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
- **Once the gated call has succeeded in the TUI turn and the TUI has been quit (Either
  way, below), continue headless with the work after it**: resume the session with
  `codex-run.sh -S <SESSION_ID>` as SKILL.md step 6 says. A session using
  `auto_review` keeps it through this hand-off, so the resumed run's escalation
  requests still go to it.

## Either way

- **On the way in, the TUI may first show `Hooks need review`.** `Continue without
  trusting (hooks won't run)` goes on to the turn, leaves the hook trust in
  `config.toml` as it was, and the hooks fail with `hook approval required`. Trusting
  them is the user's call.
- **A headless resume waits until the TUI has been quit with `/quit`**; a new run is the
  user's to quit. With `--no-daemon` the TUI process holds the session's
  lock (`$CODEX_HOME/thread-writer-locks/<SESSION_ID>.lock`), and quitting removes it.
  Without `--no-daemon`, the shared `codex app-server --managed-daemon` keeps the lock
  after the TUI quits, and the next resume fails with
  `thread <SESSION_ID> already has an active writer`.
