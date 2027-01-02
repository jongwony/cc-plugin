# session-clipboard

Gives each Claude Code session on macOS a clipboard of its own. What an agent
copies in its shell no longer replaces what you copied, and an agent that pastes
in its shell gets its own text, not the password you copied a minute ago.

## What it does

`pbcopy` and `pbpaste` in the session's shell commands work on a pasteboard
named after the session. Your clipboard is a different one, and stays as it is.

| In the session's shell | Works on |
|---|---|
| `pbcopy`, `pbpaste` | the session's own clipboard |
| `pbcopy -pboard general`, `pbpaste -pboard general` | your clipboard |
| `/usr/bin/pbcopy`, `/usr/bin/pbpaste` | your clipboard |

- **You can still hand something over.** Ask the agent to use what you copied, or
  to put something on your clipboard. Each call tells the agent, on stderr, whose
  clipboard it worked on and how to reach yours when you asked for that.
  `-pboard general` is the system command's own option, so a script that carries
  it means the same with and without this plugin.
- **A paste before the session has copied anything fails** with exit status 1,
  where the system's `pbpaste` would print nothing and succeed.
- **Programs the shell command starts follow along**: a script, Python's
  `subprocess`, and Neovim with `clipboard=unnamedplus`.
- **The session's clipboard is released when the session ends.** It holds plain
  text, byte for byte.

## What it does not reach

- **Copy and paste inside an app.** Cmd+C and Cmd+V, whoever presses them, use
  your clipboard; the session's is not seen there. An agent that puts text into
  an app should set the field's value or type it.
- **A login shell** (`zsh -l`). macOS puts `/usr/bin` first on its PATH again, so
  `pbcopy` is the system's there. Codex runs its commands in one, also when a
  Claude session starts it.
- **A program that uses the system's pasteboard itself**, without `pbcopy`.
- **A terminal pane or a tmux server that was already running**: it has an
  environment of its own.

A command you type yourself with `!` runs in the session's shell, so a plain
`! pbpaste` there shows the session's clipboard.

## Requirements

macOS. Nothing to install: it runs on the system's `osascript`. Elsewhere the
plugin does nothing.

## Install

```
/plugin install session-clipboard@cc-plugin
```

A session takes it up when it starts.

## Test

```bash
session-clipboard/tests/run.sh
```

The run checks by its change count that your clipboard was not touched, so run it
while nobody copies on the Mac.
