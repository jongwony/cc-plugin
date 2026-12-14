# muse

Any Claude Code session on this Mac sends a message into a chat of the Muse app (Meta, `com.meta.endo`). The default chat is the side chat "To Muse". The message posts as the Mac's user (`나:`) and Muse answers it at once.

Muse has no programmatic way in: no URL scheme that takes text, no Services, App Intents, Shortcuts or local socket, and the chats live on `muse.ai`. The helper therefore drives the Muse window through [open-computer-use](https://www.npmjs.com/package/open-computer-use) (`ocu`), in the background, in one `ocu js` session per command.

## Lifecycle

```mermaid
flowchart TD
  P[preflight: ocu present, screen lock, Muse running, Muse not in front] -->|Muse in front| X5F[exit 5 muse_in_front]
  P --> L[kernel lock via lockf, 60 s]
  L -->|held by another run| X5L[exit 5 lock_busy]
  L --> U{exactly one sidebar button titled the chat?}
  U -->|no, or query truncated| X10[exit 10 / exit 9]
  U --> S{composer names the target chat?}
  S -->|no| O{open chat's composer empty?}
  O -->|draft or Muse answering| X5O[exit 5 composer_busy, nothing clicked]
  O -->|yes| C[sky_click the sidebar button] --> S2{target within 6 s?}
  S2 -->|no| X4[exit 4 selection_failed]
  S2 -->|yes| E
  S -->|yes| E{composer empty?}
  E -->|draft or Muse answering| X5[exit 5 composer_busy, nothing typed]
  E -->|yes| G{same thread URL, Muse still behind?}
  G -->|no| X4G[exit 4 / exit 5, nothing typed]
  G -->|yes| B[count a fragment of the first line until the count holds] --> T[sky_click composer, type with sky_key, shift+Return between lines]
  T --> D{draft shown, same thread URL, Muse still behind?}
  D -->|no| X6[exit 6, Return not pressed]
  D -->|yes| R[Return] --> V{within 15 s: count rose and composer no longer holds the draft?}
  V -->|yes| OK[exit 0 sent]
  V -->|no, or any failure after Return| X7[exit 7 send_unconfirmed, do not resend]
```

The composer's Accessibility title says which chat is open (`Message in <chat> 파일 첨부 …` for a side chat, `메시지 보내기 …` for the main thread at `https://muse.ai/`) and what it holds. A second line `보내기` means a draft, and `중지` means Muse is answering. The typed text itself is not exposed, so arrival is confirmed by two signals together: the count of a fragment of the text's first line in the chat rose (the longest run left once URLs and markdown markers are cut out, with whitespace collapsed, up to 120 characters), and the composer no longer holds the draft. Later lines are not checked.

## Install

```bash
claude plugin install muse@cc-plugin
npm i -g open-computer-use   # ocu; then grant Accessibility and Screen Recording (ocu doctor)
```

Node.js 18+ is needed by both `ocu` and the helper. The default installer (`scripts/install.sh`) leaves this plugin out.

## Commands

| Command | What it does |
| -- | -- |
| `muse send [--chat <name>] --text <text>` | Selects the chat, refuses a busy composer, types, presses Return and confirms the text appeared. `--text-file <path\|->` reads the text from a file or stdin. `--wait <s>` waits for Muse to finish answering first. Text over 4000 characters, text with a control character other than a newline, and a run whose budget (60 s + the wait + 60 ms per character) exceeds ocu's 300 s cap are refused. |
| `muse check [--chat <name>]` | Selects the chat and reports the composer state, typing nothing. |

Every command prints one JSON object with `ok`, `exit` and `status`; a run that reached Muse adds `front_before` and `front_after`. `--help` prints the plain usage text. The exit codes are in `skills/muse/SKILL.md`.

## Boundaries

- The helper never launches Muse and never brings its window forward. A locked Mac is opened through ocu Locked Use where it is available.
- It refuses while Muse is the frontmost app, before typing and again before Return, since a person may be typing in it.
- It never clears or replaces text already in a composer, and never switches away from a chat whose composer holds a draft.
- A failure after Return reports exit 7, never exit 9, so a caller does not resend.
- One command at a time across the Mac: a kernel lock (`lockf`) on `~/.local/state/muse/muse.lock` (`MUSE_STATE_DIR` overrides) serializes runs and is released when its process ends.
- The UI labels it reads are Muse's Korean ones; another app language needs the constants at the top of `scripts/driver.mjs` changed.

## Checks

```bash
muse/scripts/check.sh   # offline: syntax and the argument errors that exit before Muse is reached
```
