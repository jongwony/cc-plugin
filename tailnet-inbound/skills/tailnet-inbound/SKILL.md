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
- It runs as a launchd job that `on` loads from a plist in that state folder; launchd restarts it if it dies. Off (or toggle) unloads the job, which stops it for good and keeps the state, so the next on needs no login. After a reboot or logout it stays off until toggled on: nothing is in `~/Library/LaunchAgents`. The statusline mark shows whether it runs.
- There is no background updater. Each on from off rebuilds first when the built version differs from Tailscale.app's CLI version, or from the latest `tailscale.com` module when the app is absent; an on while it runs changes nothing.
- The open-ACL warning and the statusline signature are in the plugin's `README.md`.

## Procedure

All through `bash "${CLAUDE_PLUGIN_ROOT}/scripts/tailnet-inbound.sh"`.

- **Toggle** → `toggle`, run as a background Bash because a rebuild can outlast the Bash tool's timeout; a `building X -> Y` line means one is running. `on` and `off` set one side; `on` runs in the background the same way. While an earlier toggle or on has not yet reported, run neither off nor toggle: tell the user it is still building, and toggle after it reports. Report the outcome in one line:
  - `STARTED` or `STOPPED`. After `STARTED`, read `status`.
  - `on failed: launchctl bootstrap`: launchd refused the job; report launchctl's message. Right after an off, toggle once more after a moment.
  - `on failed: build <version> failed`: the rebuild failed: Go missing, `go install` failing, or the app's version has no `tailscale.com` tag (Tailscale.app on the unstable track, an odd minor).
  - `warning: version check skipped`: no target version was found, so it runs the existing build.
  - `no version to build`: no target version (Tailscale.app's version unreadable, or no module lookup) and nothing built yet.
  - Any other non-zero exit → report its output as is.
- **Reading `status`** → on every read, dispatch on the backend: `Running` → started; `NeedsLogin` → login below; `NeedsMachineAuth` → the device needs approval in the second tailnet's admin console, which is the user's; anything else (`NoState`, `Starting`, `Stopped`, `backend: unreachable`) → read again a little later and dispatch again; still unsettled → report the backend and the tail of `~/Library/Application Support/tailnet-inbound/tailscaled.log` to the user. `daemon: off` when no `on` was just run → it is toggled off.
- **Status, or a device cannot connect** → `status`, then `check` (port 5900 by default, or `check <port>`), which dials the node's own tailnet address and needs the service to speak first: VNC on 5900 does, HTTP does not. `check` fails with `backend <state>` or `no tailnet address` → the node is not running on its tailnet; read `status` as above. `check` reports what the probe observed — `ok` with the banner, or `no answer from <ip>:<port>` — and the cause stays open: on 5900, `no answer` is consistent with Screen Sharing (System Settings) being off, but does not prove it; a service that waits for the client (HTTP) never answers this check. An `ok` on 5900 whose banner does not start with `RFB` means another service holds 5900. `check` ok → the Mac answered on that port; if the device still fails, the possible causes are the user's to look at: the device (its Tailscale on, on the second tailnet's account, online in `status`'s peer list, allowed by the second tailnet's ACL) or Screen Sharing's own access settings on this Mac. Around any change, read `status` before and after: its `app tailnet:` line must read the same after (there is no such line when Tailscale.app is absent).
- **Login** (first on, key expiry, `NeedsLogin`) → the configured hostname must be letters, digits and hyphens (empty, or left unsubstituted, is fine: the script falls back); if `${user_config.hostname}` substituted to anything else, tell the user and do not run the command. Otherwise `bash "${CLAUDE_PLUGIN_ROOT}/scripts/tailnet-inbound.sh" login '${user_config.hostname}'`, run as a background Bash; read the `https://login.tailscale.com/a/…` URL from its output and hand it to the user, whose approval in the browser completes it. Then read `status` and report the second daemon's `tailnet:` name to the user, with `app tailnet:` beside it when Tailscale.app is present; the user confirms it is the second tailnet. On the wrong tailnet, run login again and approve with the second tailnet's account; login forces reauthentication, which drops the node's connection, so it is never run over the second tailnet. Key expiry shows in `status`; disabling it in the admin console is the user's.
- **Remove** → `uninstall`. The node stays in the tailnet's admin console until the user deletes it there.
