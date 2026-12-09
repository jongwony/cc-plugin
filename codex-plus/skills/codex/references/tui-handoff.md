# Interactive hand-off — a `codex exec` run that needs the TUI

`codex exec` cannot show a request that waits on an answer in a terminal. Where a run
stops on one, open the same session in codex's interactive TUI, in a terminal the user
can see, for that one step; every other step stays in `codex exec`.

## Computer Use app approval

- **Signal**: a computer-use call such as `cua.getApp("<App>")` returns
  `Computer Use was not approved to use <App>`, with no prompt shown anywhere.
- **Open the session in a visible terminal**, from the session's directory, with the
  gated call as the only work of the turn:
  `codex --no-daemon resume <SESSION_ID> -m <MODEL> -s <SANDBOX> -c 'approvals_reviewer="user"' '<prompt that repeats only the gated call>'`.
  Pass the session's model and sandbox again.
- **On the way in, the TUI may first show `Hooks need review`.** `Continue without
  trusting (hooks won't run)` goes on to the turn, leaves the hook trust in
  `config.toml` as it was, and the hooks fail with `hook approval required`. Trusting
  them is stored in `config.toml`, so it is the user's call.
- **The user answers the request in that terminal**, and the gated call runs in the
  TUI turn.
- **Quit the TUI with `/quit`.** With `--no-daemon` the TUI process holds the session's
  lock (`$CODEX_HOME/thread-writer-locks/<SESSION_ID>.lock`), and quitting removes it.
  Without `--no-daemon`, the shared `codex app-server --managed-daemon` keeps the lock
  after the TUI quits, and the next resume fails with
  `thread <SESSION_ID> already has an active writer`.
- **Continue headless with the work after the gated call**: resume the session with
  `codex-run.sh -S <SESSION_ID>` as SKILL.md step 6 says. An approval given for always
  holds there and in a new `codex exec` session: the same call succeeds in both.
- **The session keeps `user` as its approval reviewer.** `codex exec` on it prints
  ``WARNING: This thread is configured to ask a human for approval. `codex exec` runs non-interactively and immediately rejects approval requests it receives.``;
  a new `codex exec` session prints no such warning. A later step that needs an
  approval runs in a new `codex exec` session, whose prompt carries what that step
  needs from this session; an app not yet approved returns the Signal there as well.
