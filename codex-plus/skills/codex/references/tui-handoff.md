# A codex session in a terminal the user can see

## A run the user asks to see or join

- **Start the run with `--daemon`**, unless SKILL.md keeps it off. A run started without
  it cannot be opened until it ends.
- **The daemon must already be running**; otherwise the wrapper exits 1 and names the
  command that starts it, which the user runs in their own terminal.
- **The user can also open the run from the list in `codex agents`.** Closing the terminal
  leaves the run going.
- **To stop the run, stop the wrapper** (TaskStop, or SIGTERM to it). That shuts the
  session down with everything in it: its turn, its commands, its sub-agents and what the
  user had running there. The session can be resumed afterwards.
  An open terminal reloads it with the user's own codex settings and keeps a queued
  message in the input box, unsent; one open on a read-only run cannot reload it.
- **After a stop, read the end of the `.err` file**: an `Error:` line there means the stop
  did not finish, and names the command that finishes it. SIGKILL to the wrapper stops
  nothing and leaves no line.
- **When the run ends by itself, on a failure too, the wrapper stops nothing**: codex goes
  on with a message the user queued in the terminal. Where `codex exec` failed while its
  turn was still going, that turn goes on in the session.

### Where `--daemon` options differ from a run without it

- **A request for a person's approval is refused, with a terminal open too**, except one
  from a `prompt-user` rule, which goes to the open terminal.
- **Under codex's default features the session runs multi-agent v1**, where a run without
  `--daemon` gets v2.
- **The run's commands and codex's hooks get the daemon's environment**, not what is
  exported to the wrapper. On a daemon that carries `REX_BLOCK`, the Rex terminal app's
  hook tells the model to run its commands through `rex`. A sandboxed run is refused
  there. Before a `-s danger-full-access` run, check with
  `ps eww -p "$(lsof -t <socketPath>)" | grep -c REX_BLOCK=`, its `socketPath` from
  `codex app-server daemon version`; where it prints 1, have the user restart the daemon
  with `env -u REX_BLOCK codex app-server daemon restart`, which interrupts the runs in
  progress on it.
- **The banner's `model:`, `reasoning effort:` and `sandbox:` lines are what the daemon
  reported when the session was set up**.

## Computer Use app approval — a `codex exec` run that needs the TUI

`codex exec` cannot show this request. Open the same session in codex's interactive TUI
for that one step; every other step stays in `codex exec`. This section is for a session
that never ran with `--daemon`.

- **Signal**: a computer-use call such as `cua.getApp("<App>")` returns
  `Computer Use was not approved to use <App>`, with no prompt shown anywhere.
- **Open the session in a visible terminal**, from the session's directory, with the
  gated call as the only work of the turn:
  `env -u REX_BLOCK codex --no-daemon resume <SESSION_ID> -m <MODEL> -s <SANDBOX> '<prompt that repeats only the gated call>'`.
  Pass the session's model and sandbox again. After `Allow` the same call returns
  `not approved` again in the headless continuation; after `Always allow` it succeeds
  there and in a new `codex exec` session.
- **On the way in, the TUI may first show `Hooks need review`.** `Continue without
  trusting (hooks won't run)` goes on to the turn, leaves the hook trust in
  `config.toml` as it was, and the hooks fail with `hook approval required`. Trusting
  them is the user's call.
- **The user approves the request in that terminal**, and the gated call runs in the
  TUI turn.
- **Quit the TUI with `/quit`.** With `--no-daemon` the TUI process holds the session's
  lock (`$CODEX_HOME/thread-writer-locks/<SESSION_ID>.lock`), and quitting removes it.
  Without `--no-daemon`, the shared `codex app-server --managed-daemon` keeps the lock
  after the TUI quits, until it unloads the idle session about a minute later; a resume in
  that time fails with `thread <SESSION_ID> already has an active writer`.
- **Once the gated call has succeeded in the TUI turn, continue headless with the work
  after it**: resume the session with
  `codex-run.sh -S <SESSION_ID>` as SKILL.md step 6 says. A session using
  `auto_review` keeps it through this hand-off, so the resumed run's escalation
  requests still go to it.
