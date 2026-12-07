# ghostty-split

A Claude Code mod that opens the other side of `/branch` and `/fork` in a new
split beside the session that ran the command, in Ghostty or in Rex. The built-in
commands run unchanged, and nothing extra is added to the conversation.

The original conversation always ends up on the left:

| Command | New pane | The pane you typed in |
| --- | --- | --- |
| `/branch` | on the **left**: `claude --resume <original session id>`, the conversation as it was before the branch | on the right, moved onto the new branch (built-in behaviour) |
| `/fork` | on the **right**: `claude attach <id>`, the new background session `/fork` started | on the left, still the original conversation |

`/branch` returns focus to the pane you typed in when Ghostty is frontmost at the
moment of the split. After `/fork` focus follows Ghostty's default for a new split.
In Rex, `/branch` leaves focus in the pane you typed in and `/fork`'s new pane
takes it.

## Requirements

- macOS.
- One or both terminals:
  - [Ghostty](https://ghostty.org) 1.3 or later with its AppleScript dictionary
    installed (`new surface configuration`, `split`, `focus`, and a terminal's
    `pid`), with AppleScript enabled (`macos-applescript`, on by default); with it
    off the mod cannot open Ghostty panes. `osascript` on `PATH`.
  - Rex with its `rex` CLI, found inside the Rex server bundle under `~/Library/Application Support/com.superlogical.rex/`,
    or else on `PATH`.
    Rex's Remote Control setting is not needed.
- Claude Code with function hooks (mods).
- `claude` on the `PATH` of the shell a new pane starts.
- That shell must not prompt at startup: the mod types the `claude` command into it.

## Install

The marketplace's install-all script leaves this plugin out, since it drives a
macOS-only facility. Install it deliberately:

```bash
claude plugin marketplace add jongwony/cc-plugin
claude plugin install ghostty-split@cc-plugin
```

Then `/reload-plugins` in a running session.

The first time the mod opens a Ghostty split, macOS asks whether the terminal may control
Ghostty (System Settings → Privacy & Security → Automation). Allow it; until then
no split opens and a toast shows the `osascript` error.

Rex needs no permission prompt: the mod talks to the Rex server through the `rex` CLI.

## Domain

The first rule that applies picks the terminal:

1. A session in a Rex pane (`TERM_PROGRAM=rex`) splits the pane `REX_BLOCK`
   names; without `REX_BLOCK` nothing opens.
2. A background job (`CLAUDE_JOB_DIR` set and no `TERM_PROGRAM`) follows the Rex
   viewer rule below while Rex is the frontmost app (`lsappinfo front`).
3. Every other session follows the Ghostty rules below, and is untouched unless
   it is a Ghostty candidate.

### Rex

- **Its own pane**: the `REX_BLOCK` pane, only while its foreground process is
  this Claude (the pid match Ghostty uses). Inside screen or zellij, or in
  another terminal started from a Rex pane that keeps `TERM_PROGRAM=rex`, it is
  not, and no split opens; tmux and Ghostty set their own `TERM_PROGRAM`, and
  their own rules apply.
- **The pane viewing it**: a background session has no pane of its own, and its
  daemon's environment carries no Rex variable. Rex reports which sessions its
  app is attached to, not which one it shows, so the viewer rule applies only
  while this Mac's Rex app (a connected local `app` client in `rex client ls`)
  is attached to exactly one session. The split is made beside the focused block
  of that session's active window, only when that block is a terminal on this
  Mac whose foreground process is `claude`. The active window is the session's,
  so another client attached to it (Rex on a phone) can move it. As in Ghostty,
  focus is the signal: any focused `claude` pane counts, read when the hook
  fires, so a `/fork` sent from the mobile app, or a focus moved during the
  lookup, puts the split beside whichever pane it finds.
- The new pane opens unfocused with a shell, and the mod types the `claude`
  command into it (`rex send`, then Return); the shell stays after `claude`
  exits, as in Ghostty. No `rex` call starts a stopped Rex server.

### Ghostty

A **candidate** session runs on macOS with `TERM_PROGRAM=ghostty`, or
`TERM=xterm-ghostty`, while Ghostty is running. The second form admits a
background session (one `/fork` or `--bg` started) whose Claude daemon was
launched from Ghostty: the daemon's environment keeps `TERM` but not
`TERM_PROGRAM`.

The **domain** is a candidate where one of two terminals is found, and the split
is made from it:

- **Its own terminal**: the Ghostty terminal whose reported pid is this Claude's.
  This rests on Claude being launched directly in the pane, not through a
  launcher that forks it, so it leads the pane's foreground process group.
- **The terminal viewing it**: a background session has no terminal of its own;
  it runs under the daemon, and the pane showing it runs a `claude` client. When
  no terminal has this Claude's pid, the split is made from the focused terminal
  of Ghostty's front window, only while Ghostty is frontmost and that terminal's
  foreground process is `claude`. The mod API names no attached client's pid or
  tty, so focus is the signal:
  a focus moved to another `claude` pane in the moment before the hook fires puts
  the split beside that pane, and a `/fork` sent from the mobile app opens one
  beside the focused `claude` pane whenever Ghostty is frontmost on the Mac.

- A session no rule reaches is untouched: both commands run as built.
- Inside a Ghostty candidate, any `osascript` failure, before or after membership
  is decided, shows as a toast: a denied Automation permission, a call that times
  out, or an older Ghostty without the AppleScript dictionary. Until Automation
  access to Ghostty is allowed, membership cannot be decided, so such a toast can
  appear in any candidate.
- On the Rex side, a failed `rex` call shows as a toast with its error: a Rex
  server that does not answer, a `REX_BLOCK` whose pane is gone, or no `rex` CLI.

`/fork` detection relies on the format of `/fork`'s confirmation line; a Claude
Code that prints it differently opens no pane. The signal is that confirmation line exactly as `/fork` produced it: the mod
reads the row before other plugins' hooks on the stored row may rewrite it, so a
rewrite elsewhere does not change what the mod sees. It also presumes that no
other command in the session prints a line in that format; if one does, a
`claude attach` pane opens for it.
After `/cd` or a worktree move, `/branch`'s left pane can show Claude's own hint,
`cd … && claude --resume …`; follow it there.

## How it finds the session

- `/branch` switches the running session to a new session id in place, so the mod
  reads the id before and after the command and resumes the original in the split.
- `/fork` does not hand its new session id to the mod. Its confirmation line is
  the trigger instead: when the conversation keeps a line
  `session running · <name> · <id>` or `session waiting for a prompt · <id>`
  (optionally followed by a note such as `edits this checkout`), the right pane
  opens with `claude attach <id>`. Only `/fork` prints that line. If it never
  lands in the conversation, no pane opens and nothing is shown.
- Both kinds of pane start in the session's project root, in the terminal's own
  shell environment rather than the environment the session was launched with.

## Known limits

- New panes run `claude` from the terminal's own shell `PATH` with default options;
  flags the original session was launched with are not reproduced.
- A pane running claude through node (an npm install) is not recognised as a
  viewer, in either terminal.
- Claude started through a wrapper that does not exec it (a version-manager
  shim, a script without `exec`) may not be its pane's foreground process. In
  Rex nothing then opens; in Ghostty the viewer rule applies instead.
- Whether `claude --resume <id>` (the left pane after `/branch`) or
  `claude --resume <id> --fork-session` keeps old `/fork` confirmation rows again
  through the mod's hook was not verified; if it does, extra attach panes can
  open.
- A session that depends on variables set when it was launched (a custom
  `CLAUDE_CONFIG_DIR`, provider or base-URL variables) is outside what the mod
  reproduces: `claude --resume` and `claude attach` in the new pane run without
  them.
- If `/fork` prints no short id and the session name is itself 8 hex digits, that
  name is taken as the id. Claude Code's own reading of the line has the same
  ambiguity.
- With agent view disabled (`CLAUDE_CODE_DISABLE_AGENT_VIEW`), `/fork` runs a
  subagent instead of a background session and prints no such line, so no pane
  opens.
