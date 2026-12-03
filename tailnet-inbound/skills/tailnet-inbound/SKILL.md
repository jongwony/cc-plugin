---
name: tailnet-inbound
description: Toggle, check, log in or remove the second tailscaled that keeps this Mac reachable from a second tailnet while Tailscale.app stays on its own, so devices on that tailnet (a phone or tablet running a screen-sharing client) reach this Mac. Use when the user asks to toggle it on or off, asks for its status, cannot reach this Mac from a device on the second tailnet, or the second node needs a login again ("tailnet-inbound", "second tailnet").
---

# tailnet-inbound

## Prerequisites

- macOS. Tailscale.app (standalone) in `/Applications`, optional.
- Go (`brew install go`), with the default `GOTOOLCHAIN=auto` and network access: `tailscale.com` may need a newer Go than the one installed, which Go then fetches.
- python3 (Command Line Tools: `xcode-select --install`).

## State

- Two tailscaled run on this Mac. Tailscale.app holds its own tailnet and is never switched here. The second one is open-source `tailscale`/`tailscaled` built with `go install` into `~/.local/tailnet-inbound/bin`, off PATH, so it shadows nothing that calls the app's CLI.
- The second one runs `--tun=userspace-networking --port=0` with its own socket and state in `~/Library/Application Support/tailnet-inbound/`: it adds no route or DNS to macOS, and an inbound connection on its tailnet address reaches this Mac's localhost. Apps on this Mac reach no device on the second tailnet: no proxy is set up.
- It runs as a background process that `on` starts. It stops at logout or reboot and does not start by itself: the statusline mark shows whether it runs, and the user toggles it on. Off stops the process and keeps the state, so the next on needs no login.
- There is no background updater. Each on from off rebuilds first when the built version differs from Tailscale.app's CLI version, or from the latest `tailscale.com` module when the app is absent; an on while it runs changes nothing.
- The open-ACL warning and the statusline signature are in the plugin's `README.md`.

## Procedure

All through `bash "${CLAUDE_PLUGIN_ROOT}/scripts/tailnet-inbound.sh"`.

- **Toggle** → `toggle`, run as a background Bash because a rebuild can outlast the Bash tool's timeout; a `building X -> Y` line means one is running. `on` and `off` set one side; `on` runs in the background the same way, and on a running daemon it changes nothing. Report the outcome in one line:
  - `STARTED` or `STOPPED`. After `STARTED`, read `status` and dispatch on it: backend `Running` → started; `NeedsLogin` → login below; `NeedsMachineAuth` → the device needs approval in the second tailnet's admin console, which is the user's; `NoState`, `Starting` or `backend: unreachable` → it is still coming up: read `status` again after a while and dispatch again; `daemon: off` → it did not start: report that, with the tail of `~/Library/Application Support/tailnet-inbound/tailscaled.log`.
  - `cannot read the process list`: this Bash cannot list processes (a sandbox, say), so neither on nor off was done; report it as is.
  - `on failed: build <version> failed`: the rebuild failed: Go missing, `go install` failing, or the app's version has no `tailscale.com` tag (Tailscale.app on the unstable track, an odd minor).
  - `warning: version check skipped`: no target version was found, so it runs the existing build.
  - `no version to build`: no target version (Tailscale.app's version unreadable, or no module lookup) and nothing built yet.
- **Status, or a device cannot connect** → `status`, then `check` (port 5900 by default, or `check <port>`), which dials the node's own tailnet address and needs the service to speak first: VNC on 5900 does, HTTP does not. `daemon: off` when no `on` was just run → it is toggled off. Backend `NeedsLogin` → login below. `check` fails with `backend <state>` or `no tailnet address` → the node is not running on its tailnet (`NeedsLogin` → login below). `check` fails with `no answer from <ip>:<port>` → no banner arrived: on 5900, Screen Sharing (System Settings) is off or not listening; a service that waits for the client (HTTP) never answers this check, so there it proves nothing. `check` ok on 5900 must show a banner starting with `RFB` (Screen Sharing); another greeting means another service holds 5900, not a device-side fault. `check` ok while the device still fails → the device side: its Tailscale on, on the second tailnet's account, online in `status`'s peer list, and allowed by the second tailnet's ACL to reach this Mac on that port. Around any change, read `status` before and after: its `app tailnet:` line must read the same after (there is no such line when Tailscale.app is absent).
- **Login** (first on, key expiry, `NeedsLogin`) → `bash "${CLAUDE_PLUGIN_ROOT}/scripts/tailnet-inbound.sh" login '${user_config.hostname}'`, run as a background Bash; read the `https://login.tailscale.com/a/…` URL from its output and hand it to the user, whose approval in the browser completes it. Then read `status`: with Tailscale.app present, its `tailnet:` line must differ from `app tailnet:` (the same name means the approval went to the app's account); without the app, `tailnet:` must name the intended second tailnet. On the wrong tailnet, run login again and approve with the second tailnet's account; on a running node login forces reauthentication, which drops the second tailnet's connection, so it is never run over that tailnet. Key expiry shows in `status`; disabling it in the admin console is the user's.
- **Remove** → `uninstall`. The node stays in the tailnet's admin console until the user deletes it there.
