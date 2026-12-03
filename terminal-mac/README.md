# terminal-mac

Lifecycle for [terminal-mac](https://github.com/govijr/terminal-mac) guest VMs in Claude Code: a guest wakes when a session's MCP tools use it, the session pauses it when done, and `vm-stop.sh` shuts it down without a person.

```bash
claude plugin install terminal-mac@cc-plugin   # not part of the bulk installer: needs the terminal-mac CLI
```

Sessions already running load the hook only after a restart; an idle watcher that pauses or stops guests should start after they have.

- `scripts/vm-up.sh <vm> [--show]` — resume or start (a guest mid-shutdown once it has stopped), wait until the guest runs and its helper answers, mark the guest used; `--show` brings the window to the front as soon as the VM runs. A resume takes about 1 s, a boot about 15 s. A guest still stopping after 45 s (a pending stop) makes it exit 2.
- `scripts/vm-stop.sh <vm> [--if-unchanged <mtime>]` — request the stop, click the guest's shutdown dialog, and power the VM off if it has not stopped within the wait; at most about 285 s (each bounded call and wait at its limit). Exit 3 means the guest was used while it ran and the remaining steps were skipped; its message says whether the stop stays pending with its dialog up or the shutdown goes on. The click supports only the default 1280x800 guest display; elsewhere the stop goes to the force. Coordinating several sessions on one guest — who may pause or stop it — is outside this plugin (ROO-232).
- `scripts/wake-hook.sh` — the PreToolUse hook on `mcp__terminal-mac__*`: marks use and wakes a paused or stopped guest (about 1 s from paused, 15 s from stopped, at most 90 s); marks a stopping guest without waking it; reports a stopping guest, several servers, an unwritable stamp or a failed wake to the session as context.
- `last-use/<vm>` under the terminal-mac data directory — the last-use time an idle watcher reads. A watcher outside Claude Code calls the scripts from the marketplace checkout, `~/.claude/plugins/marketplaces/cc-plugin/terminal-mac/scripts/`, which follows `claude plugin marketplace update` while the hook runs the installed copy: update both together (`claude plugin marketplace update cc-plugin && claude plugin update terminal-mac@cc-plugin`). A watcher reads the stamps under the same `TERMINAL_MAC_HOME` the sessions run with.
