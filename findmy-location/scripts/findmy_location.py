#!/usr/bin/env python3
"""Print Find My's device-list rows, as the app shows them, in one JSON line."""
import argparse
import datetime
import fcntl
import json
import os
import pathlib
import subprocess
import sys
import time

FINDMY = "com.apple.findmy"
READ = pathlib.Path(__file__).with_name("read_rows.mjs")
MARKER = "FINDMY_ROWS "
ROW_ID = " ID: ListEntityRow"
REFRESH_WAIT_S = 10
FRESH_POLL_S = 2
FRESH_CAP_S = 30
NOT_A_LOCATION = ("일시 정지됨", "발견된 위치 없음")
SHORT_TIMEOUT_S = 5
WAKE = ["caffeinate", "-u", "-t", "120"]
WAKE_SETTLE_S = 4  # the user's Apple Watch may unlock the Mac on the wake; a Locked Use run must not start meanwhile
UNOBSERVED = "could not observe a protected GUI session becoming unlocked"
LOCKED_USE_ERRORS = ("Locked Use", "peerUnavailable")
RELOCK_WAIT_S = 45
UNNAMED_WAIT_S = 10
RELOCK_POLL_S = 1
RELOCK_SETTLE_S = 6
LOCK_PATH = pathlib.Path.home() / "Library" / "Caches" / "findmy-location" / "session.lock"
LOCK_WAIT_S = 300
LOCK_POLL_S = 1
QUIT_WAIT_S = 5


class OcuError(Exception):
    pass


class ReadFailed(OcuError):
    """`ocu js` ran and gave no rows that count as read."""


class Unsettled(ReadFailed):
    """No two reads in a row showed the same rows, so none is known to be whole."""


def row_text(line):
    """`<index> <role> [(selected)] [Description:] <text> ID: ListEntityRow…` → `<text>`."""
    parts = line.split(ROW_ID, 1)[0].strip().split(" ", 2)
    text = parts[2] if len(parts) == 3 else ""
    for prefix in ("(selected) ", "Description: "):
        if text.startswith(prefix):
            text = text[len(prefix):]
    return text


def run_bounded(cmd):
    """Run a short command; return (stdout, None) on success or (None, reason)."""
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=SHORT_TIMEOUT_S)
    except subprocess.TimeoutExpired:
        return None, "%s timed out after %ds" % (cmd[0], SHORT_TIMEOUT_S)
    except OSError as exc:
        return None, "%s could not start: %s" % (cmd[0], exc)
    if proc.returncode != 0:
        return None, "%s exited %d: %s" % (cmd[0], proc.returncode, (proc.stderr.strip() or "no output")[-200:])
    return proc.stdout.strip(), None


def wake_display(force=False):
    if not force and run_bounded(["pgrep", "-f", "caffeinate -u"])[0]:
        return
    try:
        subprocess.Popen(WAKE, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    except OSError:
        return
    time.sleep(WAKE_SETTLE_S)


def relocked(error):
    """Wait for the lock behind a failed read; True once the Mac reads locked, Locked Use is available and RELOCK_SETTLE_S has passed.

    An error that names Locked Use waits up to RELOCK_WAIT_S for the lock, any other up to UNNAMED_WAIT_S."""
    named = any(text in error for text in LOCKED_USE_ERRORS)
    deadline = time.monotonic() + (RELOCK_WAIT_S if named else UNNAMED_WAIT_S)
    while True:
        status = locked_use_status()
        if status and status[0] == "locked":
            break
        if time.monotonic() + RELOCK_POLL_S >= deadline:
            return False
        time.sleep(RELOCK_POLL_S)
    if not status[1]:
        return False
    time.sleep(RELOCK_SETTLE_S)
    return True


def ocu_js(args, unobserved=None):
    try:
        proc = subprocess.run(["ocu", "js", *args], capture_output=True, text=True, timeout=30)
    except subprocess.TimeoutExpired:
        raise OcuError("ocu js timed out after 30s")
    except OSError as exc:
        raise OcuError("ocu js could not start: %s" % exc)
    if proc.returncode != 0:
        tail = " | ".join(text.strip()[-200:] for text in (proc.stderr, proc.stdout) if text.strip())
        if unobserved:
            tail = unobserved + " | repeated: " + tail
        elif UNOBSERVED in tail:
            wake_display(force=True)
            return ocu_js(args, unobserved=tail)
        raise ReadFailed("ocu js exited %d: %s" % (proc.returncode, tail or "no output"))
    return proc.stdout


def read_rows():
    out = ocu_js(["--file", str(READ)])
    payload = [line[len(MARKER):] for line in out.splitlines() if line.startswith(MARKER)]
    try:
        lines = json.loads(payload[-1]) if payload else None
    except ValueError:
        lines = None
    if isinstance(lines, dict) and lines.get("unsettled"):
        raise Unsettled(str(lines["unsettled"]))
    if isinstance(lines, dict) and lines.get("error"):
        raise OcuError("Find My AX read failed: " + str(lines["error"]))
    if not isinstance(lines, list) or not all(isinstance(line, str) for line in lines):
        raise OcuError("unreadable ocu js output: " + out.strip()[-200:])
    return [row_text(line) for line in lines if ROW_ID in line]


def locked_use_status():
    """Return (session_state, available, blocker) from Locked Use, or None when it cannot be read."""
    out, _ = run_bounded(["open-computer-use", "locked-use", "status", "--json"])
    try:
        status = json.loads(out) if out else None
    except ValueError:
        status = None
    if not isinstance(status, dict):
        return None
    session = status.get("session") if isinstance(status.get("session"), dict) else {}
    blockers = status.get("blockers") if isinstance(status.get("blockers"), list) else []
    return session.get("state"), status.get("available") is True, (str(blockers[0]) if blockers else None)


def device_row(rows, device):
    prefix = device + ", "
    return next((row for row in rows if row.startswith(prefix)), None)


def is_fresh(rows, device):
    """The device's row exists and shows a location rather than a pause or no location."""
    row = device_row(rows, device)
    return row is not None and not any(marker in row for marker in NOT_A_LOCATION)


def wait_for_rows(result, device):
    """Read the rows once Find My has updated: poll until the device's row is fresh, or wait the fixed time when no device is named.

    A list that has not settled by the last read is the error."""
    if not device:
        time.sleep(REFRESH_WAIT_S)
        return read_rows()
    deadline = time.monotonic() + FRESH_CAP_S
    while True:
        result["fresh"], unsettled = None, None
        try:
            rows = read_rows()
            result["fresh"] = is_fresh(rows, device)
        except Unsettled as exc:
            unsettled = exc
        if result["fresh"] or time.monotonic() + FRESH_POLL_S >= deadline:
            if unsettled:
                raise unsettled
            return rows
        time.sleep(FRESH_POLL_S)


def refreshed_rows(result, device=None):
    """Bring Find My to the front, let it update, read, and return focus to the app that was in front."""
    front, reason = run_bounded(["osascript", "-e", 'tell application "System Events" to get bundle identifier of first process whose frontmost is true'])
    _, failed = run_bounded(["open", "-b", FINDMY])
    if failed:
        raise OcuError("Find My could not be brought forward: " + failed)
    result["refreshed"] = True
    try:
        return wait_for_rows(result, device)
    finally:
        if not front:
            result.update(focus_restored=False, message="front app unknown: " + (reason or "osascript returned nothing"))
        elif front != FINDMY:
            _, failed = run_bounded(["open", "-b", front])
            result.update(focus_restored=failed is None, message=failed)


class Lifecycle:
    """One session at a time: hold the lock, start Find My if needed, and quit it on the way out.

    The lock is an flock, so the kernel drops it when its holder dies; the file keeps the holder's pid only for diagnosis."""

    def __init__(self, result, path=None, wait_s=None):
        self.result = result
        self.path = path or LOCK_PATH
        self.wait_s = LOCK_WAIT_S if wait_s is None else wait_s
        self.fd = None

    def __enter__(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.fd = os.open(self.path, os.O_RDWR | os.O_CREAT, 0o644)
        started = time.monotonic()
        while True:
            try:
                fcntl.flock(self.fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                waited = time.monotonic() - started
                if waited >= self.wait_s:
                    holder = self.holder()
                    os.close(self.fd)
                    self.fd = None
                    raise OcuError("another session held Find My for %ds (pid %s); not read" % (self.wait_s, holder or "unknown"))
                time.sleep(LOCK_POLL_S)
        self.result["lock_waited_s"] = round(time.monotonic() - started)
        os.ftruncate(self.fd, 0)
        os.write(self.fd, str(os.getpid()).encode())
        return self

    def holder(self):
        try:
            return self.path.read_text().strip() or None
        except OSError:
            return None

    def __exit__(self, *exc):
        try:
            self.result["quit"] = quit_find_my()
        finally:
            os.ftruncate(self.fd, 0)
            fcntl.flock(self.fd, fcntl.LOCK_UN)
            os.close(self.fd)
            self.fd = None
        return False


def find_my_running():
    return run_bounded(["pgrep", "-x", "FindMy"])[0] is not None


def quit_find_my():
    """Quit Find My and confirm it is gone; True when it is not running afterwards."""
    if not find_my_running():
        return True
    run_bounded(["osascript", "-e", 'tell application id "%s" to quit' % FINDMY])
    deadline = time.monotonic() + QUIT_WAIT_S
    while time.monotonic() < deadline:
        if not find_my_running():
            return True
        time.sleep(0.5)
    return not find_my_running()


def read_find_my(result, args, again=False):
    """One whole read: check the lock, turn the display on where it is needed, refresh when asked or on a cold start, and read the rows."""
    status = locked_use_status()
    result["locked_session"] = locked = bool(status and status[0] == "locked")
    if locked and not status[1]:
        raise OcuError("the Mac is locked and Open Computer Use's Locked Use is not available"
                       + (" (" + status[2] + ")" if status[2] else "") + "; enabling it is the user's act")
    if locked:
        wake_display(force=again)
    result["cold_start"] = cold = result["cold_start"] or not find_my_running()
    if args.refresh or cold:
        result["rows"] = refreshed_rows(result, args.device)
    else:
        result["rows"] = read_rows()
        if args.device:
            result["fresh"] = is_fresh(result["rows"], args.device)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="bring Find My to the front for %d s so its locations update; a run that starts Find My does this anyway" % REFRESH_WAIT_S)
    parser.add_argument("--device", help="device name as Find My lists it; a refresh then waits, up to %d s, until its row shows a location" % FRESH_CAP_S)
    args = parser.parse_args(argv)
    result = {"status": "error", "rows": [], "refreshed": False, "locked_session": False, "focus_restored": None, "cold_start": False, "fresh": None, "lock_waited_s": None, "quit": None, "message": None, "read_at": None}
    try:
        with Lifecycle(result):
            try:
                read_find_my(result, args)
            except ReadFailed as exc:
                if UNOBSERVED in str(exc) or not relocked(str(exc)):
                    raise
                read_find_my(result, args, again=True)
        result["status"] = "ok"
    except OcuError as exc:
        result["message"] = str(exc)
    except OSError as exc:
        result["message"] = "Find My lock %s: %s" % (LOCK_PATH, exc)
    result["read_at"] = datetime.datetime.now().astimezone().isoformat(timespec="seconds")
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result["status"] == "ok" else 3


if __name__ == "__main__":
    sys.exit(main())
