#!/bin/bash
# A second tailscaled, on a second tailnet, beside Tailscale.app.
# Userspace networking: no TUN, no route or DNS change on macOS; inbound
# tailnet connections reach this Mac's localhost.
set -euo pipefail

LABEL=io.github.jongwony.tailnet-inbound
BIN="$HOME/.local/tailnet-inbound/bin"
STAGE="$BIN.staging"
STATE="$HOME/Library/Application Support/tailnet-inbound"
SOCK="$STATE/tailscaled.sock"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
APP_CLI=/Applications/Tailscale.app/Contents/MacOS/Tailscale
DOMAIN="gui/$(id -u)"

ts() { "$BIN/tailscale" --socket="$SOCK" "$@"; }
loaded() { launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; }

# The app's CLI version, else the latest tailscale.com module.
target_version() {
  local v=""
  if [ -x "$APP_CLI" ]; then v="$("$APP_CLI" version 2>/dev/null | head -1 || true)"; fi
  if [ -z "$v" ] && command -v go >/dev/null 2>&1; then
    v="$(go list -m -f '{{.Version}}' tailscale.com@latest 2>/dev/null || true)"
    v="${v#v}"
  fi
  printf '%s' "$v"
}

built_version() {
  [ -x "$BIN/tailscale" ] || return 0
  "$BIN/tailscale" version 2>/dev/null | head -1 | cut -d- -f1 || true
}

build() {
  command -v go >/dev/null 2>&1 || { echo "go not found: install Go (brew install go)" >&2; exit 2; }
  rm -rf "$STAGE"
  mkdir -p "$STAGE" "$BIN"
  GOBIN="$STAGE" go install "tailscale.com/cmd/tailscale@v$1" "tailscale.com/cmd/tailscaled@v$1" \
    || { rm -rf "$STAGE"; exit 1; }
  # tailscale last: built_version reads it, so an interrupted move reads as stale.
  mv -f "$STAGE/tailscaled" "$BIN/tailscaled"
  mv -f "$STAGE/tailscale" "$BIN/tailscale"
  rmdir "$STAGE"
}

ensure_current() {
  local want have
  want="$(target_version)"
  have="$(built_version)"
  if [ -z "$want" ]; then
    [ -n "$have" ] && return 0
    echo "no version to build: install Tailscale.app or Go" >&2
    exit 2
  fi
  if [ "$have" != "$want" ]; then
    echo "building ${have:-none} -> $want" >&2
    build "$want"
  fi
}

write_plist() {
  mkdir -p "$STATE" "$(dirname "$PLIST")"
  cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array>
    <string>$BIN/tailscaled</string>
    <string>--tun=userspace-networking</string>
    <string>--statedir=$STATE</string>
    <string>--socket=$SOCK</string>
    <string>--port=0</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$STATE/tailscaled.log</string>
  <key>StandardErrorPath</key><string>$STATE/tailscaled.log</string>
</dict></plist>
PL
  plutil -lint "$PLIST" >/dev/null
}

wait_daemon() {
  local i
  for i in $(seq 1 15); do
    case "$(backend)" in ''|NoState) ;; *) return 0 ;; esac
    /bin/sleep 1
  done
  echo "daemon did not answer on $SOCK" >&2
  return 1
}

backend() {
  ts status --json 2>/dev/null | python3 -c 'import json,sys;print(json.load(sys.stdin).get("BackendState",""))' 2>/dev/null || true
}

wait_unloaded() {
  local i
  for i in $(seq 1 10); do
    loaded || return 0
    /bin/sleep 1
  done
}

cmd_on() {
  ensure_current
  write_plist
  if loaded; then
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    wait_unloaded
  fi
  if ! launchctl bootstrap "$DOMAIN" "$PLIST" || ! wait_daemon; then
    cmd_off
    echo "on failed: left off" >&2
    exit 1
  fi
  if [ "$(backend)" = "NeedsLogin" ]; then echo "needs login: $0 login" >&2; fi
}

# Off holds across logins (plist removed); state stays, so the next on needs no login.
cmd_off() {
  if loaded; then launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true; fi
  rm -f "$PLIST"
}

# An option the host left unsubstituted arrives as the literal ${user_config...}.
node_hostname() {
  local h="${1:-${TAILNET_INBOUND_HOSTNAME:-}}"
  case "$h" in
    ''|'${'*) h="$(scutil --get LocalHostName 2>/dev/null || hostname -s)-inbound" ;;
  esac
  printf '%s' "$h"
}

cmd_status() {
  local have want
  echo "daemon:      $(loaded && echo running || echo off)"
  have="$(built_version)"
  want="$(target_version)"
  if [ -n "$want" ] && [ "$have" != "$want" ]; then
    echo "built:       ${have:-none}   target: $want   (rebuilt at next on)"
  else
    echo "built:       ${have:-none}   target: ${want:-unknown}"
  fi
  if loaded; then
    ts status --json 2>/dev/null | python3 -c '
import json, sys
d = json.load(sys.stdin); s = d.get("Self") or {}
print("backend:    ", d.get("BackendState"))
if s.get("DNSName"):
    print("self:       ", s["DNSName"].rstrip("."), (s.get("TailscaleIPs") or [""])[0], "keyExpiry", s.get("KeyExpiry"))
for p in (d.get("Peer") or {}).values():
    print("  peer:     ", p["DNSName"].rstrip("."), (p.get("TailscaleIPs") or [""])[0], "online" if p.get("Online") else "offline")
' || echo "backend:     unreachable"
  fi
  if [ -x "$APP_CLI" ]; then
    echo "app tailnet: $("$APP_CLI" status --json 2>/dev/null | python3 -c 'import json,sys;d=json.load(sys.stdin);print(d.get("BackendState"),(d.get("CurrentTailnet") or {}).get("Name"))' 2>/dev/null || echo unreachable)"
  fi
}

cmd_check() {
  local port="${1:-5900}" ip banner
  loaded || { echo "fail: daemon off" >&2; exit 1; }
  ip="$(ts ip -4 2>/dev/null)" || { echo "fail: no tailnet address (backend $(backend))" >&2; exit 1; }
  banner="$( (/bin/sleep 3) | ts nc "$ip" "$port" 2>/dev/null | head -c 12 || true)"
  if [ -n "$banner" ]; then
    echo "ok: $ip:$port answers ${banner%$'\n'}"
  else
    echo "fail: no answer from $ip:$port" >&2
    exit 1
  fi
}

case "${1:-status}" in
  toggle)
    if loaded; then cmd_off; echo STOPPED; else cmd_on; echo STARTED; fi ;;
  on)     cmd_on; echo STARTED ;;
  off)    cmd_off; echo STOPPED ;;
  status) cmd_status ;;
  check)  cmd_check "${2:-}" ;;
  login)
    loaded || { echo "daemon off: $0 on first" >&2; exit 1; }
    ts up --hostname="$(node_hostname "${2:-}")" --accept-dns=false --accept-routes=false --timeout=900s ;;
  uninstall)
    cmd_off
    rm -rf "$BIN" "$STAGE" "$STATE"
    rmdir "$(dirname "$BIN")" 2>/dev/null || true
    echo "removed; the node stays in the tailnet's admin console until deleted there" ;;
  *)
    echo "usage: $0 {toggle|on|off|status|check [port]|login [hostname]|uninstall}" >&2
    exit 2 ;;
esac
