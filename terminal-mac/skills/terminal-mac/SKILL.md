---
name: terminal-mac
description: Bring a terminal-mac guest VM up, pause it when the work on it ends, or shut it down. Use before driving a guest through the `terminal-mac action` CLI or a bridge into the guest, when the work on a guest ends, or when the user asks to turn a guest on, off, show or hide it ("터미널맥 켜줘", "VM 꺼줘").
---

# terminal-mac guest lifecycle

Prerequisites: the `terminal-mac` CLI (on `PATH` or in `~/.local/bin`; install it and a guest with `terminal-mac up`, from https://github.com/govijr/terminal-mac), with its MCP server registered under the name `terminal-mac` (`claude mcp add terminal-mac -- terminal-mac mcp <vm>`), and `perl` (shipped with macOS), which bounds each call into the guest. A terminal-mac data directory other than the default is set as `TERMINAL_MAC_HOME` in the environment Claude Code itself runs in, not only in the MCP registration: the hook and the scripts read it there.

- **A session started before the plugin was installed has no hook**: restart it before relying on the wake and the use marks.
- **An MCP call needs no wake step.** The plugin's PreToolUse hook wakes a paused, stopped or stopping guest (through `vm-up.sh`, waiting at most 60 s) and marks it used before every `mcp__terminal-mac__*` call except `status`, which only reads. A session with several terminal-mac servers gets no wake from the hook: run `vm-up.sh` for the guest first.
- **Before each act on a guest through any other channel** — `terminal-mac action <vm> …`, a bridge into the guest, a browser in the guest — run `"${CLAUDE_PLUGIN_ROOT}/scripts/vm-up.sh" <vm>`: it resumes or starts the VM, returns once the guest helper answers, and marks the guest used (on a running guest, in milliseconds). A paused guest otherwise makes those calls time out, and an idle watcher reads a guest whose use goes unmarked as idle.
- **Showing the guest**: `vm-up.sh <vm> --show` brings its window to the front. The window stays hidden otherwise: show it only when the user asks to see the guest, or when the guest waits on a step that stays the user's (a password, the login screen), in the turn that hands it over. `terminal-mac hide <vm>` hides it again.
- **When the work on the guest ends**: `terminal-mac pause <vm>` (the VM's name is in `mcp__terminal-mac__status`'s answer). A resume from pause takes under a second; a guest's memory stays allocated while it is paused.
- **Shutdown**: `"${CLAUDE_PLUGIN_ROOT}/scripts/vm-stop.sh" <vm>` — it requests the stop, clicks the guest's shutdown dialog, and powers the VM off when the guest has not stopped within the wait (unsaved changes in guest apps are then lost); at most about 4 minutes. Exit 3: the guest was used while it ran, so it skipped the remaining steps; a stop already requested then stays pending until `vm-up.sh` or a later `vm-stop.sh` finishes it. Exit 2: read `terminal-mac action <vm> screenshot`. A caller that judged the guest idle passes the stamp time it read as `--if-unchanged <mtime>`.
