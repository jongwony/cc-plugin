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

Calling Skydive hands it the screen of a whole Mac. Claude delegates the task as it calls an agent and controls the start and the end: Skydive is on for the task and off after it, and the state before is told apart from the state after.

- OpenAI documents no way for another program to use Skydive (checked 2026-12-16); this skill drives its window through ocu, so an app update can break it. Asked whether that is supported, say no, with the date, and offer the recheck in `references/recheck.md`.
- Tell the user what `references/usage-and-privacy.md` §Usage and credits says before a session's first task, and whenever one paused or ended on usage. The same file answers questions on steering and privacy.
- Not set up yet, or a button, a permission or a command is missing → `references/setup.md`.

## Place

- **A guest VM** is the place for this: a sandbox whose screen can be handed over while the user keeps theirs.
- **This Mac** only where the task needs an app, a file or a login it alone has, or no skill here manages a guest. Skydive takes the pointer and the front, so start once the user is ready for that, and make no other ocu, Accessibility or Chrome act until it is off.
- On either, Skydive streams the whole desktop as live video: close what the task does not need first, and where the task puts work or customer data on screen, tell the user what §Privacy of that file says.
- Where a file edit, a CLI, an API or a tool of this session reaches the same result, say so, and use it unless the user asked for Skydive.

## Commands

`"${CLAUDE_PLUGIN_ROOT}/scripts/skydive" <command>`, with a Bash timeout of 300000 ms, prints one JSON object. For a guest, the skill that manages it supplies two commands: `--ocu <command>`, on every call, runs ocu JavaScript from stdin in the guest; `--return <command>` presses Return once through the VM's window, from outside, since Skydive took no key that software made inside the guest.

From `open`, `fill` and `submit`, `not_ready` and `unavailable` mean that nothing was sent: go by the `reason`, run `open` and the command once more, then report it. Once a text was submitted, a task counts as running until `idle`, `stopped`, `already_idle`, `quit` or `already_quit` says otherwise; where `watch` or `state` cannot read it (`unreadable`, `unavailable`, `running` `null`), call it once more, then `stop`.

## Running a task

1. **Write the request** as one line of under 1000 characters: what stays unchanged and where to stop, the app and document, and an end state that can be checked, saving included where the result is to be kept. It holds no password, token or code, and ends before a step that sends, buys, publishes or deletes; that step stays the user's.
2. **Turn Skydive on**: bring the guest up, run `open`, and capture the start with a screenshot of the whole screen, and with the content the task will change where Claude can read it.
3. **`fill --text-file -`** with the request on stdin.
   - `draft_present`: the bar holds another text. Replace it with `--over <draft_id>` only where `draft` is one Claude put there; otherwise leave it and ask the user.
   - `task_running`, `message_standing`: the bar is at another task or a prompt. Leave it too, and ask.
4. **`submit --text-file - --return <command>`** presses Return once, and only with Skydive in front holding exactly that text. On this Mac Skydive is expected to take no software key either, which was not tried: ask the user to press Return in the bar, then run `submit` without `--return`, which waits 90 s for it.
   - `return_failed`, `submit_unconfirmed`: press nothing more. Where `draft` still holds the request, Skydive did not take it (on this Mac, ask and wait again); otherwise the key may have reached another app: look at the one `front` names.
5. **`watch`** returns when the task ends (`idle`), when a message has stood for 8 s (`message_standing`), or after `--seconds` (`running`: call it again). Skydive also shows its question and what it is doing as a label on the screen: take a screenshot wherever the answer does not say how far the task is.
   - A standing message is a question, or only what Skydive is doing. Answer what the request already settles through steps 3 and 4, with `--reply-to <message_id>` of that message on `fill` and `submit`, and take any other question to the user.
   - A request for approval, and a prompt to continue past the allowance, are the user's to answer. Never reply to one: Return accepts the allowance prompt, and may accept an approval. Skydive holds a review request for only a few seconds, so one may show only in `messages`; tell the user of it.
6. **`stop`** where the task must end early. `stop_unconfirmed`, or no answer → `quit`; that not confirmed either → shut the guest down, or on this Mac tell the user at once to select **Stop** in the bar.
7. **Capture the end** as the start was captured, and compare it with the start and with the end state the request names. `idle` says only that Skydive stopped, perhaps partway. An ocu query cuts a value at 1000 characters; read a longer document with `get_app_state` and `text_limit` `"max"`. Report what changed, the end state it was checked against, and what could not be read. What the user told Skydive directly does not reach Claude: where the result departs from the request, ask whether they changed it.
8. **Turn it off**: `quit` at every end, a failed one included. Where the user asks for nothing more, shut the guest down as the skill that manages it says, once what the task was to leave is saved.
