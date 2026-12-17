---
name: skydive
description: >
  Hand a GUI task in a guest Mac (VM) to Skydive, the ChatGPT desktop app's Mac
  control feature, as an agent is called: turn it on, give it the request,
  follow it by screenshots, compare the start and the end, turn it off. Use for
  a GUI task in a guest that spans apps or reads a picture or a canvas, and when
  the user names Skydive ("Skydive로", "스카이다이브"): to give it a task, set it
  up, steer or stop it, or ask why it paused or is missing.
---

# skydive

- OpenAI documents no way for another program to use Skydive (checked 2026-12-16); this skill drives its window through ocu, so an app update can break it. Asked whether that is supported, say no, with the date; asked whether a supported way has appeared, make the recheck in `references/recheck.md` and answer from it.
- Where a task paused or ended on usage, tell the user what `references/usage-and-privacy.md` §Usage and credits says. The same file answers questions on steering, cost and privacy.
- Not set up yet, or a button, permission or command is missing → `references/setup.md`.

## Place

- A guest VM only: Skydive is handed its whole screen, pointer and front, and the user keeps their own. Make no other ocu, Accessibility or Chrome act in the guest during a task. Where no skill here manages a guest, or the task needs what only the user's Mac has, say so.
- Skydive streams the guest's whole desktop as live video: close what the task does not need first. Work or customer data goes on that screen only where the user named that task for Skydive; tell them first what §Privacy of that file says.
- Where a file, a command, an API or an app's own tool reaches the same result, say so, and use that unless the user asked for Skydive.

## Commands

`"${CLAUDE_PLUGIN_ROOT}/scripts/skydive" <command>`, with a Bash timeout of 300000 ms, prints one JSON object. It reads only the bar's text field and which app is in front. Whether Skydive took a text, and whether a task runs, asks something or has ended, Claude sees in a screenshot of the whole screen; once Skydive is on, one without the bar in it says nothing about the task.

The skill that manages the guest supplies the screenshot and two commands: `--ocu <command>`, on every call, runs ocu JavaScript from stdin in the guest, for up to 120 s; `--return <command>` presses Return once through the VM's window, from outside: Skydive took no key that software in the guest made.

Where a command answers `not_ready`, `unavailable` or `quit_unconfirmed`, or such a screenshot lacks the bar, try once more before going by it; after `not_ready`, go by its `reason`, with `open` first. From `open`, `fill` and `submit`, `not_ready` and `unavailable` mean that this call sent nothing: where the second try fails too, report it.

## Running a task

1. **Write the request** as one line of under 1000 characters: what stays unchanged and where to stop, the app and document, a checkable end state, saving included where the result is to be kept, and, last, to ask on screen whether anything is left, in words no earlier request used: that question is how the end shows. It holds no password, token or code, and ends before a step that sends, buys, publishes or deletes, which stays the user's.
2. **Turn Skydive on**: bring the guest up, take a screenshot, run `open` and capture the start: the screenshot and, where Claude can read it, the content the task will change. Where the guest is at other work, or Skydive at a task or a prompt that is not Claude's, before `open` or after it, go no further: leave it as it is and ask the user.
3. **`fill --text-file -`** with the request on stdin. `draft_present`: the bar holds another text. Where Claude put it there, `--over <file>`, the file holding that text, replaces it; otherwise leave it and ask the user.
4. **Look, then Return**: take a screenshot right before every Return, and go on only where the bar is in it and no approval and no prompt to continue past the allowance stands, since Return accepts the allowance prompt and may accept an approval, and, with an answer, only while its question is still open. `submit --text-file - --return <command>` then presses Return once, and only with Skydive in front holding exactly that text.
   - `pressed` says only that the command ran; `return_failed`, that it reported an error. A new screenshot shows where the Return went, with `draft` and the app `front` names where they were read. Do not fill the text again: where the bar still holds it, run `open` and repeat this step once. `draft_differs` then can mean that the first Return went in late, which a screenshot shows.
5. **Follow by screenshots**, the first within seconds, further apart on a long task. A label under the bar, a larger one over the document, or the Stop square in the bar shows what Skydive is doing or asking. A question can stay on screen after it was answered, or from an earlier request, and then says nothing.
   - This request's own closing question → step 7. Without it, a screen that stays as it is with no Stop square shows an end only well after the start: a task can run for seconds before anything shows.
   - Still no screenshot with the bar in it → `open`, which brings back a minimized bar, and one more screenshot, then step 6.
   - A question the request settles: `open`, then steps 3 and 4 with the answer; Skydive keeps the context. Any other goes to the user.
   - An approval, and a prompt to continue past the allowance, are the user's. Where the user has to answer on the guest's screen, show it to them. A review request stands only a few seconds and can pass between two screenshots: tell the user of one that shows.
6. **To end a task early, `quit`.** Still neither `quit` nor `already_quit` → capture the end and shut the guest down, as step 8 says.
7. **Capture the end** as the start was captured, and compare it with the start and the requested end state; a task may have ended partway. Read a document over 1000 characters with `get_app_state` and `text_limit` `"max"`. Report what changed, the end state checked against and what went unread. Where the result departs from the request, ask whether the user changed it: what they tell Skydive does not reach Claude.
8. **Turn it off**: `quit` at every end, a failed one included; not confirmed, as in step 6. A Skydive left to the user, or with a text of theirs in the bar, stays on, its guest up. Otherwise, with nothing more asked, shut the guest down as the skill that manages it says, once its result is saved. Where other work goes on in the guest, it stays up; a Skydive that did not quit is then the user's to end at once: **Stop** in the bar, then **Quit** on its Dock icon.
