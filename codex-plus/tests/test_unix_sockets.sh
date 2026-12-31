#!/bin/bash
# A sandboxed codex-run.sh run reaches the network and no unix socket but the
# ones --unix-socket names. macOS only; needs the codex CLI and python3, no login.
# The wrapper starts a stand-in codex, which runs the probe under the real
# `codex sandbox` with the --config values the wrapper passed.
# Run: codex-plus/tests/test_unix_sockets.sh [path to codex-run.sh]
set -uo pipefail

HERE="$(cd -P -- "$(dirname -- "$0")" && pwd -P)"
RUN="${1:-$HERE/../scripts/codex-run.sh}"
export REAL_CODEX; REAL_CODEX="$(command -v codex)" || { echo "codex not found" >&2; exit 1; }
# Under /tmp: a socket's path has a length limit.
export DIR; DIR="$(mktemp -d /tmp/codex-run-test.XXXXXX)"
trap 'kill "$SERVER" 2>/dev/null; rm -rf "$DIR"' EXIT
mkdir "$DIR/bin" "$DIR/work" "$DIR/a b"
echo prompt > "$DIR/prompt.txt"

cat > "$DIR/server.py" <<'PY'
import http.server, os, socket, threading
d = os.environ["DIR"]
def unix(path):
    s = socket.socket(socket.AF_UNIX)
    s.bind(path)
    s.listen()
    while True:
        s.accept()[0].close()
for path in ("closed.sock", "a b/open.sock"):
    threading.Thread(target=unix, args=(f"{d}/{path}",), daemon=True).start()
class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(204)
        self.end_headers()
    def log_message(self, *_):
        pass
web = http.server.HTTPServer(("127.0.0.1", 0), Handler)
open(f"{d}/port", "w").write(str(web.server_port))
web.serve_forever()
PY

cat > "$DIR/probe.py" <<'PY'
import os, socket, urllib.request
d = os.environ["DIR"]
def unix(path):
    socket.socket(socket.AF_UNIX).connect(f"{d}/{path}")
def web(url):
    urllib.request.urlopen(url, timeout=20).close()
port = open(f"{d}/port").read()
for name, call, target in (
    ("closed", unix, "closed.sock"),
    ("named", unix, "a b/open.sock"),
    ("localhost", web, f"http://127.0.0.1:{port}/"),
    ("internet", web, "https://example.com"),
):
    try:
        call(target)
        print(f"{name}=reached", end=" ")
    except OSError as error:
        print(f"{name}={type(error).__name__}", end=" ")
print("rex=" + ("told" if os.environ.get("HOOK_SAW") else "silent"))
PY

cat > "$DIR/bin/codex" <<'SH'
#!/bin/bash
configs=()
while [[ $# -gt 0 ]]; do
  case "$1" in --config) configs+=(-c "$2"); shift 2 ;; *) shift ;; esac
done
export HOOK_SAW="${REX_BLOCK:-}"
cd "$DIR/work" && exec "$REAL_CODEX" sandbox "${configs[@]}" -- python3 "$DIR/probe.py"
SH
chmod +x "$DIR/bin/codex"

python3 "$DIR/server.py" & SERVER=$!
for _ in {1..50}; do [[ -s "$DIR/port" && -S "$DIR/a b/open.sock" ]] && break; sleep 0.1; done

FAILED=0
check() {
  local name="$1" want="$2" got; shift 2
  got="$(PATH="$DIR/bin:$PATH" REX_BLOCK=block:stand-in "$RUN" "$@" "$DIR/prompt.txt" 2>"$DIR/err")"
  if [[ "$got" == "$want" ]]; then echo "ok: $name"; else
    echo "FAIL: $name"; echo "  want: $want"; echo "  got:  $got"; tail -3 "$DIR/err"; FAILED=1
  fi
}

SHUT="closed=PermissionError named=PermissionError localhost=reached internet=reached rex=silent"
OPEN="closed=PermissionError named=reached localhost=reached internet=reached rex=silent"
check "workspace-write" "$SHUT"
check "read-only" "$SHUT" -s read-only
check "resume" "$SHUT" -S 00000000-0000-0000-0000-000000000000
check "workspace-write, a named socket" "$OPEN" --unix-socket "$DIR/a b/open.sock"
check "read-only, a named socket" "$OPEN" -s read-only --unix-socket "$DIR/a b/open.sock"
exit $FAILED
