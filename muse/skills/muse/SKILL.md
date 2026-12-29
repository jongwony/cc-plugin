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
- On a locked Mac the run opens the session through ocu Locked Use, which from its version 1.1.5 on locks the Mac again as the run ends. What follows a run, another run or the look at the chat, opens it anew, once `ocu locked-use status --json` reads locked or 30 s have passed without that. For the look, turn the display on (`caffeinate -u -t 120`, detached; wait 2 s) and make all its calls in one `ocu js` run, with `cua.getApp("com.meta.endo", { initialState: false })`, which raises no window.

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

- `sent` is the helper's reading of the screen, not proof of delivery, and neither is the message's text in the chat: Muse draws it before its server has taken it, and writes `아직 전송 중` 5 s after drawing it, then `전달 확인되지 않음`, under one that was not taken. As soon as the run has ended, before Muse's answer pushes the message out of view, read the chat yourself, acting on nothing: ocu's `query` on `com.meta.endo`, once for a few words from the message's beginning and once for a few from its end, each from inside one line and free of link and markdown. `query` finds only what is on screen, within the first 1000 characters of an element; read the end of a longer paragraph with `getAXState` and `textLimit: "max"`. About 10 s after the look that found the message, when Muse has had time to write one, look again: query the message's beginning and both labels, `아직 전송 중` first, with `max_nodes` 5000 (`maxNodes` in `ocu js`); only a query whose `stop_reason` is `complete` or `text_limit` shows that there is none. Report the message delivered only when both ends stood in the chat itself, not in the composer, and the second look finds it there with neither label under it, or finds Muse's answer to it. An older copy of the same text is not this message.
- Not finding the message means not seen, not undelivered: look once more, tell choi what was and was not seen, and do not send again, after exit 7 either. Muse's answer to this message shows that it was taken, though not that it arrived whole.

## Exit codes

- 0 — `sent` (send): the helper saw the message leave the composer and, once Muse had had time to write one, neither label under it; §After a send says what that is worth. `landed` is best-effort and may be null after a real send. `selected` (check): the chat is open; `composer_state` says what its composer holds.
- 2 — `usage`: fix the arguments — valid UTF-8 text up to 4000 characters with no control character but newlines and not starting with `/` (put words before it; ask choi where choi gave the exact wording or meant a Muse command), one of `--text` / `--text-file`, `--wait` within its limit.
- 4 — `selection_failed`: composer unchanged; the chat did not open, the open chat changed after it was selected, or the open page's URL could not be read. Report the JSON.
- 5 — composer unchanged. `composer_busy` from `send`: Muse is answering in the target chat (retry with `--wait`), or the composer did not settle (retry); from `check`: the composer did not settle (retry). `lock_busy`: another session holds the helper (retry later).
- 6 — `draft_not_seen` (the composer did not show the text or its send button, the open chat changed, or Muse started answering), `typing_failed`, `budget_exhausted`: the send button was not pressed; the composer may hold the text, which the next `send` replaces.
- 7 — `send_unconfirmed`: the send button was or may have been pressed, and delivery is uncertain. `muse_shows`, where present, is the label Muse shows for this message, or possibly for an older one in view; with `전달 확인되지 않음` too it may have arrived, so leave Muse's `다시 시도` button to choi. Look at once as §After a send says; where another chat is open, `check` with the same `--chat` opens the right one first.
- 9 — composer unchanged; act on `reason`, but never ask for the Mac to be unlocked, even where it says to: a run the lock stopped waits, and is made again later and once choi has unlocked the Mac. `unavailable`, `screen_locked` (what `blockers` names is choi's act), `muse_not_running` (starting Muse brings it to the front: ask choi, then run `open -g -b com.meta.endo` while choi has the Mac unlocked, and run again), `muse_not_connected` (the side chats still stood as loading 10 s after the run's click on the composer, as they do while Muse has no connection to its server: run again, then look at the network and report it), `composer_not_found`, `query_truncated`, `budget_exhausted` (before the text was set), `ocu_error`, `ocu_failed`, `helper_error`, `interrupted` (a signal ended the run before the text was set).
  - `ocu_error` whose `reason` says the target "no longer belongs to its window": run again. Where the second run says the same, Muse's page is probably cut off from its window, as seen once on a Muse started while the Mac was locked: ask and start as for `muse_not_running`, quitting Muse in the ordinary way just before.
- 10 — `chat_not_found`, `chat_not_unique`: the sidebar must hold exactly one chat with that name. Ask choi.
