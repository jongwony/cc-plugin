---
name: skydive
description: >
  Hand a GUI task to Skydive, the ChatGPT desktop app's Mac control feature, as
  an agent is called, in a guest VM or on this Mac: turn it on, give it the
  request, follow or stop it, compare the screen before and after, turn it off.
  Use when the user names Skydive ("Skydive로", "스카이다이브"): to give it a
  task, set it up, steer or stop it, or ask why it paused or is missing.
---

# skydive

Calling Skydive hands it a whole Mac's screen. Claude delegates the task as it calls an agent, and controls the start and the end.

- OpenAI documents no way for another program to use Skydive (checked 2026-12-16); this skill drives its window through ocu, so an app update can break it. Asked whether that is supported, say no, with the date, and offer the recheck in `references/recheck.md`.
- Tell the user what `references/usage-and-privacy.md` §Usage and credits says before a session's first task, and whenever one paused or ended on usage. The same file answers questions on steering and privacy.
- Not set up yet, or a button, permission or command is missing → `references/setup.md`.

## Place

- **A guest VM** is the place for this: its screen can be handed over while the user keeps theirs.
- **This Mac** where the user names it, the task needs an app, file or login it alone has, or no skill here manages a guest. Skydive takes the pointer and the front: start once the user is ready, and make no other ocu, Accessibility or Chrome act during a task.
- On either, Skydive streams the whole desktop as live video: close what the task does not need first, and where the task puts work or customer data on screen, tell the user what §Privacy of that file says.
- Where another tool reaches the same result, say so, and use it unless the user asked for Skydive.

## Commands

`"${CLAUDE_PLUGIN_ROOT}/scripts/skydive" <command>`, with a Bash timeout of 300000 ms, prints one JSON object. For a guest, the skill that manages it supplies two commands: `--ocu <command>`, on every call, runs ocu JavaScript from stdin in the guest, for up to 120 s; `--return <command>` presses Return once through the VM's window, from outside: Skydive took no key that software made on its own Mac.

From `open`, `fill` and `submit`, `not_ready` and `unavailable` mean that nothing was sent: go by the `reason` and, unless step 3 says otherwise, run `open` and the command once more, then report it. Once a text was submitted, a task counts as running until `idle`, `stopped`, `already_idle`, `quit` or `already_quit` says otherwise; where `watch` or `state` cannot read it (`unreadable`, `unavailable`, `running` `null`), call it once more, then `stop`.

## Running a task

1. **Write the request** as one line of under 1000 characters: what stays unchanged and where to stop, the app and document, a checkable end state, saving included where the result is to be kept, and, last, to ask on screen whether anything is left, so that the end shows. It holds no password, token or code, and ends before a step that sends, buys, publishes or deletes, which stays the user's.
2. **Turn Skydive on**: bring the guest up, run `open`, and capture the start: the whole screen and, where Claude can read it, the content the task will change.
3. **`fill --text-file -`** with the request on stdin.
   - `draft_present`: the bar holds another text. Replace it with `--over <draft_id>` only where `draft` is one Claude put there; otherwise leave it and ask the user.
   - `task_running`, `message_standing`: the bar is at another task or a prompt. Leave it and ask. A usage notice alone (`Weekly usage · 11%`) passes in seconds: run the command again.
4. **`submit --text-file - --return <command>`** presses Return once, and only with Skydive in front holding exactly that text. On this Mac a software key is expected to fail too (untried): ask the user to press Return in the bar, then run `submit` without `--return`, which waits 90 s for it.
   - `return_failed`, `submit_unconfirmed`: press nothing more, and look at the app `front` names for a stray Return. Where `draft` still holds the request, go back to step 3.
5. **`watch`** returns when no task runs (`idle`, any closing text in `message`), when a message has stood for 8 s (`message_standing`), or after `--seconds` (`running`: call it again). Where that does not say how far it is, a screenshot shows Skydive's label: its question or what it is doing.
   - Answer a standing question the request settles through steps 3 and 4, with its `--reply-to <message_id>` on `fill` and `submit`; take any other to the user. A message that asks nothing: `watch` again.
   - A request for approval, and a prompt to continue past the allowance, are the user's, also with `idle`. Never reply to one: Return accepts the allowance prompt, and may accept an approval. A review request stands a few seconds, perhaps only in `messages`: tell the user of it.
6. **`stop`** where Claude's task must end early. `stop_unconfirmed`, or no answer → `quit`; not confirmed either → capture the end and shut the guest down, or on this Mac tell the user at once to select **Stop** in the bar, then **Quit** on Skydive's Dock icon.
7. **Capture the end** as the start was captured, and compare it with the start and the requested end state. `idle` says only that Skydive stopped, perhaps partway or at a question only the screenshot shows; a needed answer goes in as a new request, which keeps the context. Read a document over 1000 characters with `get_app_state` and `text_limit` `"max"`. Report what changed, the end state checked against and what went unread. Where the result departs from the request, ask whether the user changed it: what they tell Skydive does not reach Claude.
8. **Turn it off**: `quit` at every end, a failed one included; not confirmed, as in step 6. With nothing more asked, shut the guest down as the skill that manages it says, once its result is saved. A Skydive left alone in step 3 stays on, its guest up.
