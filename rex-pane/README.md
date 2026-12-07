# rex-pane

A Claude Code mod that opens the other side of `/fork` and `/branch` in a new
Rex pane beside the session that ran the command. The built-in commands run
unchanged, and nothing extra is added to the conversation.

- After `/fork`, the new pane runs `claude attach <id>`: the background session
  `/fork` started. It takes focus when you are at the pane it opens beside.
- After `/branch`, the new pane runs `claude --resume <original session id>`: the
  conversation as it was before the branch. The pane you typed in moves onto the
  new branch (built-in behaviour) and keeps focus; the new pane never takes focus.

A **background session** below is a session the Claude daemon runs (started by
`/fork` or `--bg`) and you view through `claude agents` or `claude attach`. It has
no pane of its own. The mod counts a session as one only when its own session
registry entry says so: `<CLAUDE_CONFIG_DIR or ~/.claude>/sessions/<CLAUDE_PID>.json`
names this process, has kind `bg`, and has the job id `CLAUDE_JOB_DIR` names
(`…/jobs/<8 hex>`). The entry is keyed by process, so a `/branch` that moves the
conversation to a new id does not change it. A `claude -p` or a tool shell started
inside a background session inherits `CLAUDE_JOB_DIR` but is another process, so it
does not count.

## Requirements

- Claude Code with function hooks (mods).
- Rex, Superlogical's free terminal (bundle id `com.superlogical.rex`).
  Download the macOS app from <https://www.superlogical.com>
  ([announcement](https://www.superlogical.com/updates/rex-available-to-everyone)).
  The app includes the Rex server and the `rex` CLI, which every Rex terminal has
  on its `PATH` (`REX_BIN_DIR`). The mod uses the `rex` in `REX_BIN_DIR`, else the
  one at the app's standard location
  (`~/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex`),
  else the one on the Claude process's `PATH`. Check with `command -v rex` in a
  Rex pane.
- `claude` on the `PATH` of the login shell Rex starts new panes with, without its
  interactive configuration: Rex reads the login environment (`~/.zprofile`,
  `~/.zshenv`) but not `~/.zshrc`. Check with `zsh -lc 'command -v claude'` (or
  your login shell's equivalent).
- macOS `lsappinfo`, which reads the front app, for two checks: finding the pane
  viewing a background session, which needs it, and the focus check beside a
  session's own pane, whose front-app part alone is skipped without it (focus
  still needs that pane to be the focused pane of its session's active window).
  Otherwise a session running in its own pane needs only Rex.
- The engine's `CLAUDE_PID` (from `$.process.hookEnv()`): without it neither a
  session's own pane nor its registry entry can be told, and nothing opens.

## Install

The marketplace's install-all script leaves this plugin out, since it needs Rex.
Install it deliberately:

```bash
claude plugin marketplace add jongwony/cc-plugin
claude plugin marketplace update cc-plugin
claude plugin install rex-pane@cc-plugin
```

The update step matters where the marketplace was added before `rex-pane`
existed: `add` keeps that older checkout.

An existing install is not moved to a newer version by `install`; update it:

```bash
claude plugin marketplace update cc-plugin
claude plugin update rex-pane@cc-plugin
```

Then `/reload-plugins` in each running session, and restart background sessions:
they keep the hooks they loaded until they restart.

## Domain

Every `rex` call passes `--autostart=false`, so a session on a machine with no Rex
server running starts none, and nothing opens. A session that neither runs in a
Rex pane (`REX_BLOCK`) nor is run by the Claude daemon (`CLAUDE_JOB_DIR`) is not
probed at all: no `rex` call, no registry read.

Two panes can serve as the anchor, one per kind of session:

- **Its own pane**, for a session that is not a background session. A session
  started in a Rex pane has `REX_BLOCK` naming that pane. It is the anchor while
  that pane's foreground process is this Claude: the pid Rex reports for the
  pane equals the engine's `CLAUDE_PID`. Otherwise the pane is not this
  session's, and nothing opens: another foreground process (a wrapper, a parent
  Claude, a shell), or a check that cannot be read (a failed process read, no
  `CLAUDE_PID`).
- **The pane viewing it**, for a background session. A background session has no
  pane of its own: a `REX_BLOCK` it inherited from the pane its daemon was started
  in is never read. While Rex is the front app, the viewing pane is the focused
  pane of the active window, in a Rex session the Rex app is attached to, whose
  foreground program is `claude`. It must be exactly one such pane, and every read
  on the way must succeed: a session whose layout or process cannot be read, or a
  focused pane whose foreground program cannot be named, leaves no viewer. The
  search, and the split beside the pane it finds, go to this machine's default
  Rex server (an inherited `REX_SERVER` is dropped for them). Only this Mac's Rex
  app counts, while it is connected and a local peer (principal transport
  `unix`): a Rex app on an iPhone, an iPad or another Mac reaching the same
  server over the network is left out, since the front-app check cannot see its
  focus.

What opens:

- **After `/fork`:** the new pane takes focus beside the pane viewing a
  background session, and beside a session's own pane only while you are at that
  pane. Being at it means Rex is the front app (read with `lsappinfo`; without
  `lsappinfo`, as off macOS, only this front-app part is skipped) and the pane is
  the focused pane of its Rex session's active window. Otherwise, or when that
  cannot be read, the split opens with `--focus=false`. The pane opens as soon as
  the confirmation line is stored: the engine appends each row once and never on
  a load (a resume, a teleport, a subagent's saved transcript), so a line seen is
  a fork that just happened.
- **After `/branch`:** a split with `--focus=false`, so focus stays where you
  typed. Beside its own pane; for a background session, beside the pane viewing
  it, but only when `/branch` was typed at a terminal (origin `composer`). From
  anywhere else (Remote Control, a peer session, a schedule, the SDK), a
  background session opens nothing.
- Nowhere to open it: both commands run as built, and nothing is shown.
- A failed `rex split` shows as a toast. Where a sandbox around the mod's
  `process.run` calls refuses its connection to the Rex socket, one toast per
  session says so, and nothing opens.
- A headless run (`claude -p`, an SDK run) waits at its exit for the pane to open,
  up to the engine's exit deadline and not past an unload of the plugin.

The new pane starts in the session's project root, in Rex's login-shell
environment, on the session's account: `env` sets the session's
`CLAUDE_CONFIG_DIR` (or unsets it, where the session has none) after the login
shell's environment, so a value the login shell exports cannot move `claude attach`
or `claude --resume` to another account. It runs `claude` through a short script in an interactive `sh` (with
`ENV` unset, so it reads no startup file). Rex closes a pane as soon as its
command exits, whatever the exit status, so the script keeps the pane, shows the
exit, and waits for Enter when the run was only a few seconds long or `claude`
failed with an error of its own (not a signal). A session that ran for longer and
ended normally, or ended by a signal, closes its pane; that is why the mod does
not use `rex split --keep-open`, which would leave every finished pane open with
nothing running. The script runs `claude` in its own process group (`set -m`), so
Rex reports `claude`, not the script, as the pane's foreground process, and a
`/fork` or `/branch` from inside that pane finds it like any other. Ctrl-Z in a
`claude attach` pane detaches (the client exits 0), and the pane closes as after a
normal session. Ctrl-Z in a `claude --resume` pane stops `claude`, and the pane
has no shell to suspend to: the script resumes it at once, in `dash` as in `bash`.

## How it finds the session

- `/branch` switches the running session to a new session id in place, so the mod
  reads the id before and after the command and resumes the original in the pane.
- `/fork` does not hand its new session id to the mod. Its confirmation line is
  the trigger instead: when the conversation keeps a line
  `session running · <name> · <id>` or `session waiting for a prompt · <id>`
  (optionally followed by a note such as `edits this checkout`), the pane opens
  with `claude attach <id>`. Only `/fork` prints that line. If it never lands in
  the conversation, no pane opens and nothing is shown.

## Known limits

- `/fork` detection relies on the format of `/fork`'s confirmation line; a Claude
  Code that prints it differently opens no pane. The mod reads the row as it
  reached this hook: hooks below it on the stored row cannot change what it sees,
  but a hook above it that rewrites the row can. It also presumes that no other
  command prints a line in that format; if one does, a `claude attach` pane opens
  for it.
- For the pane viewing a background session, focus is the signal: the pane is
  anchored where focus is when the hook runs. A queued command (typed while
  Claude is busy, run later) is anchored where focus is then, which may be
  another `claude` pane.
- A `/fork` that a background session runs without it being typed there (a peer
  session, Remote Control, a schedule) opens beside the focused `claude` pane and
  takes focus, by choi's decision that a `/fork` pane takes focus ("fork 포커스는
  pane 생성쪽"): its confirmation line carries no submitter, so the mod cannot tell
  it from a typed one, and the focused `claude` pane may not be where it came from.
- "You are at the pane" is read from Rex's session state: Rex keeps the active
  window and the focused block per session, not per device or per Mac window. The
  reading cannot tell which Rex window on this Mac you are in, nor whether the
  focus was last moved from another device attached to the same session (an
  iPhone, for one).
- The pane wrapper reads an exit status in the stop-signal range as a stopped
  `claude` and tries to resume it. When `claude` itself exited with such a status
  there is nothing to resume: the shell's `fg` failure status replaces it, and the
  pane is held showing that status. A `claude` that keeps stopping is resumed at
  most three times, then the pane is held showing the stop status. A `claude` that
  exits with any other status of 128 or more after a long run closes its pane as a
  signal exit.
- The wrapper is an interactive shell, so it may print a job notice (for one,
  `Stopped` after Ctrl-Z in a `claude --resume` pane, or `exit`) before `claude`
  redraws over it.
- Of the failures that stop a pane from opening, only a sandbox refusing the Rex
  socket is reported (one toast per session). Other blocked reads — `lsappinfo`,
  the session registry entry — open nothing, silently.
- The background-session case opens nothing while any Rex session the app is
  attached to has an active window whose focused block cannot be read as a
  terminal process: an empty window, or a non-terminal block.
- The background-session case also gives up when more than one Rex session the
  Mac app is attached to — on screen or not — has a focused `claude` pane in its
  active window: the mod cannot tell which of them views this session. The search
  reads the sessions one after another, each read giving up after 2 seconds.
- The pane viewing a background session must run `claude` directly: a wrapper
  there (`caffeinate -i claude attach …`) is not recognised, nor is a viewing pane
  whose foreground program is not named `claude` (an npm-installed Claude runs as
  `node`).
- A Claude started through a wrapper or launcher (`caffeinate -i claude`,
  `npx claude`, `uv run … claude`) is not recognised in its own pane: the pane's
  foreground process is the wrapper, not this Claude, so nothing opens there.
- After `/cd` or a worktree move, `/branch`'s pane runs from the moved session
  root and can show Claude's own hint, `cd … && claude --resume …`; the pane stays
  open on it (Enter closes it), so follow it in a pane of your own.
- New panes run `claude` with default options; flags the original session was
  launched with are not reproduced. Of the launch environment only
  `CLAUDE_CONFIG_DIR` (or its absence) is carried; provider or base-URL variables
  are not.
- If `/fork` prints no short id and the session name is itself 8 hex digits, that
  name is taken as the id. Claude Code's own reading of the line has the same
  ambiguity.
- With agent view disabled (`CLAUDE_CODE_DISABLE_AGENT_VIEW`), `/fork` runs a
  subagent instead of a background session and prints no such line, so no pane
  opens.
