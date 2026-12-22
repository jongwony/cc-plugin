#!/usr/bin/env python3
"""Prepare a new codex session on codex's shared app-server daemon for one run.

codex-run.sh --daemon runs this with its resolved options, then hands the turn to
`codex exec --remote`. This starts the session, sets its model, effort, sandbox,
directory, tier and sub-agent setting, names it, and prints the daemon's socket
path and the session id on stdout. The banner and diagnostics go to stderr; exit 1
on a failure. With --interrupt, if the run's turn is still going, it interrupts it,
stops the commands and sub-agents it started, and exits 0.
"""

import argparse
import base64
import json
import os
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
        raise Failure(
            f"codex's daemon is not reachable ({reason}): if it is not running, start it "
            "in your own terminal with `codex app-server daemon start`"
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
        self.call(
            "initialize",
            {
                "clientInfo": {"name": "codex_plus", "title": "codex-plus", "version": "1"},
                "capabilities": {"experimentalApi": True},
            },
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

    def call(self, method, params):
        request = self.send(method, params)
        while True:
            message = self._receive()
            if message.get("id") == request and "method" not in message:
                if "error" in message:
                    raise Failure(f"{method}: {message['error'].get('message')}")
                return message["result"]


def settings(args):
    config = {"model_reasoning_effort": args.effort, **NETWORKED[args.sandbox]}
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
    started = server.call(
        "thread/start",
        {
            "cwd": args.cwd,
            "model": args.model,
            "sandbox": "read-only",
            "config": {"model_reasoning_effort": args.effort},
        },
    )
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


def stop_session(server, thread, turns):
    for turn in turns:
        if turn.get("status") == "inProgress":
            try:
                server.call("turn/interrupt", {"threadId": thread, "turnId": turn["id"]})
            except Failure as error:  # the turn can end first
                log(f"warning: session {thread}: {error}")
    server.call("thread/backgroundTerminals/clean", {"threadId": thread})


def interrupt(path, thread):
    server = AppServer(path)
    try:
        # The session was new, so its first turn is the run's; a later one is the user's.
        listing = {"threadId": thread, "limit": 1, "sortDirection": "asc"}
        turns = server.call("thread/turns/list", listing).get("data") or []
        if not turns or turns[0].get("status") != "inProgress":
            return
        stop_session(server, thread, turns)
        spawned = server.call("thread/list", {"ancestorThreadId": thread}).get("data") or []
        for child in spawned:
            if (child.get("status") or {}).get("type") == "notLoaded":
                continue
            turns = server.call("thread/turns/list", {"threadId": child["id"], "limit": 1})
            stop_session(server, child["id"], turns.get("data") or [])
        log(f"interrupted the turn left running in session {thread}")
    finally:
        server.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--codex")
    parser.add_argument("--interrupt", nargs=2, metavar=("SOCKET", "SESSION"))
    parser.add_argument("--model")
    parser.add_argument("--effort")
    parser.add_argument("--sandbox", choices=sorted(POLICY_TYPES))
    parser.add_argument("--cwd")
    parser.add_argument("--tier")
    parser.add_argument("--no-subagents", action="store_true")
    args = parser.parse_args()
    if args.interrupt:
        try:
            interrupt(*args.interrupt)
        except (Failure, OSError, ValueError, KeyError, TypeError) as error:
            log(f"warning: session {args.interrupt[1]} may still be running: {error}")
        return 0
    if not (args.codex and args.model and args.effort and args.sandbox and args.cwd):
        parser.error("--codex, --model, --effort, --sandbox and --cwd are required")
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
