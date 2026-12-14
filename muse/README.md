# muse

Any Claude Code session on this Mac sends a message into a chat of the Muse app (Meta, `com.meta.endo`). The default chat is the side chat "To Muse". The message posts as the Mac's user (`나:`) and Muse answers it at once.

Muse has no programmatic way in: no URL scheme that takes text, no Services, App Intents, Shortcuts or local socket, and the chats live on `muse.ai`. The helper therefore drives the Muse window through [open-computer-use](https://www.npmjs.com/package/open-computer-use) (`ocu`), in the background, in one `ocu js` session per command.

## Lifecycle

```mermaid
flowchart TD
  P[preflight: ocu present, screen lock, Muse running] --> L[machine-wide lock]
  L --> S{composer names the target chat?}
  S -->|no| C[sky_click the sidebar button titled exactly the chat] --> S2{target within 6 s?}
  S2 -->|no| X4[exit 4 selection_failed]
  S2 -->|yes| E
  S -->|yes| E{composer empty?}
  E -->|draft or Muse answering| X5[exit 5 composer_busy, nothing typed]
  E -->|yes| B[count the text's first line in the chat] --> T[sky_click composer, type with sky_key, shift+Return between lines]
  T --> D{composer shows a draft, still the target?}
  D -->|no| X6[exit 6 draft_not_seen, Return not pressed]
  D -->|yes| R[Return] --> V{count rose within 15 s?}
  V -->|yes| OK[exit 0 sent]
  V -->|no| X7[exit 7 send_unconfirmed, do not resend]
```

The composer's Accessibility title says which chat is open (`Message in <chat> 파일 첨부 …` for a side chat, `메시지 보내기 …` for the main thread at `https://muse.ai/`) and what it holds. A second line `보내기` means a draft, and `중지` means Muse is answering. The typed text itself is not exposed, so arrival is confirmed by counting the text in the chat before and after.

## Install

```bash
claude plugin install muse@cc-plugin
npm i -g open-computer-use   # ocu; then grant Accessibility and Screen Recording (ocu doctor)
```

Node.js 18+ is needed by both `ocu` and the helper. The default installer (`scripts/install.sh`) leaves this plugin out.

## Commands

| Command | What it does |
| -- | -- |
| `muse send [--chat <name>] --text <text>` | Selects the chat, refuses a busy composer, types, presses Return and confirms the text appeared. `--text-file <path\|->` reads the text from a file or stdin. `--wait <s>` waits for Muse to finish answering first. Text over 4000 characters is refused. |
| `muse check [--chat <name>]` | Selects the chat and reports the composer state, typing nothing. |

Every command prints one JSON object with `ok`, `exit`, `status`, `front_before` and `front_after`. The exit codes are in `skills/muse/SKILL.md`.

## Boundaries

- The helper never launches Muse and never brings its window forward. A locked Mac is opened through ocu Locked Use where it is available.
- It never clears or replaces text already in the composer.
- One command at a time across the Mac: a lock in `~/.local/state/muse/` (`MUSE_STATE_DIR` overrides) serializes runs, and a lock left by a dead process is taken over.
- The UI labels it reads are Muse's Korean ones; another app language needs the constants at the top of `scripts/driver.mjs` changed.

## Checks

```bash
muse/scripts/check.sh   # offline: syntax and the argument errors that exit before Muse is reached
```
