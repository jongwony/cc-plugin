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

- macOS with Muse (`/Applications/Muse.app`, `com.meta.endo`) running and its main window on screen in the current Space; the helper does not launch it.
- `ocu` (open-computer-use) on PATH with Accessibility and Screen Recording granted, and Node.js 18+.

## Which path reaches Muse

- A message sent here posts in Muse as choi (`나:`) and starts a Muse turn at once: Muse reads it as choi's own words. Send it only where choi asked for the message to go to Muse, or its content is what choi would send himself.
- A handoff that can wait for Muse's scheduled run, or that Muse should read as data under its standing rules, goes through aiward's `~/agent-relay/to-muse/` path instead (aiward README §"외부 에이전트의 길 (agent-relay)"): ask aiward to leave it with `leave_for_agent`.
- Nothing programmatic reaches Muse; the helper is the only path from a session, and it drives the window through ocu. Do not drive Muse with other ocu input while it runs.

## Running

- One Bash call: `"${CLAUDE_PLUGIN_ROOT}/scripts/muse" send --text "<text>"`, or `--text-file <path|->` for text with newlines or quotes. `--chat "<sidebar name>"` picks another chat; `기본 채팅` is the main thread. It prints one JSON object; `status` and the exit code decide.
- Send the text as it is: add no sender label such as `[Claude Code]`.
- `check [--chat <name>]` selects the chat and reports `composer_state` without typing.
- `--wait <seconds>` waits that long for Muse to finish an answer in the chat before giving up with `composer_busy`.
- `front_before` / `front_after` name the frontmost app around the run; Muse is not brought forward.

## Exit codes

| Exit | Status | Next |
| -- | -- | -- |
| 0 | sent, selected | done; `landed` is the text the chat now shows |
| 2 | usage | fix the arguments; text is capped at 4000 characters |
| 4 | selection_failed | the chat did not open; report the JSON |
| 5 | composer_busy, lock_busy | nothing typed: a draft is in the composer (leave it; ask choi), Muse is answering (retry with `--wait`), or another session holds the helper (retry later) |
| 6 | draft_not_seen | Return was not pressed; the composer may hold the typed text, so look before retrying |
| 7 | send_unconfirmed | do not send again; `check`, then look for the text in the chat |
| 9 | unavailable, screen_locked, muse_not_running, composer_not_found, query_truncated, ocu_error, ocu_failed | act on `reason`; `screen_locked` and `muse_not_running` need a person |
| 10 | chat_not_found, chat_not_unique | the sidebar must hold exactly one chat with that name; ask choi |
