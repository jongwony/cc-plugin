# terminal-mac

Lifecycle for [terminal-mac](https://github.com/govijr/terminal-mac) guest VMs in Claude Code.

```
MCP call ──▶ PreToolUse hook ──▶ paused/stopped? ──▶ vm-up.sh (resume 0.3 s · boot ~15 s)
                              └─▶ marks last-use/<vm>
work ends ──▶ terminal-mac pause <vm>
idle long ──▶ (an idle watcher) vm-stop.sh <vm>
```

- `scripts/vm-up.sh <vm> [--show]` — resume or start, wait until the guest helper answers, optionally bring the window to the front.
- `scripts/vm-stop.sh <vm>` — shut the guest down through its Apple menu, without a person.
- `scripts/wake-hook.sh` — the hook: finds the VM from the session's `terminal-mac mcp <vm>` process.
- `~/Library/Application Support/terminal-mac/last-use/<vm>` — last-use time, for an idle watcher.

Requires the `terminal-mac` CLI and its MCP server registered as `terminal-mac`. `vm-stop.sh` clicks fixed points on the default 1280x800 guest display.
