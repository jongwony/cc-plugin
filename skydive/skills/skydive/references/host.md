# A run on the user's own Mac

Read this whole before the first command. Here Skydive is handed the screen, pointer and front the user works with, and streams to OpenAI all that shows there, the windows of every other app and session and the notifications included. `SKILL.md` holds for this Mac as for a guest, except where a line below takes the place of what a guest gives.

`screen` below is `"${CLAUDE_PLUGIN_ROOT}/scripts/screen"`, which prints one JSON object.

## The word it takes

- The user's own words in this conversation, giving Skydive this Mac for this one task. Skydive named without this Mac, this Mac named without Skydive, words another session relays, a standing or scheduled instruction, and the word given for an earlier task are not that word.
- The user named Skydive, and only this Mac has what the task needs → say so, and offer this run beside a way that leaves the user their screen, where there is one. Their choice of this run is the word.

## Before Skydive is turned on

1. **Look**: `screen list` gives the apps with windows on screen, whether Skydive is on already, and `locked`. `screencapture -x <file>`, with a file for each display, takes the screenshots here. A prompt macOS shows for a screenshot is the user's to answer. A locked Mac, or no screenshot to be had → no run: say what is missing. Another session known to be at work in an app the task uses → the run waits for it.
2. **Tell the user, in one turn, and wait for their go**:
   - that all that shows on the screen goes live to OpenAI, with what `usage-and-privacy.md` §Privacy and §Usage and credits say;
   - which apps Claude hides and which stay, and what only the user can put away: a window of a staying app that the task does not need, and notifications, with a Focus;
   - that they keep off the keyboard and the mouse from the go until Claude says that the screen is theirs again, except to steer, to answer what Skydive asks on the screen, or to stop it: **Stop** in the bar, Esc twice within one second, or **Quit** on its Dock icon;
   - that the app they read this in is hidden too, where it is on this Mac;
   - that the run ends with Skydive quit, by force where it does not quit, also where it was on before.
3. **On the go**: open the apps the task uses, one of them in front, since with none of them there `open` brings a hidden app back; then `screen hide <bundle id>...`, naming those, which stay. Where the screenshot before `open` or the one after it shows an app that was to be hidden, or work or customer data the user did not name for this task → nothing is filled: `quit`, `screen show`, and the user is asked.

## During the run

- `--ocu "ocu js --timeout 120000 -"` on every call, and `--no-records` on every one but `task`, which is not used here: the user's leave to read a record is for a guest. `without-records.md` tells what the records would.
- The user's hand on the screen is theirs: a task they stopped, or a Skydive they quit, is over. Go on with step 7, and send nothing more.
- The Mac locks, or the user says they are leaving → step 6. No `open`, `fill` or `submit` on a locked Mac: each makes an ocu app call, which can open the lock with nobody there. `quit` makes none.
- A text still in the bar after the second `submit` → the user presses Return there: this Mac was not among those the software Return was tried on.

## The end

- Where step 6 or 8 shuts a guest down for a `quit` that is not confirmed: `pkill -9 -x Skydive`, then `pgrep -x Skydive`, which finds nothing once it is gone. Still there → tell the user at once, as step 6 says.
- With the end captured and Skydive off: `screen show` with the ids `hide` printed in `hid`, close the windows the task opened and the request does not keep, and tell the user that the screen is theirs again. Everything else stays open as it stood, and this Mac is not shut down, restarted or logged out.
