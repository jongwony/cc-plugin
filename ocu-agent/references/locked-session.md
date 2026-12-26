# Working a locked or dark Mac

Read by the session that is about to read or drive a window — an ocu call, a raw Accessibility read, an app plugin's AX helper, or a delegation to `ocu-operator` — when `ocu locked-use status --json` reads `session.state` locked, and after such an act failed. `ocu-operator` has no shell and cannot read this file: every step here is the delegating session's.

## The two states

- `caffeinate -u` turns the display on. The lock opens through an ocu call under Locked Use.
- Lock readers: `ocu locked-use status --json` (`session.state`), answered through ocu's shared app agent and so silent while that agent is stuck, or `CGSSessionScreenIsLocked` in `ioreg -n Root -d1`, a key present only while locked. `IOConsoleLocked` reads `No` on a locked Mac.

## Before the act

- A script whose own skill says it opens the lock → run it as that skill says, without the steps below.
- Locked, `available` true → start `caffeinate -u -t <seconds>` detached, sized to the run and 120 at least, unless `pgrep -f 'caffeinate -u'` finds one (only a `-u` caffeinate keeps the display on); wait 2 s; then make the ocu call or the delegation. Before an MCP tool call or a delegation, make an `ocu js --timeout <ms>` call that only runs `app.query` on a running app, bound with `initialState: false`, and wait until the lock reads locked again: an MCP tool call that stalls is aborted only at the harness's 1800 s idle limit.
- Locked, `available` false → make no such act; report the cause. Enabling Locked Use (`ocu locked-use enable`) is the user's act.
- An act through a reader other than ocu falls, from its start to its end, inside an ocu run that holds the session open: beside an `ocu js` run in the background that keeps querying an app until the act is done, its `--timeout` sized to the act, or, for a short act, right after an MCP tool call on an app. Read the lock right before the act.

## What the lock closes

- Window content, to Accessibility readers other than Locked Use. A process calling `AXUIElement` directly gets each window back as the application element with only the menu bar beneath it, and a helper built on that can return stale rows.
- While an ocu run holds the session open, raw AX and the helpers that do not call ocu read normally. The session is that run's alone: until the lock reads locked again, another ocu client, a script that calls ocu included, fails with "Locked Use belongs to another connection".

## Failures

- **"Locked Use could not observe a protected GUI session becoming unlocked"** means Locked Use did not see the session open. A dark display causes it, and so does a call made in the second the display comes on: wake the display again as above and retry once.
- The same failure on the retry, or a refusal (the next entry) that lasts, is the finding. Report it with the lock state, the last `Display is turned` line of `pmset -g log`, the power source and the lid state: it has also occurred with the display reported on, and on battery with the lid closed `caffeinate -u` did not light the display; on AC power with the lid closed it did.
- **Any other Locked Use error** — "is unavailable. Enable and validate it…" while the status reads `available` true, "stopped. Unlock the Mac normally…", "lease is no longer active", "belongs to another connection" — is a refusal of this run. It does not say why, and the unlock it may ask for is not always needed. An earlier run may still be letting go, or another session's run may be going on: wait until the lock reads locked and a few seconds more, and retry once. Refused again → hand the unlock to the user with the error. An earlier run cut short (by input, a changed display, a display gone dark as the Mac locked, an unlock that failed) keeps later runs refused until a person has unlocked the Mac and an ocu call on an app is made before it locks again, so make that call as soon as the lock reads unlocked. (1.1.5's source.)
- **`native MCP initialize timed out after 30000 ms`** on every ocu call, a trivial one included, follows an ocu call that did not return: the shared app agent (`OpenComputerUse __open-computer-use-app-agent`) still holds that request. `sample <agent pid> 3` names the frame it waits in. Once the old agent ends, the next call starts a new one that answers `initialize`; the agent serves every session's ocu on the Mac, so ending it is asked of the user first.
- A frame through `TCCDatabase.authorization` down to `__guarded_open_np` waits on opening `/Library/Application Support/com.apple.TCC/TCC.db`, and a new agent reaches the same frame on its first query: ending the agent does not clear it. Confirm it from the shell — `perl -e 'alarm 10; open(F, "<", "/Library/Application Support/com.apple.TCC/TCC.db"); print "$!\n"'` printing `Interrupted system call` after about 5 s, where the open otherwise returns at once.
- A system dialog left waiting for an answer holds that open. Find it in the on-screen window list (`CGWindowListCopyWindowInfo`): windows owned by `UserNotificationCenter` or `coreautha`, and the process start time of their owner. Read the list rather than take a screenshot, which raised another consent dialog for the capturing app. Answering a consent or password dialog is the user's act: hand each one over with its owner and the request its text names. Once they are answered, the open returns at once and the next ocu call answers, with no agent to end. (Measured once: open-computer-use 1.1.3, macOS 27.0.1, host.)

## How long it stays open

- A run ends as its client disconnects (an `ocu js` run, at the end of its script), and at the latest 30 s after its last call on an app or 300 s after it opened. The `list_apps` tool and `cua.listApps()` are no such call: they neither open the lock nor keep it open. Locked Use then locks the Mac again, within 5 s in the shell runs measured; the lock readers show when it has. Add no relock step. (open-computer-use 1.1.5: its source, and the lock times of shell runs on the host, macOS 27.)
- While it is open, ocu's shield covers every display, and a system-wide key or mouse event, a program's as much as a person's, ends the run, locks the Mac, and has Locked Use refuse later runs, as §Failures says (1.1.5's source; not measured).
- So an act that sends such an event, or that needs the session open where no ocu run can hold it open, is not done through Locked Use: hand the unlock to the user, and say why Locked Use does not reach it.
