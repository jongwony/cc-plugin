# muse

Any Claude Code session on this Mac sends a message into a chat of the Muse app (Meta, `com.meta.endo`). The default chat is the side chat "To Muse". The message posts as the Mac's user (`나:`) and Muse answers it at once.

Muse has no programmatic way in: no URL scheme that takes text, no Services, App Intents, Shortcuts or local socket, and the chats live on `muse.ai`. The helper therefore drives the Muse window through [open-computer-use](https://www.npmjs.com/package/open-computer-use) (`ocu`), in the background, in one `ocu js` session per command.

## Lifecycle

```mermaid
flowchart TD
  P[preflight: ocu present, screen lock, Muse running, Muse not in front] -->|Muse in front| X5F[exit 5 muse_in_front]
  P --> L[kernel lock via lockf]
  L -->|held by another run| X5L[exit 5 lock_busy]
  L --> S{composer heading names the target chat?}
  S -->|no| O{open chat's composer empty?}
  O -->|Muse answering| OW[send: wait with --wait] -->|still answering| X5O[exit 5 composer_busy, nothing clicked]
  OW -->|done| O
  O -->|draft| X5O
  O -->|yes| U{exactly one sidebar row named the chat?}
  U -->|no, or query stopped early| X10[exit 10 / exit 9]
  U -->|yes| C[selection check: Muse behind, caller alive; then sky_click the sidebar row] --> S2{target heading on a new page in time?}
  S2 -->|no| X4[exit 4 selection_failed]
  S2 -->|yes| E
  S -->|yes| E{Muse answering in the chat?}
  E -->|yes, after any --wait| X5[exit 5 composer_busy, nothing typed]
  E -->|no| BU{budget left for typing and confirming?}
  BU -->|no| X9B[exit 9 budget_exhausted, nothing typed]
  BU -->|yes| K[after a switch, wait for the composer to settle; sky_click composer; always clear with cmd+A, Backspace, wait for it to read empty; type each line with sky_key, wait for the draft to show, shift+Return between lines; Return]
  K -.->|before each click and key of the send; one guard before cmd+A covers the cmd+A, Backspace pair| G{guard, right before each act: read the page, then the composer; then same chat and composer state; then Muse behind, caller alive}
  G -->|fails before typing| X4G[exit 4 / 5 / 9, nothing typed]
  G -->|fails while typing, no line break yet| X6[exit 6, Return not pressed]
  G -->|fails after a line break| X7
  K --> V{polling for a bounded time: same chat, draft gone, and Muse answering or the text counted by a complete query?}
  V -->|yes| OK[exit 0 sent]
  V -->|no, or any failure after Return| X7[exit 7 send_unconfirmed, do not resend]
```

The composer's Accessibility title says which chat is open (`Message in <chat> 파일 첨부 메시지 받아쓰기` for a side chat, `메시지 보내기 파일 첨부 메시지 받아쓰기` for the main thread) and what it holds; the helper compares that whole first line. The trailing `메시지 받아쓰기` (dictation) is absent at times, as during a Zoom call, so either form matches. A second line `보내기` means a draft, `중지` means Muse is answering, and both mean a draft while Muse answers. A sidebar row's title is the chat name followed by Muse's badges, if any: `읽지 않은 업데이트` (unread), and on the open chat's row an age and `대화 옵션 더 보기`. Rows are matched by name with those suffixes ignored, so a chat whose name merely starts with the requested one does not match. "Same chat" means the composer heading names the target and the page is the one pinned at selection: a side chat by its thread id, the main thread by `https://muse.ai` with path `/`; query and fragment are ignored. A switch counts once the heading names the target and the page has left the thread it was on. The main-thread path has not been run against Muse.

The typed text itself is not exposed, so arrival is confirmed by the composer and one more sign: after Return, the target chat's composer no longer holds the draft, and either Muse is answering (`중지`) or the first line's count in the chat rose. A count is evidence only when both its queries completed and stayed under ocu's 100-match cap; otherwise only Muse answering confirms. A line break is treated like Return: from the first one on, delivery is uncertain, and a composer without the draft, or Muse answering, after a line break ends as exit 7. The JSON's `matches_before` (taken after the typing, just before Return) and `matches_after` count how often the first line (whitespace collapsed, up to 120 characters) shows in the chat; Muse's rendering of links and markdown can hide it, so `landed`, the matched chat text, may be null after a real send.

## Install

```bash
claude plugin install muse@cc-plugin
npm i -g open-computer-use   # ocu; then grant Accessibility and Screen Recording (ocu doctor)
```

Node.js 18+ is needed by both `ocu` and the helper. The default installer (`scripts/install.sh`) leaves this plugin out.

## Commands

| Command | What it does |
| -- | -- |
| `muse send [--chat <name>] --text <text>` | Selects the chat, discards a draft in its composer, types, presses Return and confirms that the chat's composer cleared, with Muse answering or the text counted in the chat. `--text-file <path\|->` reads the text from a file or stdin. `--wait <s>` waits for Muse to finish answering first. Text over 4000 characters, a file that is not valid UTF-8, text with a control character other than a newline, and a run too long for ocu's time cap are refused; the error names what to cut. |
| `muse check [--chat <name>]` | Selects the chat and reports the composer state, typing nothing. It takes no `--wait`. |

Every command prints one JSON object with `ok`, `exit` and `status`; a run that reached Muse adds `front_before` and `front_after`, except one ended by a signal, whose phase-based result carries no front fields. `--help` prints the plain usage text. The exit codes are in `skills/muse/SKILL.md`.

## Boundaries

- The helper never launches Muse and never brings its window forward. A locked Mac is opened through ocu Locked Use where it is available, and the run leaves it unlocked until the Mac's own auto-lock closes it again. Right after the session opens, an AX read can fail once; the run retries its first read-only reads briefly (before any click) and refuses only if they keep failing. When Locked Use reports that it could not observe the session becoming unlocked and the run did nothing yet, the helper wakes the display again and runs once more; a second failure is reported.
- It refuses while Muse is the frontmost app, or while the front app cannot be read, before every click and key it presses in the chat; the clearing pair (Select All, then Backspace) shares one guard before Select All, with only a caller check between the two keys. That is the whole guard against a person's own typing: it does not detect a person who brings desktop Muse forward, types and leaves again during a run. choi set this condition: "데스크탑은 포커싱만 나가있어도 충분합니다 동시에 데스크탑 뮤즈 앱에 입력할 일은 거의 없습니다" (focus being elsewhere on the desktop is enough; he almost never types into desktop Muse at the same time).
- A chat name must be unique among the sidebar rows Muse renders; a chat scrolled out of view in the sidebar is not seen, so `chat_not_found` and the uniqueness check cover only rendered rows. Two or more rendered rows for the name refuse with exit 10, with the chat already open or not; with it open, a rendered row for the name that shows unread updates refuses too, since the open chat's own row carries no unread badge; a row's unread and options suffixes are ignored when matching it. A page URL that cannot be read before switching refuses the switch (exit 4).
- The target chat's composer is always cleared before typing, so text already in it is discarded (choi: "이미 글이 있다면 지우고 보내겠습니다."); after switching chats it first waits for the composer's state to hold steady for about 1.5 s, since a saved draft can render late. The JSON's `clear_attempted`, `cleared` and `draft_seen` say whether the clear ran, whether the composer then read empty, and whether a draft was seen before it; a run that ends without its own result (time limit, interruption) carries them too. A composer that does not settle after switching is refused with nothing typed, and an answer that starts while it settles is waited out within `--wait`. Text that does not clear is refused with nothing typed. Only text is read from the composer, through its title: an attachment left in the composer is not detected, and the clear removes text only. It never switches away from another chat whose composer holds a draft.
- One command at a time across the Mac: a kernel lock (`lockf`) on `~/.local/state/muse/muse.lock`, the same path for every caller, serializes runs and is released when its process ends.
- The typed text cannot be read back before Return, so a keystroke that took effect twice or not at all is not caught.
- Trailing newlines are dropped as framing, from `--text` and `--text-file` alike.
- A caller that interrupts the run (SIGINT, SIGTERM, SIGHUP) gets the run's process group killed and a JSON report decided by the phase. A caller killed outright cannot be handled: the driver checks that its caller is still alive before every click and key, and presses no further key once it is gone.
- It expects Muse's main window to be its only window: keys go to the app's key window, which a second window could be.
- A chat whose Accessibility tree outgrows ocu's query budget (5,000 nodes, 2 s) makes the composer and sidebar reads refuse with exit 9 `query_truncated` rather than guess. A long message that ocu reports as a bounded field does not count as that, for the composer or the sidebar read (a field over 1000 code units cannot exactly match a short chat name).
- Before each line break the helper checks that the time left covers the rest of the text, its breaks and the confirmation; if not, it stops before the break (exit 6 `budget_exhausted`, or 7 once an earlier break was pressed). Return is pressed only while the confirmation window and a margin still fit, by the same rule.
- Every external wait is bounded: each preflight call (`ocu --version`, `ocu locked-use status`, `lsappinfo`) by its own timeout, the lock 60 s, and the `ocu js` run by its budget (60 s, the wait, and a cost per character and per line break); a run stopped at its limit is killed with its whole process group and still prints JSON, decided by how far the driver got. An action already handed to ocu's shared app agent, which runs outside that group, may still finish after the lock is released. On a locked Mac a `caffeinate -u -t` sized to the lock wait and the run, and ended with it, keeps the display on.
- The UI labels it reads are Muse's Korean ones; another app language needs the constants at the top of `scripts/driver.mjs` changed.

## Checks

```bash
muse/scripts/check.sh   # offline: syntax and the argument errors that exit before Muse is reached
```
