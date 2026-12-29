---
name: tailnet-inbound
description: Toggle, check, log in or remove the second tailscaled that keeps this Mac reachable from a second tailnet while Tailscale.app stays on its own, so devices on that tailnet (a phone or tablet running a screen-sharing client) reach this Mac. Use when the user asks to toggle it on or off, asks for its status, cannot reach this Mac from a device on the second tailnet, or the second node needs a login again ("tailnet-inbound", "second tailnet").
---

# tailnet-inbound

## Prerequisites

- Go (`brew install go`), with the default `GOTOOLCHAIN=auto` and network access; python3 (`xcode-select --install`); Tailscale.app optional.

## State

- A second userspace tailscaled on a second tailnet, beside Tailscale.app, which is never switched here. `on` has launchd start it at each login and restart it if it dies; `off` stops it and holds across logins until `on`. A newer Tailscale version takes `off` then `on`. The ACL warning and statusline signature are in `${CLAUDE_PLUGIN_ROOT}/README.md`.

## Procedure

All through `bash "${CLAUDE_PLUGIN_ROOT}/scripts/tailnet-inbound.sh"`; report what it prints as is.

- **Toggle** → `toggle` (or `on` / `off`), run as a background Bash: a rebuild can outlast the Bash tool's timeout. While it builds, the only change to make is `off`, which leaves it off once the build ends. If the build fails, fix the cause its output shows and run `on` again. After `STARTED`, give the daemon a few seconds to start, then read `status`; backend `NeedsLogin` → login.
- **Status, or a device cannot connect** → `status`, then `check` (port 5900 by default, or `check <port>`).
- **Login** → `login '${user_config.hostname}'` as a background Bash; hand the `https://login.tailscale.com/a/…` URL from its output to the user, whose browser approval completes it.
- **Remove** → `uninstall`, before the plugin itself is removed. The node stays in the tailnet's admin console until the user deletes it there.
