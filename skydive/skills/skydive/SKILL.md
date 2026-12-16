---
name: skydive
description: >
  Prepare a task for Skydive, the ChatGPT desktop app's Mac control feature, for
  the user to run by hand, then check the result. Claude cannot start, send to
  or read Skydive. Use when the user names Skydive ("Skydive로", "스카이다이브"):
  to hand it a task, set it up, steer or stop it, or ask why it paused or is
  missing.
---

# skydive

## What Claude can and cannot do

- OpenAI's official documentation establishes no way for another program to use Skydive (checked 2026-12-16, app 26.1213.1002518; evidence in `${CLAUDE_PLUGIN_ROOT}/docs/analysis.md`). The user starts it and gives it the request; Claude works before and after.
- Say so in the first reply that hands a task over, and report a task as done by Skydive only on the user's word or on a result Claude read.
- When the user asks Claude to run Skydive itself, answer that no supported way existed on the date of the last check above, and offer to check again. These are not supported ways, and Claude does not take them: pressing its shortcut or typing into its window through ocu, launching `Skydive.app` with `open` (no way to pass it a request is documented), calling its helper's Mach service, and unpacking or loading the ChatGPT app's internals (`app.asar`, `sky.node`). Codex's `computer_use` is a different product; offer it only under its own name.
- When the user accepts the offer to recheck or asks whether an interface has appeared since, check again and report each result: first download the official texts whole with `curl` and search the files, since a page-fetch tool can return only the start or an old copy (https://learn.chatgpt.com/docs/llms-full.txt, https://learn.chatgpt.com/api/docs/llms-full.txt and https://help.openai.com/en/articles/20001745-using-skydive-on-your-mac); report a text not read whole as unverified. Then repeat the rows of the report's §호출 경로 확인 with the paths, keys and terms it names, and compare with what it recorded; where anything differs, propose updating this skill and the report in the cc-plugin repository. An interface counts as supported only when official OpenAI documentation establishes its intended use by an external program. A declaration, a schema entry or anything in the app's internals is an unverified lead, not support: report it with where it was found, and do not call it. Even a supported interface needs the user's decision before it is built on, and this skill stays a handoff until then.

## Handing a task over

1. **Fit.** Skydive suits a task in an app's window that the user wants to watch, steer or be shown. Where a file edit, a CLI, an API or a tool of this session reaches the same result, say so and offer to do it directly.
2. **Write the request** in a code block the user can type or read aloud, in the user's language: first what stays unchanged and where to stop, since Skydive can start before the user finishes speaking; then the app, the document or window, and the end state. Ask for guidance ("show me where …") or for the change ("change …"), whichever the user wants. Where the task sends, buys, publishes or deletes, end the request before that step and leave the step to the user.
3. **Keep secrets out.** The request holds no password, token or one-time code. Skydive streams the whole desktop as live video, so name what to close first: password managers, private messages, customer data, unrelated work.
4. **Keep the starting state** of what the task changes, so the result can be compared and the original restored. Claude reads only what is saved: have the user save their open work, then copy the file, or record what Claude can read where there is no file; have them save again before step 7.
5. **Give the start and stop steps**: the first time, open Skydive from the ChatGPT app's sidebar, where setup asks for the permissions and for a shortcut nothing else uses; after that, from the sidebar, its Dock icon or the shortcut (Control + Space by default). Then type the request, or select the microphone and speak; Command + D switches between voice and typing. Say how to end the task, stop the listening and close Skydive (§Steering and stopping), and that past the plan's allowance a task can go on with credits the account may use (50 a minute at Default model speed, 500 at Fastest, which only Pro 500 has), which a Business workspace with Automatic reload on keeps buying.
6. **Stay off the screen while it runs**: make no ocu, Accessibility or Chrome act. Ask the user to say when it ended, and wait for that.
7. **Check the result** against the end state and the starting state by reading the file or the app's data; a run stopped partway may have left part of the change. Where Claude cannot read it, name what the user should look at, and report the result as unverified.

## Steering and stopping

- Change course by saying or typing the correction while it works. After switching to another app, select Skydive's text box again before typing.
- Moving the mouse or typing in another app takes over, but some actions may continue, and Skydive may take the pointer back once the mouse rests. To end the task, select **Stop**.
- Esc twice within one second also stops it. With the cursor in Skydive's text field use **Stop**, since Esc there can clear the draft.
- **Stop** leaves Skydive open, and **X** only minimizes it. Listening uses the allowance even in silence; to end it, expand the text field and select the microphone icon (one official page says the waveform). To close Skydive, right-click its Dock icon and select **Quit**.
- Skydive asks for review and pauses a few seconds before some actions, such as sending a message or permanently deleting files. The pause is short, so the user watches for it.

## When something is wrong

- **No Skydive button** → check the account (Pro outside the EEA, the UK and Switzerland, or a ChatGPT Business Premium seat; not Plus or a Business Standard seat) and macOS 26 or later, then Check for Updates in the ChatGPT app's menu, and quit and reopen the app even when it is up to date. The button sits next to the profile at the bottom of the sidebar.
- **It cannot see or click** → the user turns on Skydive in System Settings > Privacy & Security, under Screen Recording and under Accessibility (named Device Control and Data Access on some versions); where Skydive is not listed, drag its icon from the setup window into the list. Microphone for voice only. Claude does not change these.
- **It paused and asks to continue** → it first saw 50% or more of the 5-hour or weekly allowance used. **Continue** or Return resumes; listening starts again only from the microphone or Command + D.
- **Out of usage** → the session ended: the allowance, shared with ChatGPT Work and Codex, is used up and no credits are available. It needs a reset or credits.
- **Too fast to follow** → lower the action speed (one official page calls it Mouse speed) in the ChatGPT app's Settings > Integrations > Skydive. Standing preferences go to Custom instructions on the same page.

## Privacy

- OpenAI says it keeps no video or audio from the Skydive app and trains on no data from it; a chat that Skydive opens in ChatGPT or Codex follows the regular ChatGPT training settings. When a safety check flags something, it may keep a transcript, a text summary of the screen and a record of actions. Skydive's settings offer a reset of its memory, and the official pages do not say what that memory keeps. State all of this when the user asks, or when the task puts work or customer data on screen.
