# terminal-mac

Lifecycle for [terminal-mac](https://github.com/govijr/terminal-mac) guest VMs in Claude Code: a guest wakes when a session's MCP tools use it, the session pauses it when done, and `vm-stop.sh` shuts it down without a person.

```bash
claude plugin install terminal-mac@cc-plugin   # not part of the bulk installer: needs the terminal-mac CLI
```

- `scripts/vm-up.sh <vm> [--show]` — resume or start, wait until the guest helper answers, mark the guest used; `--show` brings the window to the front. A resume takes about 0.3 s, a boot about 15 s.
- `scripts/vm-stop.sh <vm> [--if-unchanged <mtime>]` — request the stop, click the guest's shutdown dialog, and power the VM off if it has not stopped within the wait; at most 253 s. Exit 3 means the guest was in use and was left as it was.
- `scripts/wake-hook.sh` — the PreToolUse hook on `mcp__terminal-mac__*`.
- `last-use/<vm>` under the terminal-mac data directory — the last-use time an idle watcher reads. A watcher outside Claude Code calls the scripts from the marketplace checkout, `~/.claude/plugins/marketplaces/cc-plugin/terminal-mac/scripts/`.
