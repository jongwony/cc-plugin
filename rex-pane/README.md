# rex-pane

A Claude Code mod that opens the other side of `/fork` and `/branch` in a new
Rex pane beside the session that ran the command, focused when typed at a
terminal. The built-in commands run unchanged, and nothing extra is
added to the conversation.

- After `/fork`, the new pane runs `claude attach <id>`: the background session
  `/fork` started.
- After `/branch`, the new pane runs `claude --resume <original session id>`: the
  conversation as it was before the branch. The pane you typed in moves onto the
  new branch (built-in behaviour).

A command typed at a terminal opens its pane in **foreground mode**: on the right
of the anchor pane, and focused while you are at that pane. A command from anywhere
else (Remote Control, a peer session, a schedule, the SDK) opens it in
**background mode**, without moving focus. Background mode is about where the
command came from; a **background session** is a session with no pane of its own,
one the Claude daemon runs (started by `/fork` or `--bg`).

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
- `claude` on the `PATH` of the login shell Rex starts new panes with.
- macOS `lsappinfo`, which reads the front app, for two checks: finding the pane
  viewing a background session, which needs it, and the focus check beside a
  session's own pane, which is skipped without it. Otherwise a session running in
  its own pane needs only Rex.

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

Moving from `ghostty-split`, uninstall it first (`claude plugin uninstall
ghostty-split@cc-plugin`): sessions the Claude daemon runs keep
`TERM=xterm-ghostty` from a daemon started in Ghostty, so with both installed one
`/fork` can open a Ghostty split and a Rex pane.

Then `/reload-plugins` in each running session, and restart background sessions:
they keep the hooks they loaded until they restart.

## Domain

Every `rex` call passes `--autostart=false`, so a session on a machine with no Rex
server running starts none, and nothing opens.

The **mode** comes from the command's origin. `/fork` and `/branch` typed at a
terminal (origin `composer`) are in **foreground mode**; every other origin is in
**background mode**. A `/fork` that succeeded (one that returned its note to the
model; a failed one, such as "Nothing to fork yet", returns none and prints no
confirmation line) leaves a pending mark with its mode once the command returns,
live for a short window (`PENDING_MS` in `hooks/pane.ts`, 10 s). Its confirmation
line, which arrives after the command, spends the oldest live mark: marks are
matched to lines in completion order. The mark's mode applies only when it was the
one live mark; with two or more live, which `/fork` the line belongs to is
ambiguous, and the pane opens in background mode. A confirmation line with no live
mark opens nothing.

Two panes can serve as the anchor:

- **Its own pane.** A session started in a Rex pane has `REX_BLOCK` naming that
  pane. It is the anchor while that pane's foreground process group is led by
  this Claude, or by the wrapper that launched it (Claude's parent leading
  Claude's process group and not itself `claude`, such as `caffeinate -i claude`;
  a parent Claude is not a wrapper). Sessions the Claude daemon runs were observed to carry
  no `REX_BLOCK`; were one to carry a `REX_BLOCK` that is not its own, the process
  check rejects it.
- **The pane viewing it.** A background session (one `/fork` or `--bg` started,
  viewed through `claude agents` or `claude attach`) has no pane of its own. While
  Rex is the front app, the viewing pane is the focused pane of the active window,
  in a Rex session the Rex app is attached to, whose foreground program is
  `claude`. It must be exactly one such pane, and every read on the way must
  succeed: a session whose layout or process cannot be read, or a focused pane
  whose foreground program cannot be named, leaves no viewer. Only Rex apps that
  are connected count. That is the pane the command was just typed in.

What opens:

- **Foreground mode:** a split beside its own pane, else beside the pane viewing it,
  and the new pane takes focus. Beside its own pane it takes focus only while
  you are at that pane: Rex is the front app (read with `lsappinfo`; without
  `lsappinfo`, as off macOS, that check does not apply) and the pane is the
  focused pane of its Rex session's active window. Otherwise, or when that cannot
  be read, the split opens with `--focus=false`.
- **Background mode:** focus never moves. A split beside its own pane with
  `--focus=false`; with no own pane, a new Rex window (`rex run --focus=false`)
  in the Rex app's session when the app is attached to exactly one.
- Nowhere to open it: both commands run as built, and nothing is shown.
- A failed `rex split` or `rex run` shows as a toast.
- A headless run (`claude -p`, an SDK run) waits at its exit for the pane to open.

The new pane starts in the session's project root, in Rex's login-shell
environment, with the session's `CLAUDE_CONFIG_DIR` copied in (absent there when
the session has none), so `claude attach` and `claude --resume` look in the same
account.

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
  but a hook above it that rewrites the row can. While a `/fork`'s mark is live,
  another command printing a line in that format would be taken for it.
- A confirmation line that no succeeded `/fork` command preceded within the
  pending window opens nothing: lines replayed when a session is resumed open no
  panes, and neither would a fork started without the `/fork` command, if one
  exists. A `/fork` whose line takes longer than the window opens none either.
- `/fork`s are matched to their lines by completion order, and a pane takes focus
  only when the match is unambiguous: with two `/fork`s pending at once, the
  first line's pane opens without focus.
- For the pane viewing a background session, focus is the signal: the pane is
  anchored where focus is when the hook runs. A queued command (typed while
  Claude is busy, run later) is anchored where focus is then, which may be
  another `claude` pane.
- The background-session case opens nothing while any Rex session the app is
  attached to has an active window whose focused block cannot be read as a
  terminal process: an empty window, or a non-terminal block.
- The pane viewing a background session must run `claude` directly: a wrapper
  there (`caffeinate -i claude attach …`) is not recognised, though one around a
  session's own pane is.
- After `/cd` or a worktree move, `/branch`'s pane runs from the moved session
  root and can show Claude's own hint, `cd … && claude --resume …`; follow it
  there.
- New panes run `claude` with default options; flags the original session was
  launched with are not reproduced. Of the launch environment only
  `CLAUDE_CONFIG_DIR` is carried; provider or base-URL variables are not.
- If `/fork` prints no short id and the session name is itself 8 hex digits, that
  name is taken as the id. Claude Code's own reading of the line has the same
  ambiguity.
- With agent view disabled (`CLAUDE_CODE_DISABLE_AGENT_VIEW`), `/fork` runs a
  subagent instead of a background session and prints no such line, so no pane
  opens.
