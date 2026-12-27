# rules

choi's portable Claude Code rules: the ones that hold on any machine and carry no private identifiers. `rules/` holds only those, so every file in it applies wherever it is installed. `cloud-rules/` holds the rules that only cloud sessions load. Rules that only hold on choi's machine, or that carry private identifiers, stay in the local rules directory and are not published.

`<config>` below is the Claude configuration directory: `$CLAUDE_CONFIG_DIR` when it is set, otherwise `~/.claude`. Claude Code loads every rule in `<config>/rules/` that has no `paths` at session start; a session reads one that has `paths` when `rules/preferences.md` §Rules read at their moment sends it there.

| Where Claude runs | How these rules arrive |
|---|---|
| Claude Code on choi's machine | `<config>/rules/<file>.md` is a symlink into choi's working clone (`~/github/jongwony/cc-plugin/rules/`). The Mac follows that clone's checked-out branch (`main`) and changes when `git pull` runs there |
| Claude Code cloud session | the cloud environment's setup script, `scripts/cloud-setup.sh`, runs `scripts/install-rules.sh`, which writes the files in `rules/` and `cloud-rules/` into `<config>/rules/` |
| claude.ai chat | pasted by hand into the profile instructions (code-workflow rules left out) |
| Claude Duet | `duet-rules/duet.md`, pasted whole by hand into Duet's memory (below) |

Cloud environment setup script:

```bash
curl -fsSL https://raw.githubusercontent.com/jongwony/cc-plugin/main/scripts/cloud-setup.sh | bash
```

A failed rules install stops the setup, so the session does not start. To pin the rules to a version, run `scripts/install-rules.sh` on its own with `CC_RULES_REF=<sha-or-tag>` before `bash`. Confirm the result in the session with `/context`; a rule with `paths` is confirmed by its file in `<config>/rules/`.

Adding a rule file: put it in `rules/`, or in `cloud-rules/` for cloud sessions only, and list its path in `scripts/install-rules.manifest`, the one list both the Mac links and the cloud installer read. A rule with `paths` also gets the moment it is read in `rules/preferences.md` §Rules read at their moment. On the Mac, run the link loop below again.

Local symlinks, one per `rules/` entry in the manifest (after `git -C ~/github/jongwony/cc-plugin pull` has run on `main`):

```bash
repo=~/github/jongwony/cc-plugin
dst="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/rules"
sed -e 's/#.*//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' "$repo/scripts/install-rules.manifest" | grep '^rules/' |
while IFS= read -r p; do
  ln -sf "$repo/$p" "$dst/" && git -C "$dst" add "${p##*/}"
done
```

Then commit the links it staged, and nothing else, in the repository `<config>/rules/` belongs to.

Editing one of these rules: change it in cc-plugin through a branch and PR, not through the symlink.

## Claude Duet

Duet's Claude reads the text pasted into its memory; whether Duet's channels read it as its main coordinator does is not observed. The premise plugin reaches Duet through the account sync, as reported from Duet through another Claude session and not observed directly here: at 2026-12-13 05:41Z a Duet monitoring run saw premise 0.2.0, route 0.29.0 and the 13-line premise index; at 14:03Z Duet's fleet channel session saw the same index in its starting instructions, each line pointing into `~/.claude/plugins/synced/` where the documents sit. Whether Duet's main coordinator and its other channels receive the index, the index lines' own text (whether each carries its lead quote), and whether Duet follows the index are not observed. `duet.md` carries the three obligations compiled from `rules/preferences.md`. Neither the Mac link loop nor the cloud installer installs `duet-rules/duet.md`: it is not listed in `scripts/install-rules.manifest`.

Each line of it is compiled from an obligation whose authoritative home is below. When a line or its home changes, check whether the line still says what the home requires; a line that no longer does goes to choi to reword, and a rewording changes no home. Whenever `duet.md` changes, choi pastes it into Duet's memory again. The first paste of the three-line body waits until a run of Duet's main coordinator shows the premise index (ROO-553); until then Duet's memory keeps the earlier seven-line body.

| `duet.md` line | Authoritative home |
|---|---|
| Korean from the meaning | `rules/preferences.md` §Language |
| briefing sentences follow ASD-STE100 | `rules/preferences.md` §Externalization → Human-facing — documents |
| anything set up or changed whose effect shows only on first use | `rules/preferences.md` §Programming (first-use watch), §Language |
