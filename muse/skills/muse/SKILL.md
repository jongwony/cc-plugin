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
- `ocu` (open-computer-use) 1.1.5 or later on PATH: `npm i -g open-computer-use`, then `ocu doctor` to grant Accessibility and Screen Recording.
- Node.js 18+ (`brew install node`).
- Muse's UI language is Korean: the helper reads Muse's Korean labels.
- On a locked Mac the run opens the session through ocu Locked Use and leaves it unlocked until the Mac's own auto-lock.

## Direct messages to Muse

- Muse shows the message as choi's own words (`나:`) and starts a turn immediately. Send only when choi asked to post this message directly to Muse or a contract he set up for the work covers that direct post (`consent-tiers.md`).
- Do not drive Muse with other ocu input while the helper runs.

## Running

- Run it as one Bash call with `timeout: 600000`, the text on stdin through a quoted heredoc, which the shell leaves as written: `"${CLAUDE_PLUGIN_ROOT}/scripts/muse" send --text-file - <<'MUSE_TEXT_END'`, the text, then `MUSE_TEXT_END` on its own line; pick another delimiter when the text holds that line.
- `--text '<text>'` in single quotes fits text with no single quote; a double-quoted `--text` lets the shell expand `$`, backticks and `\`.
- `--chat '<sidebar name>'` picks another chat than "To Muse".
- `--chat '기본 채팅'` is the main thread.
- The run prints one JSON object; its `status` and the exit code decide what follows.
- If the Bash sandbox blocks writing `~/.local/state/muse` or reaching `ocu`, run the call outside the sandbox.
- Send the text as it is: add no sender label such as `[Claude Code]`.
- `check [--chat '<name>']` selects the chat and reports `composer_state` without changing it; it returns only once the composer has settled.
- `--wait <seconds>` (send only, at most 240) waits that long for Muse to finish an answer before giving up with `composer_busy`.
- Desktop Muse is not used by a person (choi's premise); the helper is its only user and has no guard against a person using desktop Muse during a run.
- The message replaces whatever the target chat's composer holds, so a draft in it is discarded; the JSON's `draft_seen`, where present, says whether there was one.
- Chat names must be unique in the sidebar. When switching, a row matches by its exact name or the name plus Muse's unread badge and two or more rendered matching rows refuse (exit 10); an incomplete sidebar query exits 9 first; a chat scrolled out of view is not seen. With the chat already open, the helper does not check for a namesake.

## After a send

- `sent` is the helper's reading of the screen, not proof of delivery. In a later step, once the run has ended, read the chat the message went to with ocu's `query` on `com.meta.endo`, acting on nothing, for the beginning and the end of the message as Muse shows them. Report it delivered only when both stand in the chat itself, not in the composer.
- Where they do not, or after exit 7, do not send again: look once more a little later, then tell choi what was and was not seen.

## Exit codes

- 0 — `sent` (send): after the send button was pressed the selected chat's composer no longer held the draft, and either Muse started answering (`중지`) or the first line's count in the window rose, both counts from complete queries under the cap. `landed` is best-effort and may be null after a real send. `selected` (check): the chat is open; `composer_state` says what its composer holds.
- 2 — `usage`: fix the arguments — valid UTF-8 text up to 4000 characters with no control character but newlines and not starting with `/` (put words before it; ask choi where choi gave the exact wording or meant a Muse command), one of `--text` / `--text-file`, `--wait` within its limit.
- 4 — `selection_failed`: composer unchanged; the chat did not open, the open chat changed after it was selected, or the open page's URL could not be read. Report the JSON.
- 5 — composer unchanged. `composer_busy` from `send`: Muse is answering in the target chat (retry with `--wait`), or the composer did not settle (retry); from `check`: the composer did not settle (retry). `lock_busy`: another session holds the helper (retry later).
- 6 — `draft_not_seen` (the composer did not show the text or its send button, the open chat changed, or Muse started answering), `typing_failed`, `budget_exhausted`: the send button was not pressed; the composer may hold the text, which the next `send` replaces.
- 7 — `send_unconfirmed`: the send button was or may have been pressed, and delivery is uncertain. `check` with the same `--chat`, then go on as §After a send says.
- 9 — composer unchanged; act on `reason`. `unavailable`, `screen_locked`, `muse_not_running` (these two need a person), `composer_not_found`, `query_truncated`, `budget_exhausted` (before the text was set), `ocu_error`, `ocu_failed`, `helper_error`, `interrupted` (a signal ended the run before the text was set).
- 10 — `chat_not_found`, `chat_not_unique`: the sidebar must hold exactly one chat with that name. Ask choi.
