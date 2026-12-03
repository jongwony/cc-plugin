---
name: terminal-mac
description: Bring a terminal-mac guest VM up, pause it when the work on it ends, or shut it down. Use before driving a guest through the `terminal-mac action` CLI or a bridge into the guest, when the work on a guest ends, or when the user asks to turn a guest on, off, show or hide it ("터미널맥 켜줘", "VM 꺼줘").
---

# terminal-mac guest lifecycle

Prerequisites: the `terminal-mac` CLI (on `PATH` or in `~/.local/bin`; install it and a guest with `terminal-mac up`, from https://github.com/govijr/terminal-mac), its MCP server registered under the name `terminal-mac` (`claude mcp add terminal-mac -- terminal-mac mcp <vm>`), and `perl` (shipped with macOS). A data directory other than the default is set as `TERMINAL_MAC_HOME` in the environment Claude Code itself runs in. A session started before the plugin was installed has no hook until it restarts.

- **MCP calls wake the guest themselves.** The plugin's hook wakes a paused or stopped guest and marks it used before each `mcp__terminal-mac__*` call; `status` only reports. What the hook could not do arrives as context on the call — read it before acting.
- **Before each act on a guest through any other channel** — `terminal-mac action <vm> …`, a bridge into the guest, a browser in the guest — run `"${CLAUDE_PLUGIN_ROOT}/scripts/vm-up.sh" <vm>`: it wakes the guest and marks it used, so an idle watcher does not take it for idle.
- **Showing the guest**: `vm-up.sh <vm> --show`, only when the user asks to see the guest or the guest waits on a step that stays the user's (a password, the login screen), in the turn that hands it over. `terminal-mac hide <vm>` hides it again.
- **When the work on the guest ends**: `terminal-mac pause <vm>` (the VM's name is in `mcp__terminal-mac__status`'s answer).
- **Shutdown**: `"${CLAUDE_PLUGIN_ROOT}/scripts/vm-stop.sh" <vm>`. It clicks the guest's shutdown dialog and, failing that, powers the VM off, which loses unsaved work in guest apps; the click supports only the default 1280x800 display. Exit 3: the guest was used meanwhile and was not stopped. Exit 2: read `terminal-mac action <vm> screenshot` first.
- **A stop left pending** (the guest reads `stopping`; `vm-up.sh` exits 2 naming it): `vm-stop.sh <vm>` finishes it, by powering the VM off, and the next wake boots it. Cancelling the dialog in the guest does not clear it.
