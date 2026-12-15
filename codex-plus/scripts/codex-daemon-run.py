#!/usr/bin/env python3
"""Run one codex turn on codex's shared app-server daemon and wait for it.

codex-run.sh --daemon execs this with its resolved options. The turn lives in the
daemon, so another terminal can open the session while it runs. Output keeps
codex-run.sh's contract: the answer on stdout and in --output, banner and
diagnostics on stderr, exit 0 only when the turn completed.
"""

import argparse
import base64
import errno
import json
import os
import signal
import socket
import stat
import struct
import subprocess
import sys

SANDBOX_POLICIES = {
    "read-only": {"type": "readOnly", "networkAccess": True},
    "workspace-write": {
        "type": "workspaceWrite",
        "writableRoots": [],
        "networkAccess": True,
        "excludeTmpdirEnvVar": False,
        "excludeSlashTmp": False,
    },
    "danger-full-access": {"type": "dangerFullAccess"},
}
INTERRUPT_GRACE_SECONDS = 10


class Failure(Exception):
    pass


class ConnectionLost(Failure):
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
        self.sock.connect(path)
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
        self.pending = []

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
        try:
            self.sock.sendall(header + mask + masked)
        except OSError as error:
            raise ConnectionLost(str(error))

    def _read(self, size):
        try:
            data = self.stream.read(size)
        except OSError as error:
            raise ConnectionLost(str(error))
        if len(data) < size:
            raise ConnectionLost("codex's daemon closed the connection")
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
                raise ConnectionLost("codex's daemon closed the connection")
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
            self.pending.append(message)

    def events(self):
        while True:
            yield self.pending.pop(0) if self.pending else self._receive()


def qualifies(item):
    """An answer is a final or unphased agent message with text beyond whitespace."""
    return (
        item.get("type") == "agentMessage"
        and item.get("phase") in (None, "final_answer")
        and bool((item.get("text") or "").strip())
    )


def write_output(path, answer):
    flags = os.O_WRONLY | os.O_CREAT | os.O_NOFOLLOW | os.O_CLOEXEC | os.O_NONBLOCK
    try:
        fd = os.open(path, flags, 0o644)
    except OSError as error:
        if error.errno == errno.ELOOP:
            raise Failure(f"{path} is a symbolic link: the answer was not written")
        raise Failure(f"{path}: {error.strerror}: the answer was not written")
    with os.fdopen(fd, "w", encoding="utf-8") as file:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_nlink > 1:
            raise Failure(
                f"{path} is not a regular file with a single link: the answer was not written"
            )
        os.ftruncate(fd, 0)
        file.write(answer)


class Run:
    def __init__(self, server):
        self.server = server
        self.thread = None
        self.turn = None
        self.stopped_by = None
        self.interrupt_request = None

    def stop(self, signum, _frame):
        if self.stopped_by is not None or self.thread is None:
            os._exit(128 + signum)
        self.stopped_by = signum
        signal.signal(signal.SIGALRM, lambda *_: os._exit(128 + signum))
        signal.alarm(INTERRUPT_GRACE_SECONDS)
        if self.turn is not None:
            self.interrupt()

    def interrupt(self):
        self.interrupt_request = self.server.send(
            "turn/interrupt", {"threadId": self.thread, "turnId": self.turn}
        )

    def start(self, args, prompt):
        config = {"model_reasoning_effort": args.effort}
        if args.no_subagents:
            config["agents.enabled"] = False
        settings = {
            "cwd": args.cwd,
            "model": args.model,
            "sandbox": args.sandbox,
            "config": config,
        }
        if args.tier:
            settings["serviceTier"] = args.tier
        if args.session:
            opened = self.server.call(
                "thread/resume", {**settings, "threadId": args.session, "excludeTurns": True}
            )
            if (opened["thread"].get("status") or {}).get("type") == "active":
                raise Failure(
                    f"session {args.session} has a turn running: wait for it to end or "
                    "interrupt it, then resume"
                )
        else:
            opened = self.server.call("thread/start", settings)
        self.thread = opened["thread"]["id"]
        log(f"session id: {self.thread}")

        turn = {
            "threadId": self.thread,
            "input": [{"type": "text", "text": prompt}],
            "cwd": args.cwd,
            "model": args.model,
            "effort": args.effort,
            "sandboxPolicy": SANDBOX_POLICIES[args.sandbox],
        }
        if args.sandbox == "read-only":
            turn["approvalPolicy"] = "never"
        if args.tier:
            turn["serviceTier"] = args.tier
        started = self.server.call("turn/start", turn)
        log(f"model: {args.model}")
        log(f"reasoning effort: {args.effort}")
        network = " (network access enabled)" if turn["sandboxPolicy"].get("networkAccess") else ""
        log(f"sandbox: {args.sandbox}{network}")
        self.turn = started["turn"]["id"]
        if self.stopped_by is not None:
            self.interrupt()

    def wait(self):
        """Returns the final message once this turn completes."""
        answer = None
        for message in self.server.events():
            method, params = message.get("method"), message.get("params") or {}
            if method is None:
                if message.get("id") == self.interrupt_request and "error" in message:
                    log(f"warning: turn/interrupt: {message['error'].get('message')}")
                continue
            if "id" in message:
                log(
                    f"waiting for an answer ({method}): open the session with "
                    f"`codex resume {self.thread}` or `codex agents`"
                )
                continue
            if params.get("threadId") not in (None, self.thread):
                continue
            if method == "warning":
                log(f"warning: {params['message']}")
            elif method == "configWarning":
                log(f"warning: {params['summary']}")
            elif method == "error":
                log(f"error: {params['error']['message']}")
            elif method == "model/rerouted":
                log(f"warning: model rerouted from {params['fromModel']} to {params['toModel']}")
            elif method == "item/completed" and params.get("turnId") == self.turn:
                if qualifies(params["item"]):
                    answer = params["item"]["text"]
            elif method == "turn/completed" and params["turn"]["id"] == self.turn:
                turn = params["turn"]
                if turn["status"] != "completed":
                    detail = (turn.get("error") or {}).get("message")
                    raise Failure(f"turn {turn['status']}" + (f": {detail}" if detail else ""))
                final = [item for item in turn.get("items") or [] if qualifies(item)]
                return final[-1]["text"] if final else answer or ""


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--codex", required=True)
    parser.add_argument("--model", required=True)
    parser.add_argument("--effort", required=True)
    parser.add_argument("--sandbox", required=True)
    parser.add_argument("--cwd", required=True)
    parser.add_argument("--tier")
    parser.add_argument("--session")
    parser.add_argument("--output")
    parser.add_argument("--no-subagents", action="store_true")
    parser.add_argument("prompt_file")
    args = parser.parse_args()

    run = None
    try:
        with open(args.prompt_file, encoding="utf-8") as file:
            prompt = file.read()
        run = Run(AppServer(daemon_socket(args.codex)))
        for signum in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
            signal.signal(signum, run.stop)
        run.server.call(
            "initialize",
            {"clientInfo": {"name": "codex_plus", "title": "codex-plus", "version": "1"}},
        )
        run.server.send("initialized", want_reply=False)
        run.start(args, prompt)
        answer = run.wait()
    except (Failure, OSError) as error:
        log(f"Error: {error}")
        if isinstance(error, ConnectionLost) and run and run.thread:
            log(f"The run may still be going: check session {run.thread} in `codex agents`.")
        if run and run.stopped_by is not None:
            return 128 + run.stopped_by
        return 1
    except Exception as error:
        log(f"Error: {type(error).__name__}: {error}")
        if run and run.turn is not None:
            try:
                run.interrupt()
            except Exception:
                pass
        if run and run.thread:
            log(f"The run may still be going: check session {run.thread} in `codex agents`.")
        if run and run.stopped_by is not None:
            return 128 + run.stopped_by
        return 1
    if run.stopped_by is not None:
        log(f"Error: stopped by signal {run.stopped_by} after the turn completed")
        return 128 + run.stopped_by
    if args.output:
        try:
            write_output(args.output, answer)
        except Failure as error:
            log(f"Error: {error}")
            return 1
    print(answer)
    return 0


if __name__ == "__main__":
    sys.exit(main())
