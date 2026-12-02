---
name: tailnet-inbound
description: Toggle, check, log in or remove the second tailscaled that keeps this Mac reachable from a second tailnet while Tailscale.app stays on its own, so devices on that tailnet (a phone or tablet running a screen-sharing client) reach this Mac. Use when the user asks to toggle it on or off, asks for its status, cannot reach this Mac from a device on the second tailnet, or the second node needs a login again ("tailnet-inbound", "second tailnet").
---

# tailnet-inbound

## State

- Two tailscaled run on this Mac. Tailscale.app holds its own tailnet and is never switched here. The second one is open-source `tailscale`/`tailscaled` built with `go install` into `~/.local/tailnet-inbound/bin`, off PATH, so it shadows nothing that calls the app's CLI.
- The second one runs `--tun=userspace-networking --port=0` with its own socket and state in `~/Library/Application Support/tailnet-inbound/`: it adds no route or DNS to macOS, and an inbound connection on its tailnet address reaches this Mac's localhost. It reaches no device on the second tailnet from this Mac.
- It is a LaunchAgent: it runs only while the user is logged in to macOS. Off removes the agent and keeps the state, so the next on needs no login.
- There is no background updater. Each on rebuilds first when the built version differs from Tailscale.app's CLI version, or from the latest `tailscale.com` module when the app is absent; the build takes about a minute, and longer on an empty Go cache.
- Prerequisites, the open-ACL warning and the statusline signature are in the plugin's `README.md`.

## Procedure

All through `bash "${CLAUDE_PLUGIN_ROOT}/scripts/tailnet-inbound.sh"`.

- **Toggle** → `toggle`, run as a background Bash because a rebuild can outlast the Bash tool's timeout; a `building X -> Y` line means one is running. It prints `STARTED` or `STOPPED`, or `on failed: left off`. `on` and `off` set one side; `on` runs in the background the same way. A `needs login` line after `STARTED` → login below. Report the state in one line.
- **Status, or a device cannot connect** → `status`, then `check` (port 5900 by default, or `check <port>`), which dials the node's own tailnet address and needs the service to speak first: VNC on 5900 does, HTTP does not. `daemon: off` → it is toggled off. Backend `NeedsLogin` → login below. `check` ok while the device still fails → the device side: its Tailscale on, on the second tailnet's account, and online in `status`'s peer list. After any change, `app tailnet:` must still read as before.
- **Login** (first on, key expiry, `NeedsLogin`) → `TAILNET_INBOUND_HOSTNAME='${user_config.hostname}'` before `login`, run as a background Bash; read the `https://login.tailscale.com/a/…` URL from its output and hand it to the user, whose approval in the browser completes it. Key expiry shows in `status`; disabling it in the admin console is the user's.
- **Remove** → `uninstall`. The node stays in the tailnet's admin console until the user deletes it there.
