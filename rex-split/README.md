# rex-split

A Claude Code mod that opens the other side of `/branch` and `/fork` in a new
Rex split beside the session that ran the command. The built-in commands run
unchanged, and nothing extra is added to the conversation.

The original conversation always ends up on the left:

| Command | New pane | The pane you typed in |
| --- | --- | --- |
| `/branch` | on the **left**: `claude --resume <original session id>`, the conversation as it was before the branch | on the right, moved onto the new branch (built-in behaviour); it keeps focus |
| `/fork` | on the **right**: `claude attach <id>`, the new background session `/fork` started; it takes focus | on the left, still the original conversation |

## Requirements

- macOS, with Rex and its `rex` CLI, found inside the Rex server bundle under
  `~/Library/Application Support/com.superlogical.rex/`, or else on `PATH`.
- Rex's Remote Control setting on, for a background session (see Domain).
- Claude Code with function hooks (mods).
- `claude` on the `PATH` of the shell a new pane starts.
- That shell must not prompt at startup: the mod types the `claude` command into it.

## Install

The marketplace's install-all script leaves this plugin out, since it drives a
macOS-only facility. Install it deliberately:

```bash
claude plugin marketplace add jongwony/cc-plugin   # or, with it added already:
claude plugin marketplace update cc-plugin
claude plugin install rex-split@cc-plugin
```

This plugin was `ghostty-split` before; where that is installed, remove it
(`claude plugin uninstall ghostty-split@cc-plugin`) so its hooks do not run
beside these. Then `/reload-plugins` in a running session.

## Domain

- **A session in a Rex pane** (`TERM_PROGRAM=rex`) splits the pane `REX_BLOCK`
  names, only while that pane's foreground process is this Claude, or a claude
  this one runs inside. Inside screen or zellij, or in another terminal started
  from a Rex pane that keeps `TERM_PROGRAM=rex`, it is not, and no split opens.
  The new pane opens unfocused in the session's project root, the mod types the
  command and Return into its shell, and the shell stays after `claude` exits.
- **A background session** (`CLAUDE_JOB_DIR` set, no `TERM_PROGRAM`) has no pane
  of its own. While Rex is the frontmost app (`lsappinfo front`), the mod asks
  this Mac's Rex app (a client action, which needs Remote Control) to split the
  focused pane of the session it shows, and returns focus to that pane. It
  types `cd <project root> && <command>` into the new pane only when the new
  pane is the one new block and was focused by the split, and the pane split
  from runs `claude`; otherwise it closes the new pane, or leaves it named in a
  toast. Focus is the signal: a `/fork` sent from the mobile app, or a focus
  moved just before the hook fires, splits beside whichever `claude` pane has
  focus. With more than one Rex app on this Mac connected, nothing opens.
- **Any other session** is untouched: both commands run as built.
- A failed `rex` call shows as a toast with its error: a Rex server that does
  not answer, a pane that is gone, Remote Control off, or no `rex` CLI. Once a
  pane was made, the toast names it. No `rex` call starts a stopped Rex server.

`/fork` detection relies on the format of `/fork`'s confirmation line; a Claude
Code that prints it differently opens no pane. The mod reads that row as `/fork`
produced it, before other plugins' hooks on the stored row may rewrite it. It
also presumes that no other command in the session prints a line in that format;
if one does, a `claude attach` pane opens for it. After `/cd` or a worktree move,
`/branch`'s left pane can show Claude's own hint, `cd … && claude --resume …`;
follow it there.

## How it finds the session

- `/branch` switches the running session to a new session id in place, so the mod
  reads the id before and after the command and resumes the original in the split.
- `/fork` does not hand its new session id to the mod. Its confirmation line is
  the trigger instead: when the conversation keeps a line
  `session running · <name> · <id>` or `session waiting for a prompt · <id>`
  (optionally followed by a note such as `edits this checkout`), the right pane
  opens with `claude attach <id>`. Only `/fork` prints that line. If it never
  lands in the conversation, no pane opens and nothing is shown.
- New panes start in Rex's own shell environment rather than the environment the
  session was launched with.

## Known limits

- New panes run `claude` from the shell's own `PATH` with default options; flags
  the original session was launched with are not reproduced.
- Claude started through a wrapper that does not exec it (a version-manager
  shim, a script without `exec`) may not be its pane's foreground process, and
  then nothing opens.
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
