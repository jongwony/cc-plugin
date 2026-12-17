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
MANIFEST_URL="https://raw.githubusercontent.com/$REPO/main/.claude-plugin/marketplace.json"

command -v claude >/dev/null 2>&1 || { echo "Error: claude CLI not found. Install Claude Code first." >&2; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "Error: python3 not found." >&2; exit 1; }

echo "Adding marketplace..."
claude plugin marketplace add "https://github.com/$REPO" < /dev/null 2>/dev/null || true
# `add` leaves an existing clone at the commit it first fetched; `update`
# brings it to the source's current head.
claude plugin marketplace update "$MARKETPLACE" < /dev/null || true

echo "Fetching plugin list..."
manifest=$(curl -fsSL "$MANIFEST_URL")
# An opt-in plugin drives a macOS-only facility or needs a particular app or
# terminal. Install one deliberately:
#   claude plugin install <name>@cc-plugin
list() {
  python3 -c "import json,sys; [print(p['name']) for p in json.loads(sys.argv[1])['plugins'] if ('opt-in' in p.get('tags', [])) == (sys.argv[2] == 'opt-in')]" "$manifest" "$1"
}
plugins=$(list default)
opted_out=$(list opt-in)
# A manifest without one tag is a stale copy, and would install all of them.
[[ -n "$opted_out" ]] || { echo "Error: the marketplace manifest marks no plugin opt-in; it may be a cached older copy. Try again in a few minutes." >&2; exit 1; }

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
