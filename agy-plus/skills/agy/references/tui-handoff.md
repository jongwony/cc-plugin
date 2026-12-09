# Interactive hand-off — an `agy --print` run that needs the TUI

Headless print mode cannot prompt. Where a run stops on a request that waits on an
answer, open the same conversation in agy's interactive TUI, in a terminal the user can
see, for that one step; every other step stays in `agy --print`.

## Tool approval

- **Signal**: a `"status":"SUCCESS"` payload carrying `denied_actions` (e.g.
  `{"action":"command","display_name":"Bash"}`), with stderr reading
  `a tool required the "command" permission that headless mode cannot prompt for, so it was auto-denied`.
- **Open the conversation in a visible terminal**, from the same directory, with the
  denied step as the only work of the turn:
  `agy --conversation <SESSION_ID> -i '<prompt that repeats only the denied step>'`.
  Pass `--model` again where the run named one (SKILL.md step 6).
- **In a folder agy has not trusted, the TUI first asks
  `Do you trust the contents of this project?`.** `Yes, I trust this folder` adds the
  folder to `trustedWorkspaces` in `~/.gemini/antigravity-cli/settings.json`.
- **The user answers the tool confirmation in that terminal.** An approval that stores
  its grant adds the rule (e.g. `command(date)`) to `permissions.allow` in
  `~/.gemini/antigravity-cli/settings.json`.
- **Exit the TUI, then continue headless**: `agy-run.sh -S <SESSION_ID>` with the same
  `-m` and `-C`. Under the stored grant the resumed run executes the step, with no
  `denied_actions`.
