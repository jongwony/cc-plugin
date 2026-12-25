---
name: skydive
description: >
  Hand a GUI task to Skydive, the ChatGPT desktop app's Mac control feature, as
  an agent is called, in a guest Mac (VM), or on the user's own Mac where they
  ask for that: turn it on, give it the request, follow it by screenshots, and
  in a guest by its task record too, compare the start and the end, turn it off.
  Use for a GUI task in a guest that spans apps or reads a picture or a canvas,
  and when the user names Skydive ("Skydive로", "스카이다이브"): to give it a
  task, set it up, steer or stop it, or ask why it paused or is missing.
---

# skydive

- OpenAI documents no way for another program to use Skydive (checked 2026-12-16); this skill drives its window through ocu, so an app update can break it. Asked whether that is supported, say no, with the date; asked whether a supported way has appeared, make the recheck in `references/recheck.md` and answer from it.
- Where a task paused or ended on usage, tell the user what `references/usage-and-privacy.md` §Usage and credits says. The same file answers questions on steering, cost and privacy.
- Not set up yet, or a button, permission or command is missing → `references/setup.md`.

## Place

- A guest VM: Skydive is handed its whole screen, pointer and front, and the user keeps their own. Make no other ocu, Accessibility or Chrome act on the Mac Skydive works on during a task.
- The user gave Skydive their own Mac for this one task, or named Skydive for one that needs what only their Mac has → `references/host.md`, before anything else. Otherwise, where the task needs what only the user's Mac has, or no skill here manages a guest, say so.
- Skydive streams the whole desktop as live video: in a guest, close what the task does not need first. Work or customer data goes on that screen only where the user named that task for Skydive; tell them first what `references/usage-and-privacy.md` §Privacy says.
- Where a file, a command, an API or an app's own tool reaches the same result, say so, and use that unless the user asked for Skydive.

## Commands

`"${CLAUDE_PLUGIN_ROOT}/scripts/skydive" <command>`, with a Bash timeout of 300000 ms, prints one JSON object. It reads the bar's text field, which app is in front, and Skydive's own record of a text Claude sent:

- **The record tells** that Skydive's work on the text ended: `ended`, which stays false for one that is `paused`. `reason` is `appQuit` after a quit, and `success` or absent on an ordinary end; any other is looked into on the screen. The rest is passed on as Skydive wrote it, for clues: `title`, often empty; times, in Unix seconds; `changed`, which stands still in a question and in long typing alike.
- **It does not tell** whether the result is right, nor whether a running task waits: one that asks something reads `active` like one that works. A question and an approval show only in a screenshot of the whole screen; once Skydive is on, one without the bar in it says nothing about the task. A question of an earlier task can stand there until Skydive is quit, and says nothing about this one.
- **The prompt to continue past the allowance** reads as `paused` in the bar's state, and as the reason `allowance_prompt` where it alone keeps `fill` or `submit` from going on; a screenshot shows it too.
- `records` false in what `open` prints → `references/without-records.md` before the request is filled.
- The store behind the records is read through these commands alone: the user allowed every field of the record of a text Claude sent, in a guest, and no other record.

The skill that manages the guest supplies the screenshot and `--ocu <command>`, on every call, which runs ocu JavaScript from stdin in the guest, for up to 120 s.

**A screenshot taken right before it decides each act**: `open`, `fill`, the Return, `quit`, the guest's shutdown. It shows whether the act before took, and whose task, question, text or other work is in the guest; what is not Claude's stays as it is, and the user is asked. Where it or the command's answer shows that an act did not take, do that act once more, with `open` before a `fill`, and `open` and `fill` before a Return, which step 4 allows only where the text did not go in: only a text set with the cursor in the bar, where `open` puts it, is taken in (`draft_not_accepted` where it was not). A second failure is reported. Where no screenshot can be had, only step 6 goes without one.

## Running a task

1. **Write the request** as one line of under 1000 characters: what stays unchanged and where to stop, the app and document, and a checkable end state, saving included where the result is to be kept. What the task must not do is named by its outcome — send, buy, post, sign in — not by a control. No text to Skydive holds a password, token or code.
2. **Turn Skydive on**: bring the guest up, run `open`, and capture the start: the screenshot and, where Claude can read it, the content the task will change.
3. **`fill --text-file -`** with the request on stdin. `draft_present`: the bar holds another text. One that Claude put there is replaced with `--over <file>`, the file holding it.
4. **Return**, in a guest: `submit --text-file -`, only where the bar is in the screenshot, no approval and no prompt to continue past the allowance stands, since Return accepts the allowance prompt and may accept an approval, and the text still has its ground: an answer, its question; a correction, step 5 gone through anew, the records without `--wait` and a screenshot. It presses Return once, in Skydive alone, and only with the bar holding exactly that text. Where it is not pressed and Claude's text still stands in the bar, tell the user; one they then send themselves is followed as `references/without-records.md` says.
   - `taken`: Skydive has the text.
   - `not_taken` or `unconfirmed`: take a screenshot and, unless `reason` says that the records could not be read, a `task` as in step 5. The text did not go in where it is still in the bar and no record of it was read. Anything else may have gone in: follow it, and do not fill it again.
5. **Follow** with `task --text-file - --after <n> --wait <seconds>`, the sent text on stdin and the `after` its `submit` printed, and a screenshot in turn, the first within seconds, further apart on a long task.
   - The request's record ends with the work; that of a text sent while it runs, an answer or a correction, once the running task has it. The task has ended when every one of them has `ended`. Then, with no prompt on the screen and no question but a closing one the request asked for → step 7.
   - The records give no end — `submit` said that they could not be read, `task` answers `records_unreadable`, or twice `no_record` or `unavailable`, or the task has not ended while the screen stays as it is and asks nothing → `references/without-records.md` tells the end.
   - A question the request settles: `open`, then steps 3 and 4 with the answer; Skydive keeps the context. Any other question goes to the user.
   - Work departing from the request, in a task that still runs and waits for no answer: the same with a correction, once for each departure, which asks for nothing the request does not; tell the user as it goes out. None is sent where a sign on the screen or in the conversation shows the departure to be the user's own steering. A departure is no ground to end the task.
   - An approval, and a prompt to continue past the allowance, are the user's. Where the user has to answer on the guest's screen, show it to them. A review request stands only a few seconds and can pass between two screenshots: tell the user of one that shows.
   - No bar in the screenshot → `open` and look again. Still none, or no screenshot to be had a second time → step 6.
6. **To end a task early, `quit`**, and once more where it is not confirmed. Still not → capture the end if it can be had, and shut the guest down; where that fails, or the last screenshot shows other work in it, tell the user to end Skydive at once: **Stop** in the bar, then **Quit** on its Dock icon.
7. **Capture the end** as the start was captured, and compare it with the start and the requested end state; a task may have ended partway. Read a document that may run past 1000 characters from its saved file, or by scrolling and screenshots: ocu in the guest did not return one whole, and a cut read does not say so. Report what changed, the end state checked against, what went unread and any correction sent. Where the result departs from the request, ask whether the user changed it: what they tell Skydive does not reach Claude.
8. **Turn it off**: `quit` at every end of Claude's own task, a failed one included; not confirmed, as in step 6. What the user then wants put right, by undoing a part or by a further request, is a new task. With nothing more asked, and no departure waiting for their word, shut the guest down as the skill that manages it says, once its result is saved.
