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
  to put something on your clipboard. The session and its subagents, which share
  its clipboard, are told at their start how to see which clipboard a shell works
  on; a copy, or a paste that finds nothing, says it again on stderr. `-pboard
  general` is the system command's own option, so a script that carries it means
  the same with and without this plugin.
- **A paste from an empty session's clipboard fails** with exit status 1, where
  the system's `pbpaste` would print nothing and succeed. So does either command
  in a process that has lost `CLAUDE_CODE_SESSION_ID`, and one with an option it
  does not know.
- **Programs the shell command starts follow along**: a script, Python's
  `subprocess`, and Neovim with `clipboard=unnamedplus`.
- **The session's clipboard is released when Claude Code leaves the session**: at
  an exit, `/clear` or `/resume`, also while another process has the same session
  open. What was copied before is then gone. A kill, a slow exit, or a program that
  goes on and copies later can leave text behind. It holds plain text, byte for
  byte.
- **`/copy` is yours**: what Claude Code itself copies goes to your clipboard. The
  plugin knows it by the process that calls, so a shell command that is replaced
  by one of the two (`exec pbcopy`, `exec pbpaste`) works on yours too.

## What it does not reach

- **Copy and paste inside an app.** Cmd+C and Cmd+V, whoever presses them, use
  your clipboard; the session's is not seen there. An agent that puts text into
  an app should set the field's value or type it.
- **A shell where the plugin's folder is not first on PATH.** `pbcopy` is the
  system's there and works on your clipboard, without a word. That is so in a
  login shell (`zsh -l`), where macOS puts `/usr/bin` first again; Codex runs its
  commands in one, also when a Claude session starts it. It is so too where
  another hook writes PATH whole after this one, and in Claude Code's PowerShell
  tool, which takes no variable from any hook once one of them extends PATH.
- **Hooks and MCP servers**: Claude Code starts them with its own environment, not
  the one of the session's shell.
- **A program that uses the system's pasteboard itself**, without `pbcopy`.
- **A pane of a terminal or a tmux server that was already running**, a new one
  included: it has the environment of that program.

The other way round, it reaches some things that are yours:

- **A command you type with `!`** runs in the session's shell. Use `-pboard
  general` there to copy to your clipboard or paste from it.
- **A program that stays on after a session's shell started it**, such as a tmux
  server, an editor or a Claude Code with its hooks and MCP servers, keeps the
  session's `pbcopy` and `pbpaste`: what you copy in it through them does not
  reach your clipboard. Start it from a terminal of your own.
- **A program that copies something for you to paste**, such as `gh auth login
  --clipboard`, puts it on the session's clipboard and reports it copied; your
  Cmd+V gives what you had before. So does one that presses Cmd+V for you. One
  that names `-pboard general` is right: `voice-dictation` does from 1.1.12.
  Update it, and restart its daemon, before you turn this on.

## Requirements

macOS, and Claude Code 2.1.347 or later: before it, a session could lose the
plugin's commands after an in-app `/resume`, or fail in every shell command after
many compactions. Nothing to install: it runs on the system's `osascript`.
Elsewhere the plugin does nothing.

## Install

```
/plugin install session-clipboard@cc-plugin
```

A session takes it up when it starts. One that is already running goes on with the
system's `pbcopy` and `pbpaste`, also after `/reload-plugins`: start it again.

Turned off, the plugin is out of every new session. One that started with it keeps
the plugin's `pbcopy` and `pbpaste`, also when it is resumed.

## Test

```bash
session-clipboard/tests/run.sh
```

The run checks by its change count that your clipboard was not touched, so run it
while nobody copies on the Mac.
