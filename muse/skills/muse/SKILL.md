---
name: muse
description: >
  Send a message into a chat of the macOS Muse app (Meta), by default the side
  chat "To Muse", from this session in the background, and confirm it arrived.
  Use when the user asks this session to tell, send to, or post in Muse
  ("Muse에 보내", "To Muse에 남겨", a Muse side chat name).
---

# muse

## Prerequisites

- macOS with Muse (`/Applications/Muse.app`, `com.meta.endo`) running, its main window on screen in the current Space and no other Muse window open; the helper does not launch it.
- `ocu` (open-computer-use) on PATH: `npm i -g open-computer-use`, then `ocu doctor` to grant Accessibility and Screen Recording.
- Node.js 18+ (`brew install node`).

## Which path reaches Muse

- A message sent here posts in Muse as choi (`나:`) and starts a Muse turn at once: Muse reads it as choi's own words. Send it only where choi directed this message to Muse, or a contract he set up for the work covers it (`consent-tiers.md`).
- A handoff that can wait for Muse's scheduled run, or that Muse should read as data under its standing rules, goes through aiward's `~/agent-relay/to-muse/` path instead (aiward README §"외부 에이전트의 길 (agent-relay)"): ask aiward to leave it with `leave_for_agent`.
- Do not drive Muse with other ocu input while the helper runs.

## Running

- One Bash call with `timeout: 450000`. Pass the text on stdin through a quoted heredoc, which the shell leaves as written: `"${CLAUDE_PLUGIN_ROOT}/scripts/muse" send --text-file - <<'MUSE_TEXT_END'`, the text, then `MUSE_TEXT_END` on its own line; pick another delimiter when the text holds that line. `--text '<text>'` fits text with no single quote; a double-quoted `--text` lets the shell expand `$`, backticks and `\`. `--chat '<sidebar name>'` picks another chat; `기본 채팅` is the main thread. It prints one JSON object; `status` and the exit code decide.
- Send the text as it is: add no sender label such as `[Claude Code]`.
- `check [--chat '<name>']` selects the chat and reports `composer_state` without typing.
- `--wait <seconds>` waits that long for Muse to finish an answer before giving up with `composer_busy`. A run that would not fit ocu's 300 s cap exits 2, with the fix in `reason`.
- The helper refuses while Muse is the frontmost app, or while the front app cannot be read; it does not guard against a person typing into desktop Muse during a run.
- A chat name must be unique in Muse's sidebar; with that chat already open the helper cannot check it.
- `front_before` / `front_after` name the frontmost app around the run; Muse is not brought forward.

## Exit codes

- 0 — `sent` (send): the fragment `needle` appeared in the selected chat and its composer cleared; `landed` is the chat text it matched. The typed text is not read back, so a doubled or dropped keystroke is not caught. `selected` (check): the chat is open; `composer_state` says what its composer holds.
- 2 — `usage`: fix the arguments — text up to 4000 characters with no control character but newlines, one of `--text` / `--text-file`, within ocu's 300 s cap.
- 4 — `selection_failed`: nothing typed; the chat did not open, or the open chat changed after it was selected. Report the JSON.
- 5 — nothing typed. `composer_busy`: a draft is in a composer (leave it; ask choi), or Muse is answering (retry with `--wait`). `muse_in_front`: Muse is the frontmost app or the front app could not be read (choi may be using it; retry later). `lock_busy`: another session holds the helper (retry later).
- 6 — `draft_not_seen` (Muse started answering while typing included), `muse_in_front_after_typing`, `typing_failed`: Return was not pressed; the composer may hold the typed text, so look before retrying.
- 7 — `send_unconfirmed`: Return may have been pressed and delivery is uncertain. Do not send again; `check`, then look for the text in the chat.
- 9 — nothing typed; act on `reason`. `unavailable`, `screen_locked`, `muse_not_running` (these two need a person), `composer_not_found`, `query_truncated`, `budget_exhausted`, `ocu_error`, `ocu_failed`, `helper_error`.
- 10 — `chat_not_found`, `chat_not_unique`: the sidebar must hold exactly one chat with that name; ask choi.
