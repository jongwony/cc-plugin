#!/bin/bash
# Install every plugin in the cc-plugin marketplace for Claude Code.
# Opt-in plugins are left out: the marketplace manifest tags them "opt-in".
# The plugin list and that tag both come from the manifest, so adding or
# retiring a plugin needs no edit here.
# Idempotent: a re-run adds new plugins and brings installed ones to the
# marketplace's current version.
#
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/jongwony/cc-plugin/main/scripts/install.sh | bash

set -eo pipefail

REPO="jongwony/cc-plugin"
MARKETPLACE="cc-plugin"

command -v claude >/dev/null 2>&1 || { echo "Error: claude CLI not found. Install Claude Code first." >&2; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "Error: python3 not found." >&2; exit 1; }

echo "Adding marketplace..."
claude plugin marketplace add "https://github.com/$REPO" < /dev/null 2>/dev/null || true
# `add` leaves an existing clone at the commit it first fetched; `update`
# brings it to the source's current head.
claude plugin marketplace update "$MARKETPLACE" < /dev/null \
  || { echo "Error: could not update the '$MARKETPLACE' marketplace, so nothing was installed. Re-run once the cause above is fixed." >&2; exit 1; }

echo "Reading plugin list..."
# Read once, from the clone Claude Code reports, the one `plugin install`
# resolves from: the list and the opt-in tags must come from one copy.
root=$(claude plugin marketplace list --json < /dev/null \
  | python3 -c "import json,sys; print(next((m.get('installLocation', '') for m in json.load(sys.stdin) if m.get('name') == sys.argv[1]), ''))" "$MARKETPLACE") || root=""
[[ -n "$root" ]] && manifest=$(cat "$root/.claude-plugin/marketplace.json") \
  || { echo "Error: no marketplace manifest found for '$MARKETPLACE'. Check 'claude plugin marketplace list' and re-run." >&2; exit 1; }
# An opt-in plugin drives a macOS-only facility or needs a particular app or
# terminal. Install one deliberately:
#   claude plugin install <name>@cc-plugin
list() {
  python3 -c "import json,sys; [print(p['name']) for p in json.loads(sys.argv[1])['plugins'] if ('opt-in' in p.get('tags', [])) == (sys.argv[2] == 'opt-in')]" "$manifest" "$1"
}
plugins=$(list default)
opted_out=$(list opt-in)
# A marketplace registered from an older branch or directory can update without
# error and still carry no tag; every opt-in plugin would then be installed.
[[ -n "$opted_out" ]] || { echo "Error: the '$MARKETPLACE' marketplace manifest marks no plugin opt-in, so nothing was installed. Check its source with 'claude plugin marketplace list' and re-run." >&2; exit 1; }

installed=0
skipped=0

for p in $plugins; do
  if claude plugin install "$p@$MARKETPLACE" < /dev/null 2>/dev/null; then
    installed=$((installed + 1))
    # Install leaves an already-installed plugin at its installed version.
    claude plugin update "$p@$MARKETPLACE" < /dev/null 2>/dev/null || true
    # Install does not guarantee activation: a plugin that was already
    # installed and later disabled reports "already installed" and stays off.
    # `enable` auto-detects the scope that disabled it; it exits non-zero
    # when the plugin is already enabled, which is the common case.
    claude plugin enable "$p@$MARKETPLACE" < /dev/null 2>/dev/null || true
  else
    echo "  Skipped: $p"
    skipped=$((skipped + 1))
  fi
done

echo ""
echo "Installed $installed plugin(s)."
[[ $skipped -gt 0 ]] && echo "$skipped skipped (already installed or unavailable)."
for p in $opted_out; do
  echo "Opt-in (macOS-only or needs a particular app), left out: $p — add it with: claude plugin install $p@$MARKETPLACE"
done
echo "Each plugin's README or SKILL.md states the prerequisite it needs, if any."
