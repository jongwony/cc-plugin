#!/usr/bin/env python3
"""Prepare a new codex session on codex's shared app-server daemon for one run.

codex-run.sh --daemon runs this with its resolved options, then hands the turn to
`codex exec --remote`. This starts the session, sets its model, effort, sandbox,
directory, tier, sub-agent setting and network proxy, names it, and prints the daemon's socket
path and the session id on stdout. The banner and diagnostics go to stderr; exit 1
on a failure.
"""

import argparse
import base64
import json
import os
import shlex
import socket
import struct
import subprocess
import sys

READ_ONLY_PROFILE = "codex_plus_read_only"
NETWORKED = {
    "read-only": {
        "default_permissions": READ_ONLY_PROFILE,
        f"permissions.{READ_ONLY_PROFILE}.extends": ":read-only",
        f"permissions.{READ_ONLY_PROFILE}.network.enabled": True,
    },
    "workspace-write": {"sandbox_workspace_write.network_access": True},
    "danger-full-access": {},
}
POLICY_TYPES = {
    "read-only": "readOnly",
    "workspace-write": "workspaceWrite",
    "danger-full-access": "dangerFullAccess",
}


class Failure(Exception):
    pass


def log(line):
    print(line, file=sys.stderr, flush=True)


def daemon_socket(codex):
    result = subprocess.run(
        [codex, "app-server", "daemon", "version"], capture_output=True, text=True
    )
    if result.returncode != 0:
        lines = (result.stderr or result.stdout).strip().splitlines()
        reason = lines[-1].strip() if lines else f"exit {result.returncode}"
        home = os.environ.get("CODEX_HOME")
        prefix = f"CODEX_HOME={shlex.quote(home)} " if home else ""
        raise Failure(
            f"codex's daemon is not reachable ({reason}): if it is not running, start it "
            f"in your own terminal with `{prefix}env -u REX_BLOCK codex app-server daemon start`"
        )
    try:
        info = json.loads(result.stdout)
        path = info["socketPath"]
    except (ValueError, KeyError, TypeError) as error:
        raise Failure(f"codex app-server daemon version: unreadable output ({error})")
    daemon, cli = info.get("appServerVersion"), info.get("cliVersion")
    if daemon != cli:
        log(f"warning: codex's daemon runs {daemon}, the CLI is {cli}")
    return path


class AppServer:
    """JSON-RPC over the daemon's control socket, which speaks WebSocket."""

    def __init__(self, path):
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.settimeout(60)
        # A long CODEX_HOME makes the daemon's path a symlink to a short one.
        self.sock.connect(os.path.realpath(path))
        key = base64.b64encode(os.urandom(16)).decode()
        self.sock.sendall(
            (
                "GET / HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\n"
                f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\n"
                "Sec-WebSocket-Version: 13\r\n\r\n"
            ).encode()
        )
        self.stream = self.sock.makefile("rb")
        status = self.stream.readline()
        if b" 101 " not in status:
            raise Failure(f"codex's daemon refused the connection: {status.decode().strip()}")
        while self.stream.readline().strip():
            pass
        self.last_id = 0
        self.warned = set()
        self.call(
            "initialize",
            {"clientInfo": {"name": "codex_plus", "title": "codex-plus", "version": "1"}},
        )
        self.send("initialized", want_reply=False)

    def close(self):
        self.stream.close()
        self.sock.close()

    def _frame(self, opcode, payload):
        size = len(payload)
        if size < 126:
            header = struct.pack(">BB", 0x80 | opcode, 0x80 | size)
        elif size < 65536:
            header = struct.pack(">BBH", 0x80 | opcode, 0x80 | 126, size)
        else:
            header = struct.pack(">BBQ", 0x80 | opcode, 0x80 | 127, size)
        mask = os.urandom(4)
        masked = bytes(byte ^ mask[i % 4] for i, byte in enumerate(payload))
        self.sock.sendall(header + mask + masked)

    def _read(self, size):
        data = self.stream.read(size)
        if len(data) < size:
            raise Failure("codex's daemon closed the connection")
        return data

    def _receive(self):
        message = b""
        while True:
            first, second = self._read(2)
            size = second & 0x7F
            if size == 126:
                (size,) = struct.unpack(">H", self._read(2))
            elif size == 127:
                (size,) = struct.unpack(">Q", self._read(8))
            payload = self._read(size)
            opcode = first & 0x0F
            if opcode == 8:
                raise Failure("codex's daemon closed the connection")
            if opcode == 9:
                self._frame(10, payload)
            elif opcode != 10:
                message += payload
                if first & 0x80:
                    return json.loads(message)

    def send(self, method, params=None, want_reply=True):
        body = {"method": method}
        if params is not None:
            body["params"] = params
        if want_reply:
            self.last_id += 1
            body["id"] = self.last_id
        self._frame(1, json.dumps(body).encode())
        return self.last_id

    def _warn(self, message):
        params = message.get("params") or {}
        if message.get("method") == "warning":
            text = params.get("message")
        elif message.get("method") == "configWarning":
            text = params.get("summary")
            if params.get("details"):
                text = f"{text} ({params['details']})"
        else:
            return
        if text not in self.warned:
            self.warned.add(text)
            log(f"warning: {text}")

    def call(self, method, params):
        request = self.send(method, params)
        while True:
            message = self._receive()
            self._warn(message)
            if message.get("id") == request and "method" not in message:
                if "error" in message:
                    raise Failure(f"{method}: {message['error'].get('message')}")
                return message["result"]


def settings(args):
    config = {"model_reasoning_effort": args.effort, **NETWORKED[args.sandbox]}
    if sys.platform == "darwin" and args.sandbox != "danger-full-access":
        # The same proxy codex-run.sh sets for a run without --daemon.
        config["features.network_proxy"] = {
            "enabled": True,
            "domains": {"*": "allow"},
            "allow_local_binding": True,
            "enable_socks5": False,
            "unix_sockets": {path: "allow" for path in args.unix_socket},
        }
    if args.no_subagents:
        config["agents.enabled"] = False
    resume = {"cwd": args.cwd, "model": args.model, "config": config, "excludeTurns": True}
    if args.sandbox == "read-only":
        resume["approvalPolicy"] = "never"
    else:
        resume["sandbox"] = args.sandbox
    if args.tier:
        resume["serviceTier"] = args.tier
    return resume


def check(args, thread, applied):
    sandbox = applied.get("sandbox") or {}
    kept = []
    if sandbox.get("type") != POLICY_TYPES[args.sandbox]:
        kept.append(f"sandbox {sandbox.get('type')}")
    elif args.sandbox != "danger-full-access" and not sandbox.get("networkAccess"):
        kept.append("no network")
    if args.sandbox == "read-only" and applied.get("approvalPolicy") != "never":
        kept.append(f"approval {applied.get('approvalPolicy')}")
    if applied.get("model") != args.model:
        kept.append(f"model {applied.get('model')}")
    if applied.get("cwd") != args.cwd:
        kept.append(f"directory {applied.get('cwd')}")
    if applied.get("reasoningEffort") != args.effort:
        kept.append(f"reasoning effort {applied.get('reasoningEffort')}")
    if kept:
        raise Failure(
            f"session {thread} did not take the settings asked for ({', '.join(kept)})"
        )


def prepare(args, path):
    server = AppServer(path)
    start = {
        "cwd": args.cwd,
        "model": args.model,
        "sandbox": "read-only",
        "config": {"model_reasoning_effort": args.effort},
    }
    if args.tier:
        start["serviceTier"] = args.tier
    started = server.call("thread/start", start)
    thread = started["thread"]["id"]
    server.call("thread/name/set", {"threadId": thread, "name": f"codex-plus {os.path.basename(args.cwd)}"})
    # The daemon applies a resume's settings only to a session with no subscriber.
    server.call("thread/unsubscribe", {"threadId": thread})
    applied = server.call("thread/resume", {**settings(args), "threadId": thread})
    server.close()
    check(args, thread, applied)
    log(f"session id: {thread}")
    sandbox = applied["sandbox"]
    network = " (network access enabled)" if sandbox.get("networkAccess") else ""
    log(f"model: {applied.get('model')}")
    log(f"reasoning effort: {applied.get('reasoningEffort')}")
    log(f"sandbox: {args.sandbox}{network}")
    return thread


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--codex", required=True)
    parser.add_argument("--model", required=True)
    parser.add_argument("--effort", required=True)
    parser.add_argument("--sandbox", choices=sorted(POLICY_TYPES), required=True)
    parser.add_argument("--cwd", required=True)
    parser.add_argument("--tier")
    parser.add_argument("--no-subagents", action="store_true")
    parser.add_argument("--unix-socket", action="append", default=[])
    args = parser.parse_args()
    try:
        path = daemon_socket(args.codex)
        thread = prepare(args, path)
    except (Failure, OSError, ValueError, KeyError, TypeError) as error:
        log(f"Error: {error}")
        return 1
    print(path)
    print(thread)
    return 0


if __name__ == "__main__":
    sys.exit(main())
