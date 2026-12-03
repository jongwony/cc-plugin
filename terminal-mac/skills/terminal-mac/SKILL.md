---
name: terminal-mac
description: Bring a terminal-mac guest VM up, pause it when the work on it ends, or shut it down. Use before driving a guest through the `terminal-mac action` CLI or a bridge into the guest, when the work on a guest ends, or when the user asks to turn a guest on, off, show or hide it ("터미널맥 켜줘", "VM 꺼줘").
---

# terminal-mac guest lifecycle

Prerequisite: the `terminal-mac` CLI (on `PATH` or in `~/.local/bin`; install it and a guest with `terminal-mac up`, from https://github.com/govijr/terminal-mac), with its MCP server registered under the name `terminal-mac` (`claude mcp add terminal-mac -- terminal-mac mcp <vm>`); the hook matches `mcp__terminal-mac__*`.

- **An MCP call needs no wake step.** The plugin's PreToolUse hook wakes a paused or stopped guest (through `vm-up.sh`, waiting at most 60 s) and marks it used before every `mcp__terminal-mac__*` call except `status`, which only reads. A session with several terminal-mac servers gets no wake from the hook: run `vm-up.sh` for the guest first.
- **Before each act on a guest through any other channel** — `terminal-mac action <vm> …`, a bridge into the guest, a browser in the guest — run `"${CLAUDE_PLUGIN_ROOT}/scripts/vm-up.sh" <vm>`: it resumes or starts the VM, returns once the guest helper answers, and marks the guest used (on a running guest, in milliseconds). A paused guest otherwise makes those calls time out, and an idle watcher reads a guest whose use goes unmarked as idle.
- **Showing the guest**: `vm-up.sh <vm> --show` brings its window to the front. The window stays hidden otherwise: show it only when the user asks to see the guest, or when the guest waits on a step that stays the user's (a password, the login screen), in the turn that hands it over. `terminal-mac hide <vm>` hides it again.
- **When the work on the guest ends**: `terminal-mac pause <vm>`. A resume from pause takes under a second; a guest's memory stays allocated while it is paused.
- **Shutdown**: `"${CLAUDE_PLUGIN_ROOT}/scripts/vm-stop.sh" <vm>`, not `terminal-mac stop`, whose "stopping" flag stays set if the guest cancels the request. Exit 2 means the guest is still running: read `terminal-mac action <vm> screenshot` before trying again. Exit 3 means a session used the guest while it ran, so it left the guest running.
- **Idle clock**: `~/Library/Application Support/terminal-mac/last-use/<vm>` — its modification time is the guest's last use, written by the hook and `vm-up.sh`, for anything that pauses or stops an idle guest.
