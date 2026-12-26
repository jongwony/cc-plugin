import contextlib
import importlib.util
import io
import json
import pathlib
import re
import shutil
import subprocess
import tempfile
import threading
import time
import unittest
from unittest import mock

SCRIPT = pathlib.Path(__file__).resolve().parents[1] / "scripts" / "findmy_location.py"
spec = importlib.util.spec_from_file_location("findmy_location", SCRIPT)
fl = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fl)

REAL_SLEEP = time.sleep
NB = " "
LIST_ROW = f"\t\t\t\t15 텍스트 Description: Phone A, 6.3km, 집{NB}· 지금{NB}· 거의 방전된 배터리 ID: ListEntityRow-ListEntityRow-ListEntityRow, Secondary Actions: Cancel, Scroll Down, Scroll Up"
SELECTED_ROW = "21 버튼 (selected) Phone A, 세부사항 열기, 43km, 예시시 견본리, 지금 ID: ListEntityRow-ListEntityRow, Secondary Actions: Cancel, Scroll Down, Scroll Up, 세부사항 열기, 36분, 재생"
NO_LOCATION = "13 텍스트 Description: Old B, 발견된 위치 없음 ID: ListEntityRow-ListEntityRow, Secondary Actions: Cancel, Name:이 기기 제거…"
MAP_PIN = "40 generic element Description: Phone A,지도 핀 ID: VKPointFeature"


def ocu_output(lines):
    return "help text [] ignored\n" + fl.MARKER + json.dumps(lines, ensure_ascii=False) + "\n"


def ioreg_says(locked):
    """JavaScript that stands in for what read_rows.mjs reads the lock state from; locked is an expression. Another user's session stays locked."""
    return ("import cp from 'node:child_process';\nimport { syncBuiltinESMExports } from 'node:module';\n"
            "cp.execFileSync = () => '\"IOConsoleUsers\" = ({\"kCGSSessionOnConsoleKey\"=No,\"CGSSessionScreenIsLocked\"=Yes},"
            "{\"kCGSSessionOnConsoleKey\"=Yes,\"CGSSessionScreenIsLocked\"=' + (" + locked + " ? 'Yes' : 'No') + '})';\nsyncBuiltinESMExports();\n")


def isolate(test, running=True):
    """Keep a test off the real Find My and the real lock: a temporary lock path, a stubbed app state and quit."""
    tmp = tempfile.TemporaryDirectory()
    test.addCleanup(tmp.cleanup)
    mock.patch.object(fl, "LOCK_PATH", pathlib.Path(tmp.name) / "session.lock").start()
    mock.patch.object(fl, "find_my_running", return_value=running).start()
    test.quit = mock.patch.object(fl, "quit_find_my", return_value=True).start()
    test.addCleanup(mock.patch.stopall)


def run_main(argv=()):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        code = fl.main(list(argv))
    return code, json.loads(out.getvalue())


class RowText(unittest.TestCase):
    def test_list_row_keeps_the_text_and_drops_the_actions_tail(self):
        self.assertEqual(fl.row_text(LIST_ROW), f"Phone A, 6.3km, 집{NB}· 지금{NB}· 거의 방전된 배터리")

    def test_selected_row_drops_the_marker_and_the_actions_tail(self):
        self.assertEqual(fl.row_text(SELECTED_ROW), "Phone A, 세부사항 열기, 43km, 예시시 견본리, 지금")

    def test_row_without_a_location(self):
        self.assertEqual(fl.row_text(NO_LOCATION), "Old B, 발견된 위치 없음")

    def test_read_rows_keeps_only_device_list_rows(self):
        with mock.patch.object(fl, "ocu_js", return_value=ocu_output([LIST_ROW, MAP_PIN, SELECTED_ROW])):
            self.assertEqual(fl.read_rows(), [fl.row_text(LIST_ROW), fl.row_text(SELECTED_ROW)])


class Output(unittest.TestCase):
    def setUp(self):
        self.status = mock.patch.object(fl, "locked_use_status", return_value=("unlocked", True, None)).start()
        isolate(self)

    def test_ok_prints_the_rows(self):
        with mock.patch.object(fl, "ocu_js", return_value=ocu_output([LIST_ROW])):
            code, result = run_main()
        self.assertEqual((code, result["status"], result["rows"], result["refreshed"]), (0, "ok", [fl.row_text(LIST_ROW)], False))

    def test_output_without_marker_is_an_error(self):
        with mock.patch.object(fl, "ocu_js", return_value="no marker here"):
            code, result = run_main()
        self.assertEqual((code, result["status"]), (3, "error"))
        self.assertIn("unreadable ocu js output", result["message"])

    def test_extractor_error_payload_is_an_error(self):
        with mock.patch.object(fl, "ocu_js", return_value=fl.MARKER + '{"error": "getAXState returned object, not text"}'):
            _, result = run_main()
        self.assertIn("getAXState returned object", result["message"])

    def test_nonzero_exit_is_an_error_with_its_tail(self):
        done = subprocess.CompletedProcess([], 1, "", "Accessibility not granted")
        with mock.patch.object(fl.subprocess, "run", return_value=done), mock.patch.object(fl, "UNNAMED_WAIT_S", 0):
            _, result = run_main()
        self.assertEqual(result["message"], "ocu js exited 1: Accessibility not granted")

    def test_timeout_is_an_error(self):
        with mock.patch.object(fl.subprocess, "run", side_effect=subprocess.TimeoutExpired("ocu", 30)):
            _, result = run_main()
        self.assertEqual(result["message"], "ocu js timed out after 30s")

    def test_every_outcome_carries_the_same_fields(self):
        with mock.patch.object(fl, "ocu_js", return_value=ocu_output([])):
            _, ok = run_main()
        with mock.patch.object(fl, "ocu_js", side_effect=fl.OcuError("x")):
            _, error = run_main()
        self.assertEqual(set(ok), set(error))


class Refresh(unittest.TestCase):
    def setUp(self):
        mock.patch.object(fl, "locked_use_status", return_value=("unlocked", True, None)).start()
        mock.patch.object(fl.time, "sleep").start()
        isolate(self)

    def commands(self, front="com.example.Front", fail=None):
        calls = []

        def bounded(cmd):
            calls.append(cmd)
            if cmd[0] == "osascript":
                return front, (None if front else "osascript exited 1: denied")
            return (None, "open failed") if fail and cmd[-1] == fail else ("", None)
        mock.patch.object(fl, "run_bounded", side_effect=bounded).start()
        return calls

    def test_refresh_brings_find_my_forward_waits_and_returns_focus(self):
        calls = self.commands()
        with mock.patch.object(fl, "ocu_js", return_value=ocu_output([LIST_ROW])):
            code, result = run_main(["--refresh"])
        self.assertEqual((code, result["refreshed"], result["focus_restored"]), (0, True, True))
        self.assertIn(["open", "-b", fl.FINDMY], calls)
        self.assertEqual(calls[-1], ["open", "-b", "com.example.Front"])
        fl.time.sleep.assert_any_call(fl.REFRESH_WAIT_S)

    def test_focus_returns_when_the_read_fails(self):
        calls = self.commands()
        with mock.patch.object(fl, "ocu_js", side_effect=fl.OcuError("boom")):
            _, result = run_main(["--refresh"])
        self.assertEqual((result["status"], result["focus_restored"]), ("error", True))
        self.assertEqual(calls[-1], ["open", "-b", "com.example.Front"])

    def test_unknown_front_app_is_reported(self):
        self.commands(front=None)
        with mock.patch.object(fl, "ocu_js", return_value=ocu_output([LIST_ROW])):
            _, result = run_main(["--refresh"])
        self.assertEqual(result["focus_restored"], False)
        self.assertIn("front app unknown", result["message"])

    def test_find_my_that_cannot_be_opened_is_an_error_without_a_read(self):
        self.commands(fail=fl.FINDMY)
        with mock.patch.object(fl, "ocu_js") as ocu:
            _, result = run_main(["--refresh"])
        ocu.assert_not_called()
        self.assertIn("could not be brought forward", result["message"])


class LockedSession(unittest.TestCase):
    def setUp(self):
        mock.patch.object(fl.time, "sleep").start()
        isolate(self)

    def test_locked_and_available_wakes_the_display_then_reads(self):
        mock.patch.object(fl, "locked_use_status", return_value=("locked", True, None)).start()
        mock.patch.object(fl, "run_bounded", return_value=(None, "pgrep exited 1: no output")).start()
        with mock.patch.object(fl.subprocess, "Popen") as popen, mock.patch.object(fl, "ocu_js", return_value=ocu_output([LIST_ROW])):
            code, result = run_main()
        popen.assert_called_once()
        self.assertEqual(popen.call_args[0][0], fl.WAKE)
        self.assertEqual((code, result["locked_session"]), (0, True))

    def test_a_running_display_wake_is_reused(self):
        mock.patch.object(fl, "locked_use_status", return_value=("locked", True, None)).start()
        mock.patch.object(fl, "run_bounded", return_value=("4242", None)).start()
        with mock.patch.object(fl.subprocess, "Popen") as popen, mock.patch.object(fl, "ocu_js", return_value=ocu_output([])):
            run_main()
        popen.assert_not_called()

    def test_locked_and_unavailable_is_an_error_without_ocu(self):
        mock.patch.object(fl, "locked_use_status", return_value=("locked", False, "client not approved")).start()
        with mock.patch.object(fl, "ocu_js") as ocu:
            code, result = run_main()
        ocu.assert_not_called()
        self.assertEqual(code, 3)
        self.assertIn("client not approved", result["message"])

    def test_unlocked_session_does_not_wake(self):
        mock.patch.object(fl, "locked_use_status", return_value=("unlocked", True, None)).start()
        with mock.patch.object(fl, "wake_display") as wake, mock.patch.object(fl, "ocu_js", return_value=ocu_output([])):
            run_main()
        wake.assert_not_called()


def refused(message, stderr=""):
    """A failed `ocu js` run: the evaluation error goes to stdout."""
    return subprocess.CompletedProcess(["ocu"], 1, "help text\nError: " + message + "\n", stderr)


class Retry(unittest.TestCase):
    """main() against a clock the sleeps and the reads advance; `events` holds what it did, in order."""
    UNOBSERVED = refused("Locked Use " + fl.UNOBSERVED + ".")
    HELD = refused("Locked Use belongs to another connection; GUI access is unavailable.")
    CLOSING = refused("Locked Use is unavailable. Enable and validate it in Open Computer Use settings.")
    PEER = refused("peerUnavailable(57)")
    NO_WINDOW = refused("Apple event error -10005: cgWindowNotFound")
    OK = subprocess.CompletedProcess(["ocu"], 0, ocu_output([LIST_ROW]), "")
    PAUSED_ROW = "\t15 텍스트 Description: Phone A, 6.3km, 집 · 일시 정지됨 ID: ListEntityRow-ListEntityRow"
    LOCKED = ("locked", True, None)
    OPEN = ("unlocked", True, None)

    def setUp(self):
        self.now, self.events, self.starts, self.state = [0.0], [], [], self.LOCKED
        self.read_takes = 0
        mock.patch.object(fl.time, "monotonic", side_effect=lambda: self.now[0]).start()
        mock.patch.object(fl.time, "sleep", side_effect=self.slept).start()
        self.wake = mock.patch.object(fl, "wake_display").start()
        self.status = mock.patch.object(fl, "locked_use_status", side_effect=lambda: self.state).start()
        mock.patch.object(fl, "run_bounded", side_effect=self.bounded).start()
        isolate(self)

    def slept(self, seconds):
        self.now[0] += seconds
        if seconds == fl.RELOCK_SETTLE_S:
            self.events.append("relock wait")

    def bounded(self, cmd):
        if cmd[0] == "open":
            self.events.append("front " + cmd[-1])
        return ("com.example.Front", None) if cmd[0] == "osascript" else ("", None)

    def run_with(self, *outcomes, argv=()):
        """Run main() with one `ocu js` outcome per read; the last one repeats."""
        turns = list(outcomes)

        def ocu(cmd, **_):
            self.starts.append(self.now[0])
            self.events.append("read")
            self.now[0] += self.read_takes
            return turns.pop(0) if len(turns) > 1 else turns[0]
        with mock.patch.object(fl.subprocess, "run", side_effect=ocu):
            return run_main(argv)

    def test_an_unobserved_unlock_is_repeated_once_after_waking_with_no_wait(self):
        code, result = self.run_with(self.UNOBSERVED, self.OK)
        self.assertEqual((code, result["rows"], len(self.starts)), (0, [fl.row_text(LIST_ROW)], 2))
        self.assertEqual(self.wake.call_args_list, [mock.call(force=False), mock.call(force=True)])
        self.assertNotIn("relock wait", self.events)

    def test_a_second_unobserved_unlock_is_the_error(self):
        code, result = self.run_with(self.UNOBSERVED)
        self.assertEqual((code, len(self.starts)), (3, 2))
        self.assertIn(fl.UNOBSERVED, result["message"])

    def test_each_poll_read_repeats_its_own_unobserved_unlock(self):
        fl.find_my_running.return_value = False
        paused = subprocess.CompletedProcess(["ocu"], 0, ocu_output([self.PAUSED_ROW]), "")
        code, result = self.run_with(paused, self.UNOBSERVED, paused, self.UNOBSERVED, self.OK, argv=["--device", "Phone A"])
        self.assertEqual((code, result["fresh"], len(self.starts)), (0, True, 5))

    def test_a_refused_read_is_repeated_once(self):
        for refusal in (self.HELD, self.CLOSING, self.PEER):
            with self.subTest(refusal.stdout):
                self.starts.clear()
                code, result = self.run_with(refusal, self.OK)
                self.assertEqual((code, result["rows"], len(self.starts)), (0, [fl.row_text(LIST_ROW)], 2))
                self.wake.assert_called_with(force=True)

    def test_a_second_refusal_is_the_error(self):
        code, result = self.run_with(self.HELD, self.CLOSING)
        self.assertEqual((code, len(self.starts)), (3, 2))
        self.assertIn("is unavailable. Enable", result["message"])

    def test_an_unobserved_unlock_after_a_refusal_keeps_its_own_repeat_and_is_then_the_error(self):
        code, result = self.run_with(self.HELD, self.UNOBSERVED)
        self.assertEqual((code, len(self.starts)), (3, 3))
        self.assertIn(fl.UNOBSERVED, result["message"])

    def test_a_refusal_is_seen_beside_text_on_stderr(self):
        code, _ = self.run_with(refused("Locked Use belongs to another connection.", stderr="(node:1) Warning: something\n"), self.OK)
        self.assertEqual((code, len(self.starts)), (0, 2))

    def test_a_read_the_lock_cut_off_is_repeated_whatever_the_error_says(self):
        self.status.side_effect = [self.OPEN] + [self.LOCKED] * 5
        code, result = self.run_with(self.NO_WINDOW, self.OK)
        self.assertEqual((code, len(self.starts), result["locked_session"]), (0, 2, True))

    def test_a_refusal_after_an_unobserved_unlock_keeps_both_errors_and_ends_the_run(self):
        code, result = self.run_with(self.UNOBSERVED, self.CLOSING)
        self.assertEqual((code, len(self.starts)), (3, 2))
        self.assertIn(fl.UNOBSERVED, result["message"])
        self.assertIn("is unavailable", result["message"])

    def test_the_wait_outlasts_a_silent_or_doubtful_status(self):
        for failure in (self.NO_WINDOW, self.HELD):
            for doubtful in (None, ("unlocked", False, "no permission")):
                with self.subTest(failure=failure.stdout, status=doubtful):
                    self.starts.clear()
                    self.status.side_effect = [self.OPEN, doubtful, self.LOCKED, self.LOCKED]
                    code, _ = self.run_with(failure, self.OK)
                    self.assertEqual((code, len(self.starts)), (0, 2))

    def test_another_failure_on_an_open_mac_is_not_repeated(self):
        self.state = self.OPEN
        code, result = self.run_with(self.NO_WINDOW)
        self.assertEqual((code, len(self.starts)), (3, 1))
        self.assertIn("cgWindowNotFound", result["message"])
        self.assertLessEqual(self.now[0], fl.UNNAMED_WAIT_S)
        self.wake.assert_not_called()

    def test_nothing_is_repeated_where_locked_use_is_not_available(self):
        self.status.side_effect = [self.OPEN] + [("locked", False, None)] * 5
        code, _ = self.run_with(self.HELD)
        self.assertEqual((code, len(self.starts)), (3, 1))

    def test_locked_use_unavailable_at_the_start_ends_the_run_even_when_the_status_then_goes_silent(self):
        self.status.side_effect = [("locked", False, "client not approved")] + [None] * 5
        code, result = self.run_with(self.OK)
        self.assertEqual((code, self.starts, self.now[0]), (3, [], 0))
        self.assertIn("client not approved", result["message"])

    def test_the_wait_ends_when_the_mac_reads_locked(self):
        self.status.side_effect = [self.OPEN, self.OPEN, None, self.LOCKED, self.LOCKED]
        self.run_with(self.HELD, self.OK)
        self.assertEqual(self.starts, [0, 2 * fl.RELOCK_POLL_S + fl.RELOCK_SETTLE_S])

    def test_a_mac_that_does_not_lock_within_the_wait_gets_no_second_read(self):
        for state in (self.OPEN, None):
            with self.subTest(state=state):
                self.now[0], self.state = 0.0, state
                self.starts.clear()
                code, result = self.run_with(self.HELD, self.OK)
                self.assertEqual((code, len(self.starts)), (3, 1))
                self.assertIn("another connection", result["message"])
                self.assertLessEqual(self.now[0], fl.RELOCK_WAIT_S)
                self.assertGreaterEqual(self.now[0], fl.RELOCK_WAIT_S - fl.RELOCK_POLL_S)

    def test_a_refusal_late_in_the_poll_returns_focus_before_the_wait_and_polls_anew(self):
        fl.find_my_running.return_value = False
        self.read_takes = 1
        paused = subprocess.CompletedProcess(["ocu"], 0, ocu_output([self.PAUSED_ROW]), "")
        code, result = self.run_with(*[paused] * 9, self.CLOSING, paused, argv=["--device", "Phone A"])
        self.assertEqual((code, result["cold_start"], result["fresh"], result["focus_restored"]), (0, True, False, True))
        wait = self.events.index("relock wait")
        self.assertEqual(self.events[wait - 1], "front com.example.Front")
        first, second = self.starts[:10], self.starts[10:]
        self.assertLess(first[-1] - first[0], fl.FRESH_CAP_S)
        self.assertGreater(len(second), 1)
        self.assertLess(second[-1] - second[0], fl.FRESH_CAP_S)


@unittest.skipUnless(shutil.which("node"), "node not installed")
class WholeRead(unittest.TestCase):
    """main() over the real read_rows.mjs, run in node: each getAXState answers with the next state, or fails with an exception's text."""
    PHONE = "13 텍스트 Description: Phone A, 발견된 위치 없음 ID: ListEntityRow-ListEntityRow"
    WATCH = "15 텍스트 Description: Watch B, 6.3km, 집 · 지금 ID: ListEntityRow-ListEntityRow"
    LATER = WATCH.replace("지금", "1분 전")
    WHOLE = PHONE + "\n" + WATCH
    BOTH = [fl.row_text(PHONE), fl.row_text(WATCH)]

    def setUp(self):
        self.now, self.opens = [0.0], []
        mock.patch.object(fl.time, "monotonic", side_effect=lambda: self.now[0]).start()
        mock.patch.object(fl.time, "sleep", side_effect=lambda s: self.now.__setitem__(0, self.now[0] + s)).start()
        mock.patch.object(fl, "wake_display").start()
        self.status = mock.patch.object(fl, "locked_use_status", return_value=("unlocked", True, None)).start()
        mock.patch.object(fl, "run_bounded", side_effect=lambda cmd: ("com.example.Front", None) if cmd[0] == "osascript" else ("", None)).start()
        isolate(self)

    def read(self, *states, argv=("--device", "Phone A"), locks=0):
        """The states go on from one `ocu js` run to the next, and the last one repeats. The Mac locks during the read numbered locks of the first run."""
        states, real = list(states), subprocess.run

        def ocu(cmd, **_):
            prelude = (
                ioreg_says("reads >= %d" % locks if locks and not self.opens else "false") +
                "const states = " + json.dumps([{"error": str(s)} if isinstance(s, Exception) else {"text": s} for s in states]) + ";\n"
                "let reads = 0;\n"
                "globalThis.nodeRepl = { write: s => process.stdout.write(s) };\n"
                "globalThis.cua = { getApp: async () => ({ getAXState: async () => {\n"
                "  const s = states[Math.min(reads++, states.length - 1)];\n"
                "  if (s.error) { console.log('Error: ' + s.error); process.exitCode = 1; throw new Error(s.error); }\n"
                "  return s.text; } }) };\n"
                "process.on('exit', () => process.stderr.write('READS ' + reads + ';'));\n"
            )
            done = real(["node", "--input-type=module", "-e", prelude + fl.READ.read_text()], capture_output=True, text=True, timeout=30)
            del states[:min(int(re.search(r"READS (\d+);", done.stderr)[1]), len(states) - 1)]
            self.opens.append(self.now[0])
            return subprocess.CompletedProcess(cmd, done.returncode, done.stdout, "")
        with mock.patch.object(fl.subprocess, "run", side_effect=ocu):
            return run_main(argv)

    def test_a_list_cut_short_is_not_given_as_the_whole_one(self):
        for cut in (self.PHONE, self.WATCH, "", self.PHONE + "\n15 텍스트 ID: ListEntityRow-ListEntityRow"):
            with self.subTest(cut=cut):
                code, result = self.read(cut, self.WHOLE)
                self.assertEqual((code, result["rows"]), (0, self.BOTH))

    def test_a_list_cut_short_with_the_session_gone_is_an_error_without_rows(self):
        for after in (["", ""], [ValueError("Apple event error -10005: cgWindowNotFound")], [ValueError("Locked Use is unavailable.")]):
            with self.subTest(after=after):
                code, result = self.read(self.PHONE, *after)
                self.assertEqual((code, result["status"], result["rows"]), (3, "error", []))

    def test_a_cut_read_is_made_again_once_the_mac_reads_locked(self):
        self.status.side_effect = [("unlocked", True, None)] + [("locked", True, None)] * 5
        code, result = self.read(self.PHONE, "", "", self.WHOLE)
        self.assertEqual((code, result["rows"], len(self.opens)), (0, self.BOTH, 2))

    def test_a_mac_that_locked_is_not_read_again_until_the_wait_for_the_lock_is_over(self):
        """At any read, the last included: a list then still filling, or one that agrees only because the lock cut it."""
        fl.find_my_running.return_value = False
        for states in ([self.PHONE], ["", self.PHONE, ""], ["", self.PHONE, self.PHONE]):
            with self.subTest(states=states):
                self.opens.clear()
                self.status.side_effect = [("unlocked", True, None)] + [("locked", True, None)] * 5
                code, result = self.read(*states, self.WHOLE, argv=("--device", "Watch B"), locks=len(states))
                self.assertEqual((code, result["rows"], result["locked_session"]), (0, self.BOTH, True))
                self.assertGreaterEqual(self.opens[1] - self.opens[0], fl.RELOCK_SETTLE_S)

    def test_a_list_without_rows_is_an_error(self):
        code, result = self.read("")
        self.assertEqual((code, result["rows"]), (3, []))
        self.assertIn("empty or differed", result["message"])

    def test_a_row_that_moves_on_between_reads_is_read_once_it_stands(self):
        code, result = self.read(self.WHOLE, self.PHONE + "\n" + self.LATER.replace("15 ", "16 "), self.PHONE + "\n" + self.LATER)
        self.assertEqual((code, result["rows"]), (0, [fl.row_text(self.PHONE), fl.row_text(self.LATER)]))

    def test_two_equal_reads_with_another_between_them_do_not_agree(self):
        code, result = self.read(self.PHONE, self.WHOLE, self.PHONE)
        self.assertEqual((code, result["rows"]), (3, []))

    def test_a_row_is_kept_whatever_characters_its_text_holds(self):
        odd = self.WATCH.replace("집", "집\r동")
        code, result = self.read(self.PHONE + "\n" + odd)
        self.assertEqual((code, result["rows"]), (0, [fl.row_text(self.PHONE), fl.row_text(odd)]))

    def test_the_line_about_the_focused_element_is_no_row(self):
        focused = "\n\nThe focused UI element is %d" + self.PHONE[2:] + "."
        code, result = self.read(*(self.WHOLE + focused % index for index in (13, 14, 15)))
        self.assertEqual((code, result["rows"]), (0, self.BOTH))

    def test_a_cold_start_polls_on_while_the_list_is_empty_or_changing(self):
        fl.find_my_running.return_value = False
        live = self.WATCH.replace("Watch B", "Phone A")
        code, result = self.read("", "", "", self.PHONE, self.WATCH, self.LATER, live, argv=("--device", "Phone A"))
        self.assertEqual((code, result["fresh"], result["rows"], len(self.opens)), (0, True, [fl.row_text(live)], 3))

    def test_a_poll_that_fails_leaves_no_freshness_from_the_one_before(self):
        fl.find_my_running.return_value = False
        code, result = self.read(self.WHOLE, self.WHOLE, ValueError("noWindowsAvailable"))
        self.assertEqual((code, result["rows"], result["fresh"]), (3, [], None))

    def test_a_cold_start_whose_list_never_settles_is_an_error_with_focus_given_back(self):
        fl.find_my_running.return_value = False
        code, result = self.read("")
        self.assertEqual((code, result["rows"], result["fresh"], result["focus_restored"]), (3, [], None, True))
        self.assertTrue(all(at < fl.FRESH_CAP_S for at in self.opens), self.opens)


class Lifecycle(unittest.TestCase):
    def setUp(self):
        mock.patch.object(fl, "locked_use_status", return_value=("unlocked", True, None)).start()
        mock.patch.object(fl.time, "sleep").start()

    def test_a_cold_start_waits_for_find_my_to_update_then_quits(self):
        isolate(self, running=False)
        mock.patch.object(fl, "run_bounded", side_effect=lambda cmd: ("com.example.Front", None) if cmd[0] == "osascript" else ("", None)).start()
        with mock.patch.object(fl, "ocu_js", return_value=ocu_output([LIST_ROW])):
            code, result = run_main()
        self.assertEqual((code, result["cold_start"], result["refreshed"], result["quit"]), (0, True, True, True))
        fl.time.sleep.assert_any_call(fl.REFRESH_WAIT_S)
        self.quit.assert_called_once()

    def test_a_running_find_my_is_read_without_waiting_and_quit(self):
        isolate(self, running=True)
        with mock.patch.object(fl, "ocu_js", return_value=ocu_output([LIST_ROW])):
            code, result = run_main()
        self.assertEqual((code, result["cold_start"], result["refreshed"], result["quit"]), (0, False, False, True))
        self.quit.assert_called_once()

    def test_find_my_is_quit_when_the_read_fails(self):
        isolate(self)
        with mock.patch.object(fl, "ocu_js", side_effect=fl.OcuError("boom")):
            code, result = run_main()
        self.assertEqual((code, result["quit"]), (3, True))
        self.quit.assert_called_once()

    def test_a_held_lock_is_waited_on_then_reported(self):
        isolate(self)
        with open(fl.LOCK_PATH, "w") as held:
            held.write("4242")
            held.flush()
            fl.fcntl.flock(held.fileno(), fl.fcntl.LOCK_EX)
            mock.patch.object(fl, "LOCK_WAIT_S", 0).start()
            with mock.patch.object(fl, "ocu_js") as ocu:
                code, result = run_main()
        ocu.assert_not_called()
        self.quit.assert_not_called()
        self.assertEqual(code, 3)
        self.assertIn("pid 4242", result["message"])

    def test_a_dead_holders_lock_is_taken(self):
        isolate(self)
        fl.LOCK_PATH.write_text("999999")
        with mock.patch.object(fl, "ocu_js", return_value=ocu_output([])):
            code, result = run_main()
        self.assertEqual((code, result["lock_waited_s"]), (0, 0))
        self.assertEqual(fl.LOCK_PATH.read_text(), "")

    def test_the_display_is_woken_after_the_wait_for_the_lock(self):
        isolate(self)
        order = []
        mock.patch.object(fl, "locked_use_status", side_effect=lambda: order.append("status") or ("locked", True, None)).start()
        mock.patch.object(fl, "wake_display", side_effect=lambda **_: order.append("wake")).start()
        entered = fl.Lifecycle.__enter__
        mock.patch.object(fl.Lifecycle, "__enter__", lambda self: order.append("lock") or entered(self)).start()
        with mock.patch.object(fl, "ocu_js", return_value=ocu_output([])):
            run_main()
        self.assertEqual(order, ["lock", "status", "wake"])

    def test_two_runs_take_turns(self):
        isolate(self)
        mock.patch.object(fl.time, "sleep", new=REAL_SLEEP).start()
        inside, overlaps = [0], []
        guard = threading.Lock()

        def slow_read(_args):
            with guard:
                inside[0] += 1
                overlaps.append(inside[0])
            REAL_SLEEP(0.3)
            with guard:
                inside[0] -= 1
            return ocu_output([])
        mock.patch.object(fl, "ocu_js", side_effect=slow_read).start()
        results = []

        def one():
            result = {}
            with fl.Lifecycle(result):
                fl.read_rows()
            results.append(result)
        threads = [threading.Thread(target=one) for _ in range(2)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(max(overlaps), 1)
        self.assertEqual(len(results), 2)


class Freshness(unittest.TestCase):
    PAUSED = "Phone A, 6.3km, 집 · 일시 정지됨"
    NONE = "Phone A, 발견된 위치 없음"
    LIVE = "Phone A, 6.3km, 집 · 지금"
    OTHER = "Phone AB, 1km, 회사 · 지금"

    def setUp(self):
        mock.patch.object(fl, "locked_use_status", return_value=("unlocked", True, None)).start()
        mock.patch.object(fl.time, "sleep").start()
        mock.patch.object(fl, "run_bounded", side_effect=lambda cmd: ("com.example.Front", None) if cmd[0] == "osascript" else ("", None)).start()
        isolate(self, running=False)

    def test_a_row_with_a_location_is_fresh(self):
        self.assertTrue(fl.is_fresh([self.OTHER, self.LIVE], "Phone A"))

    def test_a_paused_or_missing_row_is_not_fresh(self):
        self.assertFalse(fl.is_fresh([self.PAUSED], "Phone A"))
        self.assertFalse(fl.is_fresh([self.NONE], "Phone A"))
        self.assertFalse(fl.is_fresh([self.OTHER], "Phone A"))

    def rows_in_turn(self, *batches):
        return mock.patch.object(fl, "read_rows", side_effect=list(batches))

    def test_a_cold_start_polls_until_the_device_row_is_fresh(self):
        with self.rows_in_turn([self.PAUSED], [self.PAUSED], [self.LIVE]) as read:
            code, result = run_main(["--device", "Phone A"])
        self.assertEqual((code, result["fresh"], result["rows"], read.call_count), (0, True, [self.LIVE], 3))
        fl.time.sleep.assert_called_with(fl.FRESH_POLL_S)
        self.quit.assert_called_once()

    def test_no_read_starts_past_the_cap_even_when_reads_are_slow(self):
        now = [0.0]
        starts = []
        mock.patch.object(fl.time, "monotonic", side_effect=lambda: now[0]).start()
        fl.time.sleep.side_effect = lambda s: now.__setitem__(0, now[0] + s)

        def slow_read():
            starts.append(now[0])
            now[0] += 13
            return [self.PAUSED]
        with mock.patch.object(fl, "read_rows", side_effect=slow_read):
            code, result = run_main(["--device", "Phone A"])
        self.assertEqual((code, result["status"], result["fresh"], result["rows"]), (0, "ok", False, [self.PAUSED]))
        self.assertTrue(all(start < fl.FRESH_CAP_S for start in starts), starts)
        self.assertEqual(starts, [0, 15])

    def test_without_a_device_the_wait_is_fixed_and_fresh_is_unknown(self):
        with self.rows_in_turn([self.PAUSED]) as read:
            _, result = run_main()
        self.assertEqual((result["fresh"], read.call_count), (None, 1))
        fl.time.sleep.assert_any_call(fl.REFRESH_WAIT_S)

    def test_a_warm_read_reports_freshness_without_polling(self):
        fl.find_my_running.return_value = True
        with self.rows_in_turn([self.PAUSED]) as read:
            _, result = run_main(["--device", "Phone A"])
        self.assertEqual((result["fresh"], result["refreshed"], read.call_count), (False, False, 1))


@unittest.skipUnless(shutil.which("node"), "node not installed")
class Extractor(unittest.TestCase):
    def run_js(self, state):
        prelude = (
            ioreg_says("false") +
            "const out = [];\n"
            "globalThis.nodeRepl = { write: s => out.push(s) };\n"
            "globalThis.cua = { getApp: async () => ({ getAXState: async () => " + state + " }) };\n"
            "process.on('beforeExit', () => console.log(JSON.stringify(out)));\n"
        )
        proc = subprocess.run(["node", "--input-type=module", "-e", prelude + fl.READ.read_text()], capture_output=True, text=True, timeout=30)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        return json.loads(proc.stdout)

    def test_extractor_keeps_list_rows_from_text_state(self):
        out = self.run_js(json.dumps(LIST_ROW + "\n" + MAP_PIN))
        self.assertEqual(out, ["\n" + fl.MARKER + json.dumps([LIST_ROW.strip()], ensure_ascii=False, separators=(",", ":")) + "\n"])

    def test_extractor_reports_a_non_text_state(self):
        out = self.run_js("({ text: 'x' })")
        self.assertIn('"error":"getAXState returned object, not text"', out[0])


if __name__ == "__main__":
    unittest.main()
