# Working a locked or dark Mac

Read by the session that is about to read or drive a window — an ocu call, a raw Accessibility read, an app plugin's AX helper, or a delegation to `ocu-operator` — when `ocu locked-use status --json` reads `session.state` locked, and after such an act failed. `ocu-operator` has no shell and cannot read this file: every step here is the delegating session's.

## The two states

- `caffeinate -u` turns the display on. The lock opens through an ocu call under Locked Use.
- Lock readers: `ocu locked-use status --json` (`session.state`), answered through ocu's shared app agent and so silent while that agent is stuck, or `CGSSessionScreenIsLocked` in `ioreg -n Root -d1`, a key present only while locked. `IOConsoleLocked` can read `No` on a locked Mac.

## Before the act

- Locked, `available` true, and the act is a script whose own skill says it opens the lock → run it as that skill says.
- Locked, `available` true, any other act → start `caffeinate -u -t <seconds>` detached, sized to the run and 120 at least, unless `pgrep -f 'caffeinate -u'` finds one (only a `-u` caffeinate keeps the display on); wait 4 s, since the wake can make the user's Apple Watch unlock the Mac, and a Locked Use run begun while it does ends in `awaitingManualUnlock` (§Failures); then make the ocu call or the delegation, which needs no Locked Use where the Watch has unlocked the Mac. Before an MCP tool call or a delegation, query a running app (bound with `initialState: false`) through `ocu js --timeout <ms>` and wait until the lock reads locked again, 30 s at most: an MCP tool call that stalls is aborted only at the harness's 1800 s idle limit.
- Locked, `available` false → the act waits (§An act that waits); report the cause. Enabling Locked Use (`ocu locked-use enable`) is the user's act.
- An act through a reader other than ocu falls, from its start to its end, inside an ocu run that holds the session open: beside an `ocu js` run in the background that keeps querying an app until the act is done, its `--timeout` sized to the act, or, for a short act, right after an MCP tool call on an app. Read the lock right before the act.

## What the lock closes

- Window content, to Accessibility readers other than Locked Use. A process calling `AXUIElement` directly gets each window back as the application element with only the menu bar beneath it, and a helper built on that can return stale rows.
- The open session is one ocu run's alone: until the lock reads locked again, another client's call on an app, a script's included, is refused.

## Failures

- A script whose own skill says how to handle its failure → do that.
- **Any Locked Use error** → first see whether `/Library/Application Support/OpenComputerUse/LockedUse/lease-recovery.json` exists while `pgrep -x OCUGuardian` finds nothing. Both → ocu is in its phase `awaitingManualUnlock` and refuses every session's runs on the locked Mac, though the status reads `available` true, and no wait, retry or lit display ends that: the act waits (§An act that waits), untried on the locked Mac while the file is there. Otherwise → the error's own entry below. An action may have taken effect before the error: read its result before doing it again.
- **"Locked Use could not observe a protected GUI session becoming unlocked"** means Locked Use did not see the session open. A dark display causes it, and so does a call made in the second the display comes on: wake the display again as above and retry once.
- The same failure on the retry → the act waits (§An act that waits), and the report carries the lock state, the last `Display is turned` line of `pmset -g log`, the power source and the lid state: it has also occurred with the display reported on, and on battery with the lid closed `caffeinate -u` did not light the display; on AC power with the lid closed it did.
- **Any other Locked Use error**, "is unavailable…" while the status reads `available` true included → wait until the lock reads locked and a few seconds more, 5 minutes at most, then repeat a read once. Refused again → the act waits (§An act that waits).
- **`native MCP initialize timed out after 30000 ms`** on every ocu call, a trivial one included, follows an ocu call that did not return: the shared app agent (`OpenComputerUse __open-computer-use-app-agent`) still holds that request. `sample <agent pid> 3` names the frame it waits in. Once the old agent ends, the next call starts a new one that answers `initialize`; the agent serves every session's ocu on the Mac, so ending it is asked of the user first.
- A frame through `TCCDatabase.authorization` down to `__guarded_open_np` waits on opening `/Library/Application Support/com.apple.TCC/TCC.db`, and a new agent reaches the same frame on its first query: ending the agent does not clear it. Confirm it from the shell — `perl -e 'alarm 10; open(F, "<", "/Library/Application Support/com.apple.TCC/TCC.db"); print "$!\n"'` printing `Interrupted system call` after about 5 s, where the open otherwise returns at once.
- A system dialog left waiting for an answer holds that open. Find it in the on-screen window list (`CGWindowListCopyWindowInfo`): windows owned by `UserNotificationCenter` or `coreautha`, and the process start time of their owner. Read the list rather than take a screenshot, which raised another consent dialog for the capturing app. Answering a consent or password dialog is the user's act: hand each one over with its owner and the request its text names. Once they are answered, the open returns at once and the next ocu call answers, with no agent to end. (Measured once: open-computer-use 1.1.3, macOS 27.0.1, host.)

## An act that waits

- The user is never asked to unlock the Mac, in a reply, a handoff or a push. The session goes on with its other work, tries the act again later and once the user has unlocked the Mac, and names it in its report as unfinished, with the error, where it is still undone.
- The Mac also reads unlocked while an ocu run holds it open, and `OCUGuardian` runs then: the user has unlocked it where a lock reader reads unlocked and `pgrep -x OCUGuardian` finds nothing.
- After a Locked Use error, read an app through ocu then, before the Mac locks again: `awaitingManualUnlock` (§Failures) ends with such a read, whichever session makes it, but the client whose run was cut short into it can stay refused until it makes one itself. (1.1.5; the phase measured, the client from the source.)

## How long it stays open

- A run ends as its client disconnects (an `ocu js` run, at the end of its script), and at the latest 30 s after its last call on an app or 300 s after it opened. The MCP tool `list_apps` and `cua.listApps()` neither open the lock nor keep it open. Locked Use then locks the Mac again; the lock readers show when it has. Add no relock step. (Locked Use 1.1.5; `ocu locked-use status` shows the installed version.)
- While it is open, ocu's shield covers every display, and a system-wide key or mouse event, a program's as much as a person's, ends the run, locks the Mac, and has Locked Use refuse later runs, as §Failures says (1.1.5's source; not measured).
- So an act that sends such an event, or that needs the session open where no ocu run can hold it open, is not done through Locked Use: it waits for the user's own unlock (§An act that waits), and the report says why Locked Use does not reach it.
