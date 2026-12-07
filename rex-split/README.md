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

- macOS, with the Rex app installed; its server bundle under
  `~/Library/Application Support/com.superlogical.rex/` provides the `rex` CLI the
  mod uses (else a `rex` on `PATH`).
- Claude Code with function hooks (mods).
- `claude` on the `PATH` of the shell a new pane starts.
- That shell must not prompt at startup: the mod types the `claude` command into it.
- For a session with its own `CLAUDE_CONFIG_DIR`, that shell expands `"$VAR"` in
  a typed command to the environment variable (sh, bash, zsh, fish and tcsh do;
  nushell, PowerShell, elvish and xonsh do not, and the new pane's `claude` then
  runs on another account).

## Install

The marketplace's install-all script leaves this plugin out, since it needs the
Rex terminal. Install it deliberately:

```bash
claude plugin marketplace add jongwony/cc-plugin   # or, with it added already:
claude plugin marketplace update cc-plugin
claude plugin install rex-split@cc-plugin
```

Then `/reload-plugins` in a running session.

## Domain

- **A session in a Rex pane** (`TERM_PROGRAM=rex`) splits the pane `REX_BLOCK`
  names, only while that pane's foreground process is this Claude. Inside
  screen or zellij, in a claude started by another claude in that pane, or in
  another terminal started from a Rex pane that keeps `TERM_PROGRAM=rex`, it is
  not, and no split opens.
  The new pane opens unfocused in the session's project root, the mod types the
  command and Return into its shell, and then, after `/fork`, focuses it. The
  shell stays after `claude` exits.
- **A background session** (`CLAUDE_JOB_DIR` set) has no pane of its own, and
  nothing opens for it, whatever terminal views it.
- **Any other session** is untouched: both commands run as built.
- The mod types into, or splits from, only `REX_BLOCK`'s pane once it is
  confirmed, and the pane its own `rex split` returned; it never picks a pane
  by focus.
- Confirming the pane is silent: a Rex server that does not answer, a
  `REX_BLOCK` pane that is gone, or no `rex` CLI means nothing opens. Once the
  pane is confirmed, a failed `rex` call shows as a toast with its error,
  naming the new pane once it exists. No `rex` call starts a stopped Rex server.

`/fork` detection relies on the format of `/fork`'s confirmation line; a Claude
Code that prints it differently opens no pane. The mod reads the row as it
reaches this mod's hook; another plugin's hook that runs earlier and rewrites
it changes what the mod sees. It also presumes that no other command in the session prints a line in that format;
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
  opens with `claude attach <id>`. If it never lands in the conversation, no
  pane opens and nothing is shown.
- New panes start in Rex's own shell environment rather than the environment the
  session was launched with, except the account: the split sets
  `REX_SPLIT_CONFIG` to this session's `CLAUDE_CONFIG_DIR`, and the typed
  command runs `claude` through `env` with `CLAUDE_CONFIG_DIR` taken from it, or
  cleared when the session has none, so the new shell's own startup cannot move
  `claude` to another account.

## Known limits

- The new pane runs the `claude` on its shell's `PATH` (through `env`, so not a
  shell alias or function), with default options and without the variables the
  session was launched with other than its account: flags, provider or base-URL
  variables are not reproduced. With a `CLAUDE_CONFIG_DIR` that does not start
  with `/` (relative, or a literal `~/…`), which the new pane could resolve
  differently, nothing opens.
- Claude started through a wrapper that does not exec it (a version-manager
  shim, a script without `exec`) is not its pane's foreground process, and then
  nothing opens.
- Whether `claude --resume <id>` (the left pane after `/branch`) or
  `claude --resume <id> --fork-session` keeps old `/fork` confirmation rows again
  through the mod's hook was not verified; if it does, extra attach panes can
  open.
- If `/fork` prints no short id and the session name is itself 8 hex digits, that
  name is taken as the id. Claude Code's own reading of the line has the same
  ambiguity.
- With agent view disabled (`CLAUDE_CODE_DISABLE_AGENT_VIEW`), `/fork` runs a
  subagent instead of a background session and prints no such line, so no pane
  opens.
