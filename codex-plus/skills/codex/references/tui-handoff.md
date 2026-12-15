# A codex session in a terminal the user can see

## A run the user asks to see or join

- **Start or resume it as SKILL.md says, with `--daemon`.** The wrapper sets the session
  up on codex's shared daemon and hands the turn to `codex exec --remote`, which waits for
  it as for any other run. A run started without `--daemon` cannot be opened until it
  ends. Computer-use work runs without `--daemon` (the next section).
- **The daemon must already be running**; otherwise the wrapper exits 1 and names
  `codex app-server daemon start`, which the user runs in their own terminal.
- **The user opens it with `codex resume <SESSION_ID>`, or from the list in `codex agents`**,
  in any terminal; the id is in the `.err` file as soon as the session exists. Closing that
  terminal leaves the run going.
- **SIGTERM, SIGINT or SIGHUP to the wrapper interrupts the run**; SIGKILL does not.
- **The session keeps the settings the wrapper gave it as soon as it is set up**, even when
  no turn runs. After a read-only run, once the daemon unloads the session (about a minute
  after its last run), a bare `codex resume <SESSION_ID>` fails with
  `Could not load saved permission profile codex_plus_read_only`; `codex-run.sh -S`, with or
  without `--daemon`, still resumes it.
- **A resume exits 1 when the session has a turn running**, or when the daemon reports
  that the session kept its own sandbox, approval, model, directory or effort, as a session
  another client such as a terminal has open does.

### Where `--daemon` options differ from a run without it

- **A resume keeps the session's approval policy, sub-agent setting and service tier
  where its flag is left off**: after a `-s read-only --no-subagents` run, a
  `-s workspace-write` resume ran with approval `never` and without sub-agents, and a
  `-t fast` carried to a resume without `-t`. Model, effort, sandbox and directory
  follow SKILL.md step 6.
- **`--no-subagents` is not applied on a session another client, such as a terminal,
  has open.**
- **A request that needs a person's approval is refused**: `codex exec` does not wait for
  an answer, so a session whose approvals go to the user rejects the escalation.
- **The run's commands get the daemon's environment**, not what is exported to the
  wrapper.
- **The banner's `model:`, `reasoning effort:` and `sandbox:` lines are what the daemon
  reported when the session was set up**; codex prints no `warning:` line for a service
  tier it drops.

## Computer Use app approval — a `codex exec` run that needs the TUI

`codex exec` cannot show this request. Open the same session in codex's interactive TUI
for that one step; every other step stays in `codex exec`. This section is for a session
that never ran with `--daemon`.

- **Signal**: a computer-use call such as `cua.getApp("<App>")` returns
  `Computer Use was not approved to use <App>`, with no prompt shown anywhere.
- **Open the session in a visible terminal**, from the session's directory, with the
  gated call as the only work of the turn:
  `codex --no-daemon resume <SESSION_ID> -m <MODEL> -s <SANDBOX> '<prompt that repeats only the gated call>'`.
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
