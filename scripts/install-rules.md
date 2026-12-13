# rules

choi's portable Claude Code rules: the ones that hold on any machine and carry no private identifiers. `rules/` holds only those, so every file in it loads wherever it is installed. `cloud-rules/` holds the rules that only cloud sessions load. Rules that only hold on choi's machine, or that carry private identifiers, stay in the local rules directory and are not published.

`<config>` below is the Claude configuration directory: `$CLAUDE_CONFIG_DIR` when it is set, otherwise `~/.claude`. Claude Code loads every rule in `<config>/rules/` at session start.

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

A failed rules install stops the setup, so the session does not start. To pin the rules to a version, run `scripts/install-rules.sh` on its own with `CC_RULES_REF=<sha-or-tag>` before `bash`. Confirm the result in the session with `/context`.

Adding a rule file: put it in `rules/`, or in `cloud-rules/` for cloud sessions only, and list its path in `scripts/install-rules.manifest`, the one list both the Mac links and the cloud installer read. On the Mac, run the link loop below again.

Local symlinks, one per `rules/` entry in the manifest (after `git -C ~/github/jongwony/cc-plugin pull` has run on `main`), then commit the switch in the config directory:

```bash
repo=~/github/jongwony/cc-plugin
dst="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
sed -e 's/#.*//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' "$repo/scripts/install-rules.manifest" | grep '^rules/' |
while IFS= read -r p; do
  ln -sf "$repo/$p" "$dst/rules/" && git -C "$dst" add "rules/${p##*/}"
done
git -C "$dst" commit -m "rules: link the portable rules to the cc-plugin clone"
```

Editing one of these rules: change it in cc-plugin through a branch and PR, not through the symlink.

## Claude Duet

Duet's Claude reads the text pasted into its memory; whether Duet's channels read it as its main coordinator does is not observed. On 2026-12-13, before premise became its own plugin, the coordinator was observed running plugin hooks and reading files in its cloud container, with an empty premise index. choi reports that Duet's account sync now holds premise 0.2.0 and route 0.29.0, with a 13-line premise index; delivery of that index to the coordinator and to the channels is not yet observed (ROO-553). Lines 1–3 of `duet.md` restate premise documents and stay only until that delivery is observed, then are dropped (ROO-554); until then a premise revision in epistemic-protocols sends no signal here. Neither the Mac link loop nor the cloud installer installs `duet-rules/duet.md`: it is not listed in `scripts/install-rules.manifest`.

Each line of it is choi's compiled wording of an obligation whose authoritative home is below. When a line or its home changes, check whether the line still says what the home requires; a line that no longer does goes to choi to reword, and a rewording changes no home. Whenever `duet.md` changes, choi pastes it into Duet's memory again.

| `duet.md` line | Authoritative home |
|---|---|
| "not verified" for a state not directly observed | epistemic-protocols `premise/verification-discipline.md` §Observation Before Claim |
| options only when each leads to a different outcome · analysis before the question | epistemic-protocols `premise/gate-design.md` §Differential Future Requirement, §Content Placement Boundary |
| only the interpretation ambiguous → state the reading, proceed | epistemic-protocols `premise/approach-verification.md` §Intent over grammatical mood, Risk gate |
| Korean from the meaning | `rules/preferences.md` §Language |
| briefing sentences follow ASD-STE100 | `rules/preferences.md` §Externalization → Human-facing — documents |
| every referent named in full | `rules/preferences.md` §Externalization → Human-facing — documents |
| settings whose effect shows only on first use | `rules/preferences.md` §Programming (first-use watch) |

Settled departures, choi's decisions, which the check does not send back to choi:

- "options only when each leads to a different outcome · analysis before the question" leaves out gate-design's exemption for verification-purpose questions.
- "only the interpretation ambiguous → state the reading, proceed" leaves out the Risk gate's condition.
