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
LABEL=io.github.jongwony.tailnet-inbound
DOMAIN="gui/$(id -u)"
# launchd starts the daemon at each login from this file, unless macOS has the job switched off: on writes it, off removes it.
JOB_PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
# Where versions before 0.2.0 kept it, which launchd does not read at login.
OLD_PLIST="$STATE/$LABEL.plist"
LOG="$STATE/tailscaled.log"
# on writes this first and off removes it first: gone when on ends = turned off meanwhile.
TURNING_ON="$STATE/turning-on"

ts() { "$BIN/tailscale" --socket="$SOCK" "$@"; }
# launchctl print: 112 no such domain (no GUI login), 113 no such service.
loaded() {
  local rc=0
  launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1 || rc=$?
  case "$rc" in
    0) return 0 ;;
    112|113) return 1 ;;
  esac
  echo "launchctl print $DOMAIN/$LABEL failed ($rc)" >&2
  exit 1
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

write_job_plist() {
  local tmp="$STATE/$LABEL.plist.tmp"
  mkdir -p "$STATE" "$(dirname "$JOB_PLIST")"
  cat > "$tmp" <<PL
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
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict></plist>
PL
  plutil -lint "$tmp" >/dev/null
  chmod 644 "$tmp"
  mv -f "$tmp" "$JOB_PLIST"
  if [ -f "$OLD_PLIST" ]; then
    rm -f "$OLD_PLIST"
    echo "now set to start at login. A Claude Code session opened before this update still turns off with the older script, which leaves the login start: reload plugins there first" >&2
  fi
}

# A loaded job with its binaries keeps running as it is and only gets its login
# file: updates happen when turning on from off.
cmd_on() {
  local failed=""
  mkdir -p "$STATE"
  : > "$TURNING_ON"
  { loaded && [ -n "$(built_version)" ]; } || ensure_current
  if [ -f "$TURNING_ON" ]; then
    write_job_plist
    if ! loaded; then
      mv -f "$LOG" "$LOG.1" 2>/dev/null || true
      launchctl bootstrap "$DOMAIN" "$JOB_PLIST" || failed=1
    fi
  fi
  [ -f "$TURNING_ON" ] || { cmd_off; echo "on stopped: turned off meanwhile; stays off" >&2; exit 1; }
  [ -z "$failed" ] || { echo "on failed: launchctl bootstrap (its error is above); the login file is written: $JOB_PLIST" >&2; exit 1; }
}

# The files go before the stop, so a failed stop still does not start at the next
# login. launchd stops the process and does not restart it; the state stays.
cmd_off() {
  local i kept=""
  rm -f "$TURNING_ON"
  rm -f "$JOB_PLIST" || kept=1
  if loaded; then
    launchctl bootout "$DOMAIN/$LABEL" || true
    for ((i = 0; i < 150; i++)); do /bin/sleep 0.2; loaded || break; done
    if loaded; then echo "off failed: job still loaded after 30s" >&2; exit 1; fi
  fi
  [ -z "$kept" ] || { echo "off failed: stopped, but it starts again at the next login: could not remove $JOB_PLIST" >&2; exit 1; }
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

# The job's state, then each last-exit line launchctl print has for it.
job_state() {
  launchctl print "$DOMAIN/$LABEL" 2>/dev/null \
    | awk '{sub(/^[[:space:]]+/, "")} /^state = / && !st {st = substr($0, 9)} /^last (exit|terminating) / {last = last ", " $0} END {print st last}' || true
}

cmd_status() {
  local have want st
  if loaded; then
    st="$(job_state)"
    if [ "${st%%,*}" = running ]; then
      echo "daemon:      $st"
    else
      echo "daemon:      loaded, not running (${st:-unknown}); log: $LOG"
    fi
  elif [ -f "$JOB_PLIST" ]; then
    echo "daemon:      not loaded: no Mac login yet, a failed start, or an off by a version before 0.2.0 (on starts it or prints launchctl's error; off clears the login start)"
  else
    echo "daemon:      off"
  fi
  if [ -f "$JOB_PLIST" ]; then echo "at login:    set to start, unless switched off in Login Items"; else echo "at login:    does not start (on sets it)"; fi
  have="$(built_version)"
  want="$(target_version)"
  if [ -n "$want" ] && [ "$have" != "$want" ]; then
    echo "built:       ${have:-none}   target: $want   (turning on from off rebuilds)"
  else
    echo "built:       ${have:-none}   target: ${want:-unknown}"
  fi
  if loaded; then
    ts status --json 2>/dev/null | python3 -c '
import json, sys
d = json.load(sys.stdin); s = d.get("Self") or {}
print("backend:    ", d.get("BackendState"))
print("tailnet:    ", (d.get("CurrentTailnet") or {}).get("Name"))
ips = s.get("TailscaleIPs") or []
if s.get("DNSName") or ips:
    print("self:       ", (s.get("DNSName") or "").rstrip(".") or "-", ips[0] if ips else "-", "keyExpiry", s.get("KeyExpiry"))
for p in (d.get("Peer") or {}).values():
    print("  peer:     ", p["DNSName"].rstrip("."), (p.get("TailscaleIPs") or [""])[0], "online" if p.get("Online") else "offline")
' 2>/dev/null || echo "backend:     unreachable; log: $LOG"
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
  loaded || { echo "fail: daemon off" >&2; exit 1; }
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
    if loaded; then cmd_off; echo STOPPED; else cmd_on; echo STARTED; fi ;;
  on)     cmd_on; echo STARTED ;;
  off)    cmd_off; echo STOPPED ;;
  status) cmd_status ;;
  check)  cmd_check "${2:-}" ;;
  login)
    loaded || { echo "daemon off: bash \"$0\" on first" >&2; exit 1; }
    ts up --hostname="$(node_hostname "${2:-}")" --accept-dns=false --accept-routes=false --timeout=900s ;;
  uninstall)
    cmd_off
    rm -rf "$BIN" "$STAGE" "$STATE"
    rmdir "$(dirname "$BIN")" 2>/dev/null || true
    echo "removed; the node stays in the tailnet's admin console until deleted there" ;;
  *)
    echo "usage: bash \"$0\" {toggle|on|off|status|check [port]|login [hostname]|uninstall}" >&2
    exit 2 ;;
esac
