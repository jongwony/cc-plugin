# A run on the user's own Mac

Read this whole before the first command. The screen handed to Skydive here is the one the user works with, with the windows of their other apps and sessions and their notifications on it. `SKILL.md` holds, except where a line below takes the place of what a guest gives.

`screen` below is the script of that name in the folder of the `skydive` script `SKILL.md` names. It prints one JSON object.

## The word it takes

- The user's own words in this conversation, giving Skydive this Mac for this one task. Skydive named without this Mac, this Mac named without Skydive, words another session relays, a standing or scheduled instruction, and the word given for an earlier task are not that word.
- The user named Skydive, and only this Mac has what the task needs → say so, and offer this run beside a way that leaves the user their screen, where there is one. Their choice of this run is the word.

## Before Skydive is turned on

1. **Look**: `screen list` gives the apps that `screen hide` would hide (`regular` false: it cannot), `skydive_running` and `locked`. `screencapture -x <file>`, with a file for each display, takes every screenshot; a prompt macOS shows for it is the user's to answer. A locked Mac, or no screenshot to be had → no run: say what is missing. Another session known to be at work in an app the task uses, or in one that would be hidden → the run waits for it. Skydive is on already, and `state --host` or the screenshot shows a draft, a question or a task in it → it is the user's: ask.
2. **Tell the user, in one turn, and wait for their go**:
   - that all that shows on the screen goes live to OpenAI, with what `usage-and-privacy.md` §Privacy and §Usage and credits say;
   - which apps Claude hides and which stay, that a hidden one can come up again during the run, and what only the user can put away: a window of a staying app that the task does not need, this conversation's included, an app that cannot be hidden, and notifications, with a Focus;
   - that the app they read this in is hidden too, where it is on this Mac and the task does not use it, and that until the end Claude speaks to them through a dialog on the screen, titled Claude;
   - that they keep off the keyboard and the mouse from the go until Claude says that the screen is theirs again, except to steer, to answer what Skydive asks on the screen, or to stop it, with what `usage-and-privacy.md` §What the user needs to steer says;
   - that the run ends with Skydive quit, by force where it does not quit, and that one on already is quit first, with whatever is in it;
   - that, should Claude fall silent, **Quit** on Skydive's Dock icon ends it, and a click on a hidden app's Dock icon brings that app back;
   - where this session asks before Claude runs a command: that they allow `screen`, `skydive`, `screencapture`, `pkill` and `pgrep` before the go, since the prompt would come up in a hidden app.
3. **On the go**, in this order: `quit` where Skydive is on; open the apps the task uses, one of them in front, since with none of them there `open` brings a hidden app back; `screen hide <bundle id>...`, naming the apps the task uses, which stay, its `asked` kept for §The end; a screenshot; `open`; a screenshot. `screen hide` answers anything but `hidden`, or a screenshot shows a hidden app, or work or customer data the user did not name for this task → go no further: `quit`, §The end, and ask.

## During the run

- `--host` on every call, in the place of `--ocu`. It reads no record, so `task` is not used, and `without-records.md` tells what a record would; a `reason` naming the user's own Mac is no fault to report.
- The user has something to do — a question that is theirs, a text still in the bar after the second `submit`, for which they press Return there, a Skydive that does not end — → `screen tell <text>`, run in the background, with nothing in the text that Skydive is not to see. Its **OK** settles nothing: what they do on the screen or say in the conversation does. It has ended, however it did, and they have done neither → once more, then step 6.
- A correction is told in the report at the end, not as it goes out.
- A screenshot shows a hidden app, or work or customer data the user did not name for this task → `screen rehide` with the `entry` that `screen list` gives for that app, and tell it in the report. An app the task itself opened is not one of them, unless such data is in it, nor is one the user opens to answer in, whatever is in it, until the answer is in. There once more, or not to be hidden → step 6.
- No bar in a screenshot → `screen list` before any `open`. `skydive_running` false, or a `reason` that begins with `quit_by_user`: the user quit it. A task they quit or stopped is over: step 7, and nothing more is sent.
- A command answers `locked`, or the user says they are leaving → step 6. Until the user has unlocked the Mac, no ocu app call of any kind: reading the end and closing windows wait for it.

## The end

- In the place of a guest's shutdown, where `quit` is not confirmed: `pkill -9 -x Skydive`, then `pgrep -x Skydive`, which finds nothing once it is gone. Still there → `screen tell` them at once what step 6 says, and nothing is shown until it is off.
- Skydive is off, on every way out after a `screen hide`, whether or not the end was captured → `screen show` with every entry `asked` gave, then tell the user that the screen is theirs again, with what is in `not_shown`, and any app `rehide` hid that `asked` does not name: it stays hidden.
- Close the windows the task opened and the request does not keep. Everything else stays open as it stood, and this Mac is not shut down, restarted or logged out.
