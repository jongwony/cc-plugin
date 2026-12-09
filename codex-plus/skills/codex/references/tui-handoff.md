# Interactive hand-off — a `codex exec` run that needs the TUI

`codex exec` cannot show a request that waits on an answer in a terminal. Where a run
stops on one, open the same session in codex's interactive TUI, in a terminal the user
can see, for that one step; every other step stays in `codex exec`.

## Computer Use app approval

- **Signal**: a computer-use call such as `cua.getApp("<App>")` returns
  `Computer Use was not approved to use <App>`, with no prompt shown anywhere.
- **Open the session in a visible terminal**, from the session's directory, with the
  gated call as the only work of the turn:
  `codex --no-daemon resume <SESSION_ID> -m <MODEL> -s <SANDBOX> '<prompt that repeats only the gated call>'`.
  Pass the session's model and sandbox again.
- **On the way in, the TUI may first show `Hooks need review`.** `Continue without
  trusting (hooks won't run)` goes on to the turn, leaves the hook trust in
  `config.toml` as it was, and the hooks fail with `hook approval required`. Trusting
  them is the user's call.
- **The user approves the request in that terminal**, and the gated call runs in the
  TUI turn. `Allow` approves that call only, and the same call returns `not approved`
  again in the headless run after it; after `Always allow` it succeeds there and in a new
  `codex exec` session. Where the work after it uses the same app again, tell the user it
  needs `Always allow`.
- **Quit the TUI with `/quit`.** With `--no-daemon` the TUI process holds the session's
  lock (`$CODEX_HOME/thread-writer-locks/<SESSION_ID>.lock`), and quitting removes it.
  Without `--no-daemon`, the shared `codex app-server --managed-daemon` keeps the lock
  after the TUI quits, and the next resume fails with
  `thread <SESSION_ID> already has an active writer`.
- **Once the gated call has succeeded in the TUI turn, continue headless with the work
  after it**: resume the session with
  `codex-run.sh -S <SESSION_ID>` as SKILL.md step 6 says. The session keeps the
  reviewer the codex config names, so the resumed run's escalation requests go to it
  as before.
