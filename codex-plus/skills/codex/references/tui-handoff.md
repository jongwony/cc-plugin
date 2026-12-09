# Interactive hand-off — a `codex exec` run that needs the TUI

`codex exec` cannot show a request that waits on an answer in a terminal. Where a run
stops on one, open the same session in codex's interactive TUI, in a terminal the user
can see, for that one step; every other step stays in `codex exec`.

## Computer Use app approval

- **Signal**: a computer-use call such as `cua.getApp("<App>")` returns
  `Computer Use was not approved to use <App>`, with no prompt shown anywhere. The
  approval is an MCP elicitation, and exec has no surface for it.
- **Open the session in a visible terminal**, with the gated call as the only work of
  the turn:
  `codex --no-daemon resume <SESSION_ID> -m <MODEL> -s <SANDBOX> -C <DIR> '<prompt that repeats only the gated call>'`.
  Pass the model, sandbox and directory again, as for any resume (SKILL.md step 6).
- **The user answers the request in that terminal.**
- **Quit the TUI with `/quit`.** With `--no-daemon` the TUI process holds the session's
  lock (`$CODEX_HOME/thread-writer-locks/<SESSION_ID>.lock`), and quitting removes it.
  Without `--no-daemon`, the shared `codex app-server --managed-daemon` keeps the lock
  after the TUI quits, and the next resume fails with
  `thread <SESSION_ID> already has an active writer`.
- **Continue headless**: `codex-run.sh -S <SESSION_ID>` with the same `-m`, `-r`, `-s`,
  `-C` and `-t`. The approved call then succeeds in the resumed session; an approval
  given for always also holds in a new `codex exec` session.
- **On the way in, the TUI may first show `Hooks need review`.** `Continue without
  trusting (hooks won't run)` goes on to the turn, leaves the hook trust in
  `config.toml` as it was, and the hooks fail with `hook approval required`. Trusting
  them is stored in `config.toml`, so it is the user's call.
