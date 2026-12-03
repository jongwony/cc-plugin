#!/bin/bash
# A second tailscaled, on a second tailnet, beside Tailscale.app.
# Userspace networking: no TUN, no route or DNS change on macOS; inbound
# tailnet connections reach this Mac's localhost.
set -euo pipefail

BIN="$HOME/.local/tailnet-inbound/bin"
STAGE="$BIN.staging"
STATE="$HOME/Library/Application Support/tailnet-inbound"
SOCK="$STATE/tailscaled.sock"
APP_CLI=/Applications/Tailscale.app/Contents/MacOS/Tailscale

ts() { "$BIN/tailscale" --socket="$SOCK" "$@"; }
DAEMON="^$BIN/tailscaled( |$)"
# pgrep exits 1 on no match; 2 or more means the process list could not be read.
running() {
  local rc=0
  pgrep -f "$DAEMON" >/dev/null 2>&1 || rc=$?
  [ "$rc" -le 1 ] || { echo "cannot read the process list" >&2; exit 3; }
  return "$rc"
}

# First line of a version output as x.y.z, or empty when it is not one.
norm_version() {
  local v
  v="$(printf '%s\n' "$1" | head -1 | cut -d- -f1)"
  v="${v#v}"
  [[ "$v" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || v=""
  printf '%s' "$v"
}

# The app's CLI version; the latest tailscale.com module only when the app is absent.
target_version() {
  local v=""
  if [ -x "$APP_CLI" ]; then
    v="$(norm_version "$("$APP_CLI" version 2>/dev/null || true)")"
  elif command -v go >/dev/null 2>&1; then
    v="$(norm_version "$( (cd / && GOFLAGS=-mod=mod go list -m -f '{{.Version}}' tailscale.com@latest) 2>/dev/null || true)")"
  fi
  printf '%s' "$v"
}

built_version() {
  [ -x "$BIN/tailscale" ] && [ -x "$BIN/tailscaled" ] || return 0
  norm_version "$("$BIN/tailscale" version 2>/dev/null || true)"
}

build() {
  command -v go >/dev/null 2>&1 || { echo "go not found: install Go (brew install go)" >&2; return 1; }
  rm -rf "$STAGE" && mkdir -p "$STAGE" "$BIN" || return 1
  (cd / && GOFLAGS=-mod=mod GOBIN="$STAGE" go install "tailscale.com/cmd/tailscale@v$1" "tailscale.com/cmd/tailscaled@v$1") \
    || { rm -rf "$STAGE"; return 1; }
  # tailscale last: built_version reads it, so an interrupted move reads as stale.
  mv -f "$STAGE/tailscaled" "$BIN/tailscaled" && mv -f "$STAGE/tailscale" "$BIN/tailscale" || return 1
  rmdir "$STAGE" 2>/dev/null || true
}

ensure_current() {
  local want have
  want="$(target_version)"
  have="$(built_version)"
  if [ -z "$want" ]; then
    if [ -n "$have" ]; then
      echo "warning: version check skipped (no Tailscale.app version, no module lookup); running $have" >&2
      return 0
    fi
    echo "no version to build: Tailscale.app's version unreadable, and no module lookup (app present, or offline, or Go missing)" >&2
    exit 2
  fi
  if [ "$have" != "$want" ]; then
    echo "building ${have:-none} -> $want" >&2
    build "$want" || { echo "on failed: build $want failed" >&2; exit 1; }
  fi
}

stop() {
  local i
  pkill -f "$DAEMON" 2>/dev/null || true
  for i in 1 2 3 4 5; do
    running || return 0
    /bin/sleep 1
  done
  pkill -KILL -f "$DAEMON" 2>/dev/null || true
  for i in 1 2 3; do
    running || return 0
    /bin/sleep 1
  done
}

# A running daemon is left as it is: updates happen when turning on from off.
cmd_on() {
  running && return 0
  ensure_current
  mkdir -p "$STATE"
  nohup "$BIN/tailscaled" --tun=userspace-networking --statedir="$STATE" --socket="$SOCK" --port=0 \
    </dev/null >>"$STATE/tailscaled.log" 2>&1 &
  disown
}

backend() {
  ts status --json 2>/dev/null | python3 -c 'import json,sys;print(json.load(sys.stdin).get("BackendState",""))' 2>/dev/null || true
}

# An option the host left unsubstituted arrives as the literal ${user_config...}.
# The fallback stays within the 63-character DNS label `tailscale up` requires.
node_hostname() {
  local h="${1:-}"
  case "$h" in
    ''|'${'*) h="$(scutil --get LocalHostName 2>/dev/null || hostname -s)"; h="${h:0:55}-inbound" ;;
  esac
  printf '%s' "$h"
}

cmd_status() {
  local have want
  if running; then echo "daemon:      running"; else echo "daemon:      off"; fi
  have="$(built_version)"
  want="$(target_version)"
  if [ -n "$want" ] && [ "$have" != "$want" ]; then
    echo "built:       ${have:-none}   target: $want   (rebuilt at next on)"
  else
    echo "built:       ${have:-none}   target: ${want:-unknown}"
  fi
  if running; then
    ts status --json 2>/dev/null | python3 -c '
import json, sys
d = json.load(sys.stdin); s = d.get("Self") or {}
print("backend:    ", d.get("BackendState"))
print("tailnet:    ", (d.get("CurrentTailnet") or {}).get("Name"))
if s.get("DNSName"):
    print("self:       ", s["DNSName"].rstrip("."), (s.get("TailscaleIPs") or [""])[0], "keyExpiry", s.get("KeyExpiry"))
for p in (d.get("Peer") or {}).values():
    print("  peer:     ", p["DNSName"].rstrip("."), (p.get("TailscaleIPs") or [""])[0], "online" if p.get("Online") else "offline")
' 2>/dev/null || echo "backend:     unreachable"
  fi
  if [ -x "$APP_CLI" ]; then
    echo "app tailnet: $("$APP_CLI" status --json 2>/dev/null | python3 -c 'import json,sys;d=json.load(sys.stdin);print(d.get("BackendState"),(d.get("CurrentTailnet") or {}).get("Name"))' 2>/dev/null || echo unreachable)"
  fi
}

cmd_check() {
  local port="${1:-5900}" ip out rc st
  case "$port" in
    ''|*[!0-9]*) echo "usage: bash \"$0\" check [port 1-65535]" >&2; exit 2 ;;
  esac
  [ "$port" -ge 1 ] && [ "$port" -le 65535 ] || { echo "usage: bash \"$0\" check [port 1-65535]" >&2; exit 2; }
  running || { echo "fail: daemon off" >&2; exit 1; }
  st="$(backend)"
  [ "$st" = Running ] || { echo "fail: backend ${st:-unreachable}" >&2; exit 1; }
  ip="$(ts ip -4 2>/dev/null)" || { echo "fail: no tailnet address (backend $(backend))" >&2; exit 1; }
  out="$( (/bin/sleep 3) | ts nc "$ip" "$port" 2>/dev/null )" && rc=0 || rc=$?
  if [ "$rc" = 0 ] && [ -n "$out" ]; then
    out="${out:0:12}"
    echo "ok: $ip:$port answers ${out%$'\n'}"
  else
    echo "fail: no answer from $ip:$port" >&2
    exit 1
  fi
}

case "${1:-status}" in
  toggle)
    if running; then stop; echo STOPPED; else cmd_on; echo STARTED; fi ;;
  on)     cmd_on; echo STARTED ;;
  off)    stop; echo STOPPED ;;
  status) cmd_status ;;
  check)  cmd_check "${2:-}" ;;
  login)
    running || { echo "daemon off: bash \"$0\" on first" >&2; exit 1; }
    reauth=""; [ "$(backend)" = Running ] && reauth="--force-reauth"
    ts up --hostname="$(node_hostname "${2:-}")" --accept-dns=false --accept-routes=false --timeout=900s $reauth ;;
  uninstall)
    stop
    rm -rf "$BIN" "$STAGE" "$STATE"
    rmdir "$(dirname "$BIN")" 2>/dev/null || true
    echo "removed; the node stays in the tailnet's admin console until deleted there" ;;
  *)
    echo "usage: bash \"$0\" {toggle|on|off|status|check [port]|login [hostname]|uninstall}" >&2
    exit 2 ;;
esac
