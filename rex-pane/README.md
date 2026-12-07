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

- **After `/fork`:** a split beside its own pane, or for a background session
  beside the pane viewing it, and the new pane takes focus. Beside its own pane it
  takes focus only while
  you are at that pane: Rex is the front app (read with `lsappinfo`; without
  `lsappinfo`, as off macOS, only this front-app part is skipped) and the pane is
  the focused pane of its Rex session's active window. Otherwise, or when that
  cannot be read, the split opens with `--focus=false`. A fork id opens a pane
  once: an id is recorded as handled once its pane opened (the split exited 0), in
  two places — in the loaded module, until `/reload-plugins` or a restart, and in
  plugin state kept with the transcript (`lasts: "transcript"`, the most recent 50
  ids), which a resume or a fork of the conversation brings back and `/clear`
  drops. Either record alone stops a replayed row; once both are gone (a `/clear`
  and then a reload, in either order), a replayed row can open its pane again. A
  row that found nowhere to open, or whose split failed, stays unrecorded, so a
  later replay of it may still open its pane; so does a row met while the kept
  record cannot be read, which opens nothing then. From the moment a row is seen
  until its pane opens or fails, another row of the same id is skipped.
- **After `/branch`:** a split with `--focus=false`, so focus stays where you
  typed. Beside its own pane; for a background session, beside the pane viewing
  it, but only when `/branch` was typed at a terminal (origin `composer`). From
  anywhere else (Remote Control, a peer session, a schedule, the SDK), a
  background session opens nothing.
- Nowhere to open it: both commands run as built, and nothing is shown.
- A failed `rex split` shows as a toast. Where a sandbox around the mod's
  `process.run` calls blocks the Rex socket (`connect: operation not permitted`),
  one toast per session says so, and nothing opens.
- A headless run (`claude -p`, an SDK run) waits at its exit for the pane to open.

The new pane starts in the session's project root, in Rex's login-shell
environment, with the session's `CLAUDE_CONFIG_DIR` copied in (absent there when
the session has none), so `claude attach` and `claude --resume` look in the same
account. It runs `claude` through a short script in an interactive `sh` (with
`ENV` unset, so it reads no startup file). Rex closes a pane as soon as its
command exits, whatever the exit status, so the script keeps the pane, shows the
exit, and waits for Enter when the run was quick (3 seconds or less) or `claude`
failed (an exit status from 1 to 127). A session that ran for longer and ended
normally, or ended by a signal, closes its pane; that is why the mod does not use
`rex split --keep-open`, which would leave every finished pane open with nothing
running. The script runs `claude` in its own process group (`set -m`), so Rex
reports `claude`, not the script, as the pane's foreground process, and a
`/fork` or `/branch` from inside that pane finds it like any other. Ctrl-Z in such
a pane has no shell to suspend to: a `claude` it stops is resumed at once.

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
- A replayed confirmation line opens nothing for a fork id whose pane already
  opened while the loaded module or the conversation's kept record still holds
  it. The row carries no timestamp the mod can read, so the guard is the id
  alone: the module's record ends at `/reload-plugins` or a restart, the kept
  record at `/clear` (and it holds the most recent 50 ids), and after both a line
  replayed there could still open a pane for a stale fork; so could a replay of a
  fork whose pane never opened.
- A `/resume` into another conversation while a fork's pane is still opening can
  record that fork id under the conversation resumed into; this process keeps the
  id until it restarts.
- For the pane viewing a background session, focus is the signal: the pane is
  anchored where focus is when the hook runs. A queued command (typed while
  Claude is busy, run later) is anchored where focus is then, which may be
  another `claude` pane. A `/fork` not typed there at all (Remote Control, a peer
  session) is anchored the same way: its confirmation line carries no submitter,
  so the focused `claude` pane may not be where it came from.
- The background-session case opens nothing while any Rex session the app is
  attached to has an active window whose focused block cannot be read as a
  terminal process: an empty window, or a non-terminal block.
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
  `CLAUDE_CONFIG_DIR` is carried; provider or base-URL variables are not.
- If `/fork` prints no short id and the session name is itself 8 hex digits, that
  name is taken as the id. Claude Code's own reading of the line has the same
  ambiguity.
- With agent view disabled (`CLAUDE_CODE_DISABLE_AGENT_VIEW`), `/fork` runs a
  subagent instead of a background session and prints no such line, so no pane
  opens.
