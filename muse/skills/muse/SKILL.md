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
- Muse's UI language is Korean: the helper reads Muse's Korean labels.
- On a locked Mac the run opens the session through ocu Locked Use and leaves it unlocked until the Mac's own auto-lock.

## Which path reaches Muse

- A message sent here posts in Muse as choi (`나:`) and starts a Muse turn at once: Muse reads it as choi's own words. Send it only where choi directed this message to Muse, or a contract he set up for the work covers it (`consent-tiers.md`).
- A handoff that can wait for Muse's scheduled run, or that Muse should read as data under its standing rules, goes through aiward's `~/agent-relay/to-muse/` path instead (aiward README §"외부 에이전트의 길 (agent-relay)"): ask aiward to leave it with `leave_for_agent`.
- Do not drive Muse with other ocu input while the helper runs.

## Running

- Run it as one Bash call with `timeout: 600000`, the text on stdin through a quoted heredoc, which the shell leaves as written: `"${CLAUDE_PLUGIN_ROOT}/scripts/muse" send --text-file - <<'MUSE_TEXT_END'`, the text, then `MUSE_TEXT_END` on its own line; pick another delimiter when the text holds that line.
- `--text '<text>'` in single quotes fits text with no single quote; a double-quoted `--text` lets the shell expand `$`, backticks and `\`.
- `--chat '<sidebar name>'` picks another chat than "To Muse".
- `--chat '기본 채팅'` is the main thread, a path not yet run against Muse.
- The run prints one JSON object; its `status` and the exit code decide what follows.
- Send the text as it is: add no sender label such as `[Claude Code]`.
- `check [--chat '<name>']` selects the chat and reports `composer_state` without typing.
- `--wait <seconds>` (send only) waits that long for Muse to finish an answer before giving up with `composer_busy`.
- The helper refuses while Muse is the frontmost app, or while the front app cannot be read; it does not guard against a person typing into desktop Muse during a run.
- The target chat's composer is always cleared before the message is typed, so text already in it is discarded; after switching chats the helper first waits for the composer to settle. The JSON's `clear_attempted`, `cleared` and `draft_seen` say whether the clear ran, whether the composer then read empty, and whether a draft was seen; they are also present when the run ends without its own result.
- An attachment left in the target chat's composer is neither detected nor cleared, and goes out with the message.
- A chat name must be unique among the sidebar rows Muse renders; a chat scrolled out of view is not seen. Rows are matched by name, ignoring Muse's unread and options suffixes. Two or more rendered rows for the name refuse (exit 10), with the target chat open or not; with it open, a rendered row for the name that shows unread updates also refuses, since it is another chat.

## Exit codes

- 0 — `sent` (send): after Return the selected chat's composer no longer held the draft, and Muse was answering or the text was counted in the chat by complete queries. The typed text is not read back, so a doubled or dropped keystroke is not caught; `landed` is best-effort and may be null after a real send. `selected` (check): the chat is open; `composer_state` says what its composer holds.
- 2 — `usage`: fix the arguments — valid UTF-8 text up to 4000 characters with no control character but newlines, one of `--text` / `--text-file`, within ocu's 300 s cap.
- 4 — `selection_failed`: nothing typed; the chat did not open, the open chat changed after it was selected, or the open page's URL could not be read. Report the JSON.
- 5 — nothing typed. `composer_busy` from `send`: Muse is answering (retry with `--wait`), the target composer's text would not clear, the composer did not settle after switching (retry), or the chat open before switching holds a draft (leave it; ask choi). From `check`, which returns `selected` even while Muse answers in the chat already open, it means the helper could not switch away from a chat that was answering or held a draft (retry later). `muse_in_front`: Muse is the frontmost app or the front app could not be read (choi may be using it; retry later). `lock_busy`: another session holds the helper (retry later).
- 6 — `draft_not_seen` (Muse started answering while typing included), `muse_in_front_after_typing`, `typing_failed`, `budget_exhausted` (the time left would not cover a line break, the rest and the confirmation, or the confirmation before Return): no line break and no Return was pressed; the composer may hold the typed text, so look before retrying.
- 7 — `send_unconfirmed`: a line break or Return may have submitted text, and delivery is uncertain; every failure from the first line break on ends here, and so do Muse answering or the draft reading empty after a line break. Do not send again; `check`, then look for the text in the chat.
- 9 — nothing typed; act on `reason`. `unavailable`, `screen_locked`, `muse_not_running` (these two need a person), `composer_not_found`, `query_truncated`, `budget_exhausted` (before typing), `ocu_error`, `ocu_failed`, `helper_error`, `interrupted` (a signal ended the run before typing).
- 10 — `chat_not_found`, `chat_not_unique`: the sidebar must hold exactly one chat with that name. Ask choi.
