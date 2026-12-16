---
name: skydive
description: >
  Hand a bounded GUI task to Skydive, the ChatGPT desktop app's Mac control
  feature, on this Mac or in a guest VM: type the request into its bar, submit
  it, read its questions, stop it and check the result. Use when the user names
  Skydive ("Skydive로", "스카이다이브"): to give it a task, set it up, steer or
  stop it, or ask why it paused or is missing.
---

# skydive

## Ground

- OpenAI documents no way for another program to use Skydive (checked 2026-12-16; evidence in `${CLAUDE_PLUGIN_ROOT}/docs/analysis.md`). This skill drives Skydive's window through ocu, so an app update can break it. Asked whether that is supported, say no, with the date, and offer §Rechecking.
- Claude gives requests and answers as text. The user steers by typing or speaking to Skydive while it works.
- Prerequisites on the Mac Skydive runs on: Skydive set up once from ChatGPT's sidebar, its permissions granted by the user; `ocu` (`npm i -g open-computer-use`, then `ocu doctor` for the Accessibility and Screen Recording the user grants it); ChatGPT's window open with the sidebar showing, since `stop` clicks there. Node.js 18+ (`brew install node`) where the script runs.

## Choosing the place

- **Fit.** Where a file edit, a CLI, an API or a tool of this session reaches the same result, say so, and use it unless the user asked for Skydive. Skydive is for work that lives in an app's window.
- **A guest VM** leaves the user's screen, pointer and focus alone. Take it unless the task needs an app, a file or a login only this Mac has, or no skill here manages the VM.
- **This Mac**: Skydive takes the pointer and the front while it works. Say so, and start once the user is ready for that. Until the task ends, make no other ocu, Accessibility or Chrome act.
- On either, Skydive streams the whole desktop as live video. Close what the task does not need first: password managers, private messages, customer data.

## Running a task

Each command is `"${CLAUDE_PLUGIN_ROOT}/scripts/skydive" <command>`, run with a Bash timeout of 300000 ms, and prints one JSON object. The skill that manages a guest VM supplies two commands for it: `--ocu <command>`, on every call, runs ocu JavaScript from stdin in the guest; `--return <command>` presses Return once through the VM's window, from outside, since Skydive took no key that software made inside the guest.

From `open`, `fill` and `submit`, `not_ready` and `unavailable` mean that nothing was sent: go by the `reason`, run `open` and the command once more, then report it. Once a text was submitted, a task counts as running until `idle`, `stopped` or `already_idle` says otherwise; where `watch` or `state` cannot read it (`unreadable`, `unavailable`, `running` `null`), call it once more, then go to step 6.

1. **Write the request** as one line of under 1000 characters: what stays unchanged and where to stop, the app and document, and an end state that can be checked. It holds no password, token or code, and ends before a step that sends, buys, publishes or deletes; that step stays the user's.
2. **Keep a way back.** Copy what the task will change, its unsaved work included. Where no copy can be made, have the request leave the result unsaved, and start only on the user's word after saying that nothing else could bring the original back.
3. **`open`**, then **`fill --text-file -`** with the request on stdin.
   - `draft_present`: the bar holds another text. Replace it with `--over <draft_id>` only where `draft` is one Claude put there; otherwise leave it and ask the user.
   - `not_ready` for `task_running` or `message_standing`: the bar is at another task or a prompt. Leave it too, and ask.
4. **`submit --text-file - --return <command>`** presses Return once, and only with Skydive in front holding exactly that text. On this Mac Skydive is expected to take no software key either, which was not tried: ask the user to press Return in the bar, then run `submit` without `--return`, which waits 90 s for it.
   - `return_failed`, `submit_unconfirmed`: press nothing more. Where `draft` still holds the request, Skydive did not take it (on this Mac, ask and wait again); otherwise the key may have reached another app: look at the one `front` names.
5. **`watch`** returns when the task ends (`idle`), when a message has stood for 8 s (`message_standing`), or after `--seconds` (`running`: call it again).
   - A standing message is a question, or only what Skydive is doing. Answer what the request already settles through steps 3 and 4, with `--reply-to <message_id>` of that message on `fill` and `submit`, and take any other question to the user.
   - A request for approval, and a prompt to continue past the allowance, are the user's to answer. Never reply to one: Return accepts the allowance prompt, and may accept an approval. Skydive holds a review request for only a few seconds, so one may show only in `messages`; tell the user of it.
6. **`stop`** ends the task. On `stop_unconfirmed`, or no answer, tell the user at once to select **Stop** in the bar.
7. **Check the result** in the document against the end state. What the user told Skydive directly does not reach Claude: name the end state the result was checked against, and where it departs from that, ask whether they changed it. `idle` says only that Skydive stopped, perhaps partway. An ocu query cuts a value at 1000 characters; read a longer document with `get_app_state` and `text_limit` `"max"`. Save only after this check, and report what Claude could not read as unverified.

## What the user needs to steer

- Say or type the correction while it works; after switching apps, select Skydive's text box first.
- Moving the mouse takes over, but some actions may continue, and Skydive may take the pointer back once the mouse rests. **Stop** in the bar, or Esc twice within one second, ends the task. With the cursor in the text field use **Stop**, since Esc there can clear the draft.
- **X** only minimizes Skydive; **Quit** on its Dock icon closes it. To end the listening, expand the text field and select the microphone icon.

## Usage and credits

- Skydive draws on the allowance shared with ChatGPT Work and Codex, even while it only listens in silence. Past the allowance a task can go on with credits the account may use: 50 a minute at Default model speed, 500 at Fastest, which only Pro 500 has. A Business workspace with Automatic reload on can keep buying more. Tell the user this before a session's first task, and whenever one paused or ended on usage.
- **It paused and asks to continue** → it first saw 50% or more of the 5-hour or weekly allowance used. Once continued, Skydive does not ask about that allowance again until it resets, even when the task begins to spend credits; listening starts again only from the microphone or Command + D.
- **Out of usage** → the allowance is used up and no credits are available, so the session ended; it needs a reset or credits.

## When something is wrong

- **No Skydive button** → check the account (Pro outside the EEA, the UK and Switzerland, or a ChatGPT Business Premium seat; not Plus or a Business Standard seat) and macOS 26 or later, then Check for Updates in the ChatGPT app's menu, and quit and reopen the app even when it is up to date. The button sits next to the profile at the bottom of the sidebar.
- **The button does nothing** → select it once more; a first launch timed out once.
- **It cannot see or click** → the user turns on Skydive in System Settings > Privacy & Security, under Screen Recording and under Accessibility (named Device Control and Data Access on some versions); where Skydive is not listed, drag its icon from the setup window into the list. Microphone for voice only. Claude does not change these.
- **Too fast to follow** → lower the action speed (one official page calls it Mouse speed) in the ChatGPT app's Settings > Integrations > Skydive. Standing preferences go to Custom instructions on the same page.

## Rechecking for an interface

- Fetch every official text the report's §출처 lists from its own address now, not a stored copy, and every page the docs index there links. Read each passage that names Skydive, then repeat the rows of the report's §호출 경로 확인. A search that finds nothing counts as "none" only where the copy is whole and the same search finds something known to be there.
- An interface is supported only when official OpenAI documentation establishes its use by another program. Anything found only in the bundle, a schema or the app's internals is an unverified lead: report it and do not call it. Where something changed, propose updating this skill and the report.

## Privacy

- OpenAI says it keeps no video or audio from the Skydive app and trains on no data from it; a chat that Skydive opens in ChatGPT or Codex follows the regular ChatGPT training settings. When a safety check flags something, it may keep a transcript, a text summary of the screen and a record of actions. Skydive's settings offer a reset of its memory, and the official pages do not say what that memory keeps. State all of this when the user asks, or when the task puts work or customer data on screen.
