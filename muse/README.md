# muse

Any Claude Code session on this Mac sends a message into a chat of the Muse app (Meta, `com.meta.endo`). The default chat is the side chat "To Muse". The message posts as the Mac's user (`나:`) and Muse answers it at once.

Muse has no programmatic way in: no URL scheme that takes text, no Services, App Intents, Shortcuts or local socket, and the chats live on `muse.ai`. The helper therefore drives the Muse window through [open-computer-use](https://www.npmjs.com/package/open-computer-use) (`ocu`), in the background.

## Lifecycle

```mermaid
flowchart TD
  P[preflight: ocu 1.1.5 or later, screen lock, Muse running] --> L[kernel lock via lockf]
  L -->|held by another run| X5L[exit 5 lock_busy]
  L --> C0{one text area that is the composer?}
  C0 -->|no| X9C[exit 9 composer_not_found]
  C0 -->|yes| T[sky_click the composer, so that Muse connects to its server] --> LD{connected and side chats loaded in time?}
  LD -->|no| X9N[exit 9 muse_not_connected]
  LD -->|yes| S{composer title and page are the target chat?}
  S -->|no| U{exactly one sidebar row named the chat?}
  U -->|no, or query stopped early| X10[exit 10 / exit 9]
  U -->|yes| C[caller alive; then sky_click the sidebar row] --> S2{target composer on a new page in time?}
  S2 -->|no| X4[exit 4 selection_failed]
  S2 -->|yes| ST
  S -->|yes| ST[wait for the composer to settle; recheck the target]
  ST --> G1{guard: same chat, Muse not answering after any --wait, caller alive, budget left?}
  G1 -->|no| X5[exit 4 / 5 / 9, composer unchanged]
  G1 -->|yes| K[set the composer's value to the text, replacing a draft]
  K --> G2{guard: same chat, composer holds the text, Muse not answering, one send button beside it, caller alive, budget left?}
  G2 -->|no| X6[exit 6, send button not pressed]
  G2 -->|yes| B[press the send button through Accessibility]
  B --> V{polling for a bounded time: arrival confirmed, as described below?}
  V -->|yes| OK[exit 0 sent]
  V -->|no, or any failure from the press on| X7[exit 7 send_unconfirmed, do not resend]
```

The helper finds the composer by its Accessibility role: it is the page's one text area (`AXTextArea`). Its title says which chat is open: `Message in <chat>` for a side chat, `메시지 보내기` for the main thread. Where a page shows several text areas, the one with such a title is the composer. Its value is the draft. The buttons beside it are separate elements: `보내기` (send) is there only while the composer holds text, and `중지` (stop) stands in its place while a message is on its way or Muse answers. A button counts only when it stands right of the composer and shares some of its height, so one with the same name elsewhere in the window, the chat above included, is ignored, except that a second `보내기` on a page cut off from its window stops the send (Boundaries); one whose position `ocu` does not give stops the run.

Muse 20.1 connects to its server only while its window had input in the last minutes, a rule its server switches on, and while other windows do not cover that window whole; some ten to sixteen minutes after the last input the connection closed. While unconnected it delivers no message, and after a start it kept its side chats loading until it connected. Every run therefore clicks the composer once, the same ordinary click as the one on a sidebar row, before it looks for the chat; Muse then connected within 3 s on a locked Mac, and within 8 s on one busy from a restart. The helper then waits up to 15 s until Muse holds a TCP connection, which it does only while connected (read with `lsof`), and its side chats have loaded; otherwise it ends with `muse_not_connected` and types nothing. On a locked Mac the run itself uncovered Muse's window, and Muse connected 1 s after the click; on an unlocked Mac with the window wholly covered it did not within 20 s. The helper brings no window forward and changes none of Muse's settings: should Muse stop counting such a click as input, that exit is what shows it.

"Same chat" means the page is the one pinned at selection and the composer fits it: a side chat by its thread id and its exact title, the main thread by `https://muse.ai` with path `/` and that exact title; query and fragment are ignored. A switch counts once the composer fits the target and the page has left the thread it was on. A sidebar row matches when its title is exactly the chat name, or the name followed by Muse's unread badge ` 읽지 않은 업데이트`; a chat whose name only starts with the requested one does not match. A row also ends well left of the composer, so the composer's own buttons, `파일 첨부` (attach) on its left included, do not match while `ocu` gives their position.

The helper sets the whole text, line breaks included, as the composer's value and presses no key. `ocu` (1.1.5 or later) compares the whole value with the text after setting it, and the helper reads it again just before the press; that second reading covers the first 1000 characters, where `ocu` cuts a queried value.

After the press Muse shows `중지`, then empties the composer and draws the message in the chat in one step, all before its server has taken the message; in a side chat it can first look the chat up. Under a message that was not taken it writes `아직 전송 중` (still sending) from 5 s after drawing it, and `전달 확인되지 않음` (delivery not confirmed), which can carry a retry button, once it gives up, which can take more than a minute. The helper therefore reads for two things: a sign that the press worked (the target chat's composer no longer holds the draft, and `중지` stands or the first line's count in the window rose), and, from 8 s after the composer was first seen empty, a read with neither label under the message. Only both together, within about 20 s of the press, are `sent`; otherwise the run ends with exit 7, at once where such a label shows, and the JSON's `muse_shows` names the label. The message may then have arrived all the same, or arrive a moment later, and the helper does not press the retry button.

The message is found as a text in the chat that is the message itself or a beginning of it holding its first line; a text that only contains that line is not it. A label counts unless it stands above the lowest such text, so one under an older message does not; where a finished search finds no such text, or none finished, any label in view counts, an older message's included. The line's count is a sign only when both its queries completed and stayed under ocu's 100-match cap; otherwise only `중지` is, as for a text over 1000 characters, which `ocu` reports as cut. The JSON's `matches_before` (taken once the text is set, just before the press) and `matches_after` count how often such a text (compared with whitespace collapsed, the first line up to 120 characters) shows in the window, the composer's own left out; Muse's rendering of links and markdown can hide it, so `landed`, the matched chat text, may be null after a real send.

Measured on Muse 20.1 with ocu 1.1.5 on 2026-12-26, without sending: both "To Muse" and `기본 채팅` could be selected, and text with several lines, emoji, a link, and about 3,900 characters was set in the composer and read back (the longest one by ocu's own comparison and its first 1000 characters). In real use since, one message was seen to arrive, and one was answered with `sent` by a helper that did not yet read Muse's labels while Muse showed `전달 확인되지 않음`. The labels' timing is read from the code of Muse 20.1. The query for `전달 확인되지 않음` found it in the real window, under that message; no message has been sent through this version yet.

## Install

```bash
claude plugin install muse@cc-plugin
npm i -g open-computer-use   # ocu; then grant Accessibility and Screen Recording (ocu doctor)
```

Node.js 18+ is needed by both `ocu` and the helper. The default installer (`scripts/install.sh`) leaves this plugin out.

## Commands

| Command | What it does |
| -- | -- |
| `muse send [--chat <name>] --text <text>` | Selects the chat, replaces what its composer holds with the text, presses the send button and confirms arrival as described above. `--text-file <path\|->` reads the text from a file or stdin. `--wait <s>` waits for Muse to finish answering first, for at most 240 s. Text starting with `/` (Muse ran `/status` from a longer text and dropped the rest; leading spaces and line breaks are ignored in this check), text over 4000 characters, a file that is not valid UTF-8, and text with a control character other than a newline are refused; the error names what to change. |
| `muse check [--chat <name>]` | Selects the chat and reports the composer state, leaving the composer's text as it is. It clicks the composer too, and ends with `muse_not_connected` where Muse does not connect. It takes no `--wait`. |

Every command prints one JSON object with `ok`, `exit` and `status`; a run that reached Muse adds `front_before` and `front_after`, except one ended by a signal, whose phase-based result carries no front fields. `--help` prints the plain usage text. The exit codes are in `skills/muse/SKILL.md`.

## Boundaries

- The helper never launches Muse and never brings its window forward. A locked Mac is opened through ocu Locked Use where it is available, and Locked Use, from its version 1.1.5 on, locks again, as the run ends, a Mac that it opened. The helper first turns the display on, waits 4 s and reads the lock again, and the JSON's `lock_state` is that second reading: a watch that unlocks the Mac did so 1.3 to 2.3 s after the display came on, and an `ocu` run that was getting ready at that moment was stopped and Locked Use refused the runs after it. Right after the session opens, an AX read can fail once; the run retries its reads of the composer and the page's URL briefly (before it switches the chat) and refuses only if they keep failing. When Locked Use reports that it could not observe the session becoming unlocked and the run had set no text yet, the helper wakes the display again, waits 4 s and runs once more, only while a full run still fits before its 570 s ceiling (under the 600 s Bash timeout); a second failure, or no time for one, is reported.
- A Muse that starts without coming to the front can leave its page cut off from its window in the Accessibility tree: seen after a start on a locked Mac and after one with the user's sign-in, and not after one that brought it to the front. `ocu` then refuses every act on a queried element with "Query target no longer belongs to its window", before acting. The helper finds the same element in the full state, where `ocu` makes no such check, and acts on it there; it needs exactly one element written as that control. Such a line names a button by the system's Korean word for one (`버튼`).
- Desktop Muse is not used by a person; the helper is its only user. choi set this premise: "데스크탑 muse 쓰는 경로를 걷어냅시다 안쓴다고 하고요" (drop the desktop-Muse path; say it is not used). The helper therefore has no guard for a person editing desktop Muse during a run.
- Chat names must be unique in the sidebar. When switching, the helper matches rows by exact name or name plus the unread badge; two or more rendered matching rows refuse with exit 10, an incomplete sidebar query exits 9 first, and a chat scrolled out of view is not seen, so `chat_not_found` covers only rendered rows. With the chat already open, the helper does not check for a namesake. A page URL that cannot be read before switching refuses the switch (exit 4).
- The text replaces whatever the target chat's composer holds, so a draft in it is discarded (choi: "이미 글이 있다면 지우고 보내겠습니다."); the JSON's `draft_seen`, where present, says whether there was one. On every run, already open or just switched, the helper first waits for the composer to hold steady for about 1.5 s, since a saved draft can render late, and then checks that the composer and page still name the target (else exit 4). A composer that does not settle is refused unchanged, and an answer that starts while it settles is waited out within `--wait`. A `check` also waits for the settle before it returns and releases the lock.
- One command at a time across the Mac: a kernel lock (`lockf`) on `~/.local/state/muse/muse.lock`, the same path for every caller, serializes runs and is released when its process ends.
- Not covered: text that changes in the composer after its last reading before the press, a saved draft that Muse restores after the settle wait included, and, past the first 1000 characters, after `ocu`'s own comparison (the changed text would be sent); older history matching the first line that comes into view after the press, by a page reload or by the chat scrolling as the composer shrinks, or that stood level with the composer before it shrank (it can read as `sent`); a message that was not taken and whose label the helper cannot see: Muse writes none until more than 8 s after the composer emptied, takes the message out of the chat before the helper sees one, as when it reloads the chat's history, or has both out of view, as in a chat that is scrolled up (it can read as `sent`: on screen the last two look like a message its answer has pushed out of view); a message that is, begins with or holds as a text of its own a label or a notice Muse shows by the chat (one can be taken for the other); and a text starting with `@`, or with a `/` at the start of a later line: neither left a suggestion open in Muse's composer (measured 2026-12-15 on Muse 16.1, typed by keys), but no such text has been sent for real.
- Not guarded against either: a reading that fails for a moment. Where `ocu` leaves out a control's or a text's position, or the composer's value, a `--chat` that names one of the composer's buttons can post a draft left there, `check` included, and a message that did not land can read as `sent`. A text that Muse shortens after `ocu`'s comparison can be sent where joined emoji or decomposed letters make what is left look 1000 characters long. None of this was seen on the real Muse 20.1, where two emoji texts near 4,000 characters stayed whole, and the driver adds no code for it (choi: "빠짐없이 막을 필요가 없습니다", there is no need to block every case). The session that sends looks at the chat itself right afterwards (`skills/muse/SKILL.md`, After a send). That can show that a message arrived whole while it is still on screen; once Muse's answer has pushed it out of view, whether it arrived whole stays open. It does not undo a draft already posted.
- Trailing newlines are dropped as framing, from `--text` and `--text-file` alike.
- A caller that interrupts the run (SIGINT, SIGTERM, SIGHUP) gets the run's process group killed and a JSON report decided by the phase. A caller killed outright cannot be handled: the driver checks that its caller is still alive before every act, and does nothing further once it is gone.
- It expects Muse's main window to be its only window.
- A chat whose Accessibility tree outgrows ocu's query budget (5,000 nodes, 2 s) makes the composer and sidebar reads refuse with exit 9 `query_truncated` rather than guess; while an answer is waited out, a failed read is made again until the `--wait` deadline. A long message that ocu reports as a bounded field does not count as that, for the composer or the sidebar read (a field over 1000 code units cannot exactly match a short chat name).
- The text is set, and the send button pressed, only while the time left still covers the confirmation window and a margin; if not, the run ends with `budget_exhausted` (exit 9 before the text is set, 6 after).
- Every external wait is bounded: each preflight call (`ocu --version`, `ocu locked-use status`, `lsappinfo`) by its own timeout, the lock 60 s, and the `ocu js` run by its budget (60 s and the wait); a run stopped at its limit is killed with its whole process group and still prints JSON, decided by how far the driver got. An action already handed to ocu's shared app agent, which runs outside that group, may still finish after the lock is released. On a locked Mac a `caffeinate -u -t` sized to the lock wait and the run, and ended with it, keeps the display on.
- The UI labels it reads are Muse's Korean ones, held in the constants at the top of `scripts/driver.mjs`; another app language, or an app version that renames them, needs those changed. Renamed composer titles, sidebar rows or a renamed send button stop the run before anything is sent; a renamed `사이드 채팅 읽어들이는 중` would end the wait for the side chats as soon as Muse is connected, a renamed stop button would leave Muse answering unnoticed, and a renamed `아직 전송 중` or `전달 확인되지 않음` a message that was not delivered.

## Checks

```bash
muse/scripts/check.sh   # offline: syntax, the driver against a fake Muse window, the argument errors, accepted texts that stop at a stubbed ocu, the lowest ocu version, the lock state read again after the wake, and the retry
```
