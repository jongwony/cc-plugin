# muse

Any Claude Code session on this Mac sends a message into a chat of the Muse app (Meta, `com.meta.endo`). The default chat is the side chat "To Muse". The message posts as the Mac's user (`나:`) and Muse answers it at once.

Muse has no programmatic way in: no URL scheme that takes text, no Services, App Intents, Shortcuts or local socket, and the chats live on `muse.ai`. The helper therefore drives the Muse window through [open-computer-use](https://www.npmjs.com/package/open-computer-use) (`ocu`), in the background, in one `ocu js` session per command.

## Lifecycle

```mermaid
flowchart TD
  P[preflight: ocu present, screen lock, Muse running, Muse not in front] -->|Muse in front| X5F[exit 5 muse_in_front]
  P --> L[kernel lock via lockf, 60 s]
  L -->|held by another run| X5L[exit 5 lock_busy]
  L --> S{composer heading names the target chat?}
  S -->|no| O{open chat's composer empty?}
  O -->|draft or Muse answering| X5O[exit 5 composer_busy, nothing clicked]
  O -->|yes| U{exactly one sidebar button titled the chat?}
  U -->|no, or query stopped early| X10[exit 10 / exit 9]
  U -->|yes| C[Muse still behind? sky_click the sidebar button] --> S2{target within 6 s?}
  S2 -->|no| X4[exit 4 selection_failed]
  S2 -->|yes| E
  S -->|yes| E{composer empty?}
  E -->|draft or Muse answering| X5[exit 5 composer_busy, nothing typed]
  E -->|yes| G{same thread URL, Muse still behind?}
  G -->|no| X4G[exit 4 / exit 5, nothing typed]
  G -->|yes| B[count a fragment of the text until the count holds] --> G2{still empty, same thread URL, Muse still behind, budget left for typing?}
  G2 -->|no| X4G
  G2 -->|yes| T[sky_click composer, type with sky_key, shift+Return between lines]
  T --> D{draft shown, same thread URL, Muse still behind?}
  D -->|no| X6[exit 6, Return not pressed]
  D -->|yes| R[Return] --> V{within 15 s: count rose, composer no longer holds the draft, same thread URL?}
  V -->|yes| OK[exit 0 sent]
  V -->|no, or any failure after Return| X7[exit 7 send_unconfirmed, do not resend]
```

The composer's Accessibility title says which chat is open (`Message in <chat> 파일 첨부 메시지 받아쓰기` for a side chat, `메시지 보내기 파일 첨부 메시지 받아쓰기` for the main thread) and what it holds; the helper compares that whole first line. A second line `보내기` means a draft, `중지` means Muse is answering, and both mean a draft while Muse answers. With a chat open, its own sidebar row is not exposed under its bare name, so the sidebar is read only when switching chats. The typed text itself is not exposed, so arrival is confirmed by three signals together, read in the same poll: the count of a fragment of the text rose, the composer no longer holds the draft, and the page is still the thread selected at the start. The fragment comes from the first line that leaves a plain run of 4 or more characters once list and quote markers, URLs and markdown markers are cut out (along with bare domains and email addresses, which Muse may turn into links), with whitespace collapsed, up to 120 characters. Other lines are not checked.

## Install

```bash
claude plugin install muse@cc-plugin
npm i -g open-computer-use   # ocu; then grant Accessibility and Screen Recording (ocu doctor)
```

Node.js 18+ is needed by both `ocu` and the helper. The default installer (`scripts/install.sh`) leaves this plugin out.

## Commands

| Command | What it does |
| -- | -- |
| `muse send [--chat <name>] --text <text>` | Selects the chat, refuses a busy composer, types, presses Return and confirms the text appeared. `--text-file <path\|->` reads the text from a file or stdin. `--wait <s>` waits for Muse to finish answering first. Text over 4000 characters, text with a control character other than a newline, and a run that would not fit ocu's 300 s cap are refused; the error names what to cut. |
| `muse check [--chat <name>]` | Selects the chat and reports the composer state, typing nothing. |

Every command prints one JSON object with `ok`, `exit` and `status`; a run that reached Muse adds `front_before` and `front_after`. `--help` prints the plain usage text. The exit codes are in `skills/muse/SKILL.md`.

## Boundaries

- The helper never launches Muse and never brings its window forward. A locked Mac is opened through ocu Locked Use where it is available.
- It refuses while Muse is the frontmost app, or while the front app cannot be read, before clicking, before typing and again before Return. That is the whole guard against a person's own typing: it does not detect a person who brings desktop Muse forward, types and leaves again during a run. choi set this condition: "데스크탑은 포커싱만 나가있어도 충분합니다 동시에 데스크탑 뮤즈 앱에 입력할 일은 거의 없습니다" (focus being elsewhere on the desktop is enough; he almost never types into desktop Muse at the same time).
- A chat name must be unique in the sidebar. When the target chat is already open the helper cannot check that, since the open chat's row is not exposed under its bare name.
- It never clears or replaces text already in a composer, and never switches away from a chat whose composer holds a draft.
- A failure after Return reports exit 7, never exit 9, so a caller does not resend.
- One command at a time across the Mac: a kernel lock (`lockf`) on `~/.local/state/muse/muse.lock`, the same path for every caller, serializes runs and is released when its process ends.
- The typed text cannot be read back before Return, so a keystroke that took effect twice or not at all is not caught; arrival is confirmed by a fragment of one line.
- It expects Muse's main window to be its only window: keys go to the app's key window, which a second window could be.
- A chat whose Accessibility tree outgrows ocu's query budget (5,000 nodes, 2 s) makes the helper refuse with exit 9 `query_truncated` rather than guess. A long message that ocu reports as a bounded field does not count as that.
- Every external wait is bounded: `ocu --version` 10 s, `ocu locked-use status` 15 s, the lock 60 s, and the `ocu js` run by its budget; a run stopped at its limit still prints JSON, decided by how far the driver got. On a locked Mac a `caffeinate -u` tied to the run keeps the display on.
- The UI labels it reads are Muse's Korean ones; another app language needs the constants at the top of `scripts/driver.mjs` changed.

## Checks

```bash
muse/scripts/check.sh   # offline: syntax and the argument errors that exit before Muse is reached
```
