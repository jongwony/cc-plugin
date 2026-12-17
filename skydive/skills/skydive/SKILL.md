---
name: skydive
description: >
  Hand a GUI task to Skydive, the ChatGPT desktop app's Mac control feature, as
  an agent is called, in a guest VM or on this Mac: turn it on, give it the
  request, follow it by screenshots, compare the start and the end, turn it off.
  Use when the user names Skydive ("Skydive로", "스카이다이브"): to give it a
  task, set it up, steer or stop it, or ask why it paused or is missing.
---

# skydive

Calling Skydive hands it a whole Mac's screen.

- OpenAI documents no way for another program to use Skydive (checked 2026-12-16); this skill drives its window through ocu, so an app update can break it. Asked whether that is supported, say no, with the date, and offer the recheck in `references/recheck.md`.
- Where a task paused or ended on usage, tell the user what `references/usage-and-privacy.md` §Usage and credits says. The same file answers questions on steering, cost and privacy.
- Not set up yet, or a button, permission or command is missing → `references/setup.md`.

## Place

- **A guest VM** is the place for this: its screen can be handed over while the user keeps theirs.
- **This Mac** where the user names it, the task needs an app, file or login it alone has, or no skill here manages a guest. Skydive takes the pointer and the front: start once the user is ready, and make no other ocu, Accessibility or Chrome act during a task.
- On either, Skydive streams the whole desktop as live video: close what the task does not need first, and where the task puts work or customer data on screen, tell the user what §Privacy of that file says.
- Where another tool reaches the same result, say so, and use it unless the user asked for Skydive.

## Commands

`"${CLAUDE_PLUGIN_ROOT}/scripts/skydive" <command>`, with a Bash timeout of 300000 ms, prints one JSON object. It reads only the bar's text field and which app is in front. Whether Skydive took a text, and whether a task runs, asks something or has ended, Claude sees in a screenshot of the whole screen; one without the bar in it says nothing about Skydive. On this Mac `screencapture -x <file>` takes it, with one file for each display.

For a guest, the skill that manages it supplies the screenshot and two commands: `--ocu <command>`, on every call, runs ocu JavaScript from stdin in the guest, for up to 120 s; `--return <command>` presses Return once through the VM's window, from outside: Skydive took no key that software made on its own Mac.

`not_ready` and `unavailable` from `open`, `fill` and `submit` mean that nothing was sent: go by the `reason` and start again from the last `open`, once; then report it.

## Running a task

1. **Write the request** as one line of under 1000 characters: what stays unchanged and where to stop, the app and document, a checkable end state, saving included where the result is to be kept, and, last, to ask on screen whether anything is left: that question is how the end shows. It holds no password, token or code, and ends before a step that sends, buys, publishes or deletes, which stays the user's.
2. **Turn Skydive on**: bring the guest up and run `open`. Capture the start: the screenshot and, where Claude can read it, the content the task will change. Where it shows Skydive at a task or a prompt that is not Claude's, leave it on and ask the user.
3. **`fill --text-file -`** with the request on stdin. `draft_present`: the bar holds another text. Where Claude put it there, `--over '<that text>'` replaces it; otherwise leave it and ask the user.
4. **Look, then Return**: take a screenshot right before it, and go on only where no approval and no prompt to continue past the allowance stands, since Return accepts the allowance prompt and may accept an approval, and, with an answer, only while its question stands.
   - In a guest, `submit --text-file - --return <command>` presses Return once, and only with Skydive in front holding exactly that text. `pressed` says only that the command ran; `return_failed`, that it reported an error. After either, press nothing more: `draft`, the app `front` names and a new screenshot show where the Return went. Where `draft` still holds the text, start again as for `not_ready`.
   - On this Mac a software key is expected to fail too (untried): ask the user to press Return in the bar and, in the same turn, run `state` every few seconds until `draft` no longer holds the text, then step 5. Where the user has not pressed it after some minutes → step 8.
5. **Follow by screenshots**, the first within seconds, further apart on a long task. A label under the bar, a larger one over the document, or the Stop square in the bar shows what Skydive is doing or asking.
   - The closing question → step 7. Without it, a screen that stays as it is with no Stop square shows an end only well after the start: a task can run for seconds before anything shows.
   - No screenshot to be had, or none with the bar in it: `open` and try once more, then step 6.
   - A question the request settles: `open`, then steps 3 and 4 with the answer; Skydive keeps the context. Any other goes to the user.
   - An approval, and a prompt to continue past the allowance, are the user's. Where the user has to answer on the guest's screen, show it to them. A review request stands only a few seconds and can pass between two screenshots: tell the user of one that shows.
6. **To end a task early, `quit`**: it stopped a running task at once, with no dialog. Any answer but `quit` or `already_quit` → run it once more, then capture the end and shut the guest down, or on this Mac tell the user at once to select **Stop** in the bar, then **Quit** on Skydive's Dock icon.
7. **Capture the end** as the start was captured, and compare it with the start and the requested end state; a task may have ended partway. Read a document over 1000 characters with `get_app_state` and `text_limit` `"max"`. Report what changed, the end state checked against and what went unread. Where the result departs from the request, ask whether the user changed it: what they tell Skydive does not reach Claude.
8. **Turn it off**: `quit` at every end, a failed one included; not confirmed, as in step 6. A Skydive left to the user in step 2 or 3 stays on, its guest up. Otherwise, with nothing more asked, shut the guest down as the skill that manages it says, once its result is saved.
