#!/bin/bash
# Install every plugin in the cc-plugin marketplace for Claude Code.
# macOS-only plugins are opt-in — see SKIP_PLUGINS below.
# The plugin list is derived from the marketplace manifest, so adding or
# retiring a plugin needs no edit here beyond that list.
# Idempotent: a re-run adds new plugins and brings installed ones to the
# marketplace's current version.
#
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/jongwony/cc-plugin/main/scripts/install.sh | bash

set -eo pipefail

REPO="jongwony/cc-plugin"
MARKETPLACE="cc-plugin"
MANIFEST_URL="https://raw.githubusercontent.com/$REPO/main/.claude-plugin/marketplace.json"

# Opt-in plugins the default installer leaves out: each drives a macOS-only
# facility (pmset, Apple Notes, the macOS uninstall surface, an iOS/Android
# device attach, a whisper.cpp paste daemon, a second tailscaled, the Muse
# app's window, an iPhone's lock screen, ChatGPT's Skydive) or needs a terminal not everyone runs (a Rex pane).
# Install one deliberately:
#   claude plugin install <name>@cc-plugin
# The plugin list itself comes from the manifest; this is the one
# hand-maintained exclusion, and every name here is checked against the
# fetched manifest below so a retired plugin cannot linger in it.
SKIP_PLUGINS="caffeinate safe-uninstall handwriting voice-dictation agent-device-preflight rex-pane findmy-location tailnet-inbound muse iphone-unlock skydive"

command -v claude >/dev/null 2>&1 || { echo "Error: claude CLI not found. Install Claude Code first." >&2; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "Error: python3 not found." >&2; exit 1; }

echo "Adding marketplace..."
claude plugin marketplace add "https://github.com/$REPO" < /dev/null 2>/dev/null || true
# `add` leaves an existing clone at the commit it first fetched; `update`
# brings it to the source's current head.
claude plugin marketplace update "$MARKETPLACE" < /dev/null || true

echo "Fetching plugin list..."
plugins=$(curl -fsSL "$MANIFEST_URL" \
  | python3 -c "import json,sys; [print(p['name']) for p in json.load(sys.stdin)['plugins']]")

for s in $SKIP_PLUGINS; do
  [[ " ${plugins//$'\n'/ } " == *" $s "* ]] \
    || { echo "Error: SKIP_PLUGINS names '$s', which is not in the marketplace manifest. Remove it from scripts/install.sh." >&2; exit 1; }
done

installed=0
skipped=0
opted_out=""

for p in $plugins; do
  if [[ " $SKIP_PLUGINS " == *" $p "* ]]; then
    opted_out="$opted_out $p"
    continue
  fi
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
