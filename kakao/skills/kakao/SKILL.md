---
name: kakao
description: >
  Open, read, draft, send and screenshot one macOS KakaoTalk chat room window from
  this session in the background, while other sessions work other rooms in parallel.
  Use when the user asks this session to talk in, watch, or send to a KakaoTalk
  chat room ("카톡 방", "카카오톡으로 보내", a chat room title).
---

# kakao

## Prerequisites

- macOS with KakaoTalk running and its main window open (it holds the chat list a closed room is opened from).
- `swiftc` on PATH (`xcode-select --install`); the helper builds itself on first run.
- Accessibility permission for the terminal app that runs Claude Code (System Settings → Privacy & Security → Accessibility). Screen Recording for that app enables `shot` and the title cross-check (`cg_cross_check`).
- For a locked Mac and for `full`: `ocu` with Node.js (`npm i -g open-computer-use`), and for a locked Mac its Locked Use, which the person enables (`ocu locked-use enable`).

## Running

- Every command is one Bash call: `"${CLAUDE_PLUGIN_ROOT}/scripts/kakao" <command> --room "<title>" [--window <id>] ...`. It prints one JSON object; `status` and the exit code say what happened.
- On a locked Mac the same call turns the display on, opens the lock through ocu for that one command and lets the Mac lock again. That can take minutes while another session holds the Mac open: give the call a long timeout. Nothing goes before it or beside it: no `caffeinate`, no ocu run. An OCU step of your own opens the lock itself, but needs the display on first: `caffeinate -u -t 120`, detached, then 4 s.
- Run one command at a time for the room and read its JSON before the next.
- Text with newlines or quotes goes through `--text-file <path>` (or `--text-file -` with stdin) instead of `--text`.

## Which path reaches KakaoTalk

- The helper (Swift AX on one window) is the path wherever it reaches; OCU covers only the steps the helper cannot do.
- This app's boundary — helper: find the room's row in the chat list and scroll it into view (`locate`), bind, read, draft, send, clear, capture (`shot`), a cut message in full (`full`). OCU: switching the main window to its chat tab, naming and double-clicking that row to open a closed room, read-only looks when a handshake is incomplete, and reading a room that has no input field.
- OCU input of your own on a chat window — click, set_value, type_text, press_key — is outside the boundary, as are keyboard events, AppleScript and raising a window: they act on whichever window has focus and break the other rooms. So is OCU `get_app_state`: when it finds no focused window or cannot capture one, it activates KakaoTalk and raises its windows.

## Opening a room

- `locate --room "<exact title>"` returns `already_open` with `window_id` when the room's window is open; go to Binding a room.
- `status: "located"`: the row is in view and this session holds the app-wide open lease until its handshake (`lease_seconds`). Next, with no other step between them:
  1. OCU `query` on `com.kakao.KakaoTalkMac` with the returned `query` fields (`window_id` = the main window, `text` = the room, `exact: true`). Go on only when it returns exactly one match with role `AXStaticText`; otherwise stop and run `locate` again.
  2. OCU `click` on that app with `element_index` = that match's `index`, `click_method: "sky_click"`, `click_count: 2`. It acts on that element of the main window, not on a coordinate or on whichever window is key, and opens the room without raising KakaoTalk or taking focus.
  3. `handshake --room` the same title; its exact-title check confirms the room that opened. An exit 10 there with no window carrying the title means nothing opened: run `locate` again.
- `chat_tab_not_showing` (exit 9): switch the tab, then run `locate` again. OCU `query` on the app with `window_id` = the returned `main_window_id` and `role: "AXButton"`; take the one match whose `identifier` is `chatrooms` and `click` it with `element_index`, `click_method: "sky_click"`, `click_count: 1`.
- `open_busy` (exit 5): another session is opening a room; retry after `retry_after_seconds`.

## Binding a room

- This session works one room. `read --room "<exact window title>"` without `--window` binds it by itself, and so does `full`. For anything else `handshake --room "<exact window title>"` binds it; keep `room` and `window_id` from the JSON and pass both to `draft`, `send`, `clear`, `shot` and a later `read`.
- Exit 3 (`handshake_incomplete`): `missing` names the element the helper could not settle and `candidates` lists what it saw. Look at that window with OCU `query` on the returned `window_id` (with none returned, report the JSON), then rerun `handshake` with `--send-label <label>`, `--input-identifier <id>` or `--list-identifier <id>`. The hints are stored for the room.
- Exit 9 `screen_locked`: the lock could not be opened, for the `reason` given, or fell while the command ran. Run the command once more; if it ends the same way, go on with other work, without asking anyone to unlock the Mac, and run it again later. Once the Mac reads unlocked, make one OCU `query` on the app and then run it: a refusal by ocu can last until ocu is called on the unlocked Mac. Where it is still undone at the end, report it with the `reason`.
- A channel room (알림톡 from a business, e.g. a bank) has no input field: `handshake` exits 3 with `missing: ["input"]` and no hint settles it, so the helper cannot bind or `read` it. Read it with OCU `query` on that window (`window_id`, `role: "AXTextArea"`); each bubble's text is the match's `value`. Only bubbles the window has rendered are returned, and the Mac app holds an alimtalk's text only if it arrived while this Mac was signed in — the rest show "알림톡 도착 / 모바일에서 확인해 주세요." and their text is on the phone only.
- When the helper cannot do something, or the step an exit names ends in the same exit again, report its JSON.

## Sending and reading

- Default: `send --text <text>` drafts, verifies, presses the window's send button and confirms the text appeared. It waits out the room's minimum interval itself (`waited_seconds`; default 20 s, `KAKAO_MIN_INTERVAL`). `status: "sent"` decides; `press_reported: false` beside it only means the app answered the press with an error.
- The text of a `draft`, or of a `send` that did not end in `sent`, may be in the box, or a person may have sent it since. Before sending the same text again, `read` and look for it.
- Draft for a person to approve: `draft --text <text>`, wait for the person, then `send` without `--text`. Exit 8 `draft_changed` means that the box holds other text, such as the person's edit, and its `edited_id` names that text. Show the person the box (`shot`); once the person approves it after this exit, `send --accept-edited <edited_id>` sends it and no other. `clear` removes a draft this tool placed.
- `read` returns `messages` (oldest first; `text` is the message, `labels` the counters, times and names beside it) and a `marker`; pass the marker back as `--after` for the rows after it.
- `status: "partial"`: `unanswered_rows` rows did not answer. Each stands in its place in `messages` with `unanswered: true` and no text: say that a message may be missing there. The marker stands before the first of them, so `read --after` asks for it again, and gives the rows after it a second time; with no row before it there is no marker, so read without `--after`.
- `read` sees only the rows the window has loaded, around what is on screen; history beyond them is out of reach. Read often enough that new rows arrive before older ones leave.
- `more: "newer"`: read again with the returned marker for the rest; where a row that does not answer holds the marker back, raise `--limit`. `more: "older"`: loaded rows beyond `--limit` were left out; raise `--limit`.
- `marker_found: false`: the marker's place among the loaded rows is not certain, so all of them come back, whatever `--limit` says: some may have come back before, and others may have been missed in between; say what stays uncertain about which rows are new. Rarely, a new message is missed without this sign: where the loaded list is one row, or a short one that begins and ends alike, and the new list looks the same. With `list_jumped: true` the newest time among them is earlier than the marker's, so they may all be older rows.
- `truncated: true`: the text ends in "…". With a `cut_id` it is a long message that the bubble cuts: `full --room <title> --cut <cut_id>` gives its whole `text` (where messages show the same text, it may be another one's), in the background, by opening KakaoTalk's own window for it and closing it again (`viewer_closed: false`: it may still be open). Without a `cut_id` nothing more of it can be reached: do not read the room again for it.
- `full`, like opening a closed room, clicks in KakaoTalk and can show the room's messages as read to the other people in it. `read` clicks nothing; whether opening the lock can do it is not known. Where the room may hold messages the user has not read, ask the user before `full` and before opening it, unless they have already said to.
- `full` ends in `full_view_missing` or `full_view_not_shown` (exit 9): the message stays cut; say so, and name the `new_windows` it lists as left open.

## Showing the result

- `shot --room <title> --window <id> [--out <path.png>]` writes a PNG of the room window without raising it (also while covered or minimized) and returns `path`; give the person that path after a draft, a send or a reply so they can check the window themselves.

## Exit codes

| Exit | Status | Next |
| -- | -- | -- |
| 0 | ok, partial, drafted, sent, cleared, located, already_open, captured | continue |
| 2 | usage, out_exists | fix the arguments; for out_exists give a new `--out` path |
| 3 | handshake_incomplete | see Binding a room |
| 4 | handshake_again | rerun handshake and use the new `window_id`; `read` without `--window` and `full` are simply run again; `reason` says why |
| 5 | input_busy, person_active, input_changed, not_own_text, open_busy | leave the input as is; retry after a few seconds (open_busy: after `retry_after_seconds`); ask the person if it persists |
| 6 | draft_mismatch, send_button_disabled, clear_failed | this tool sent nothing; for draft_mismatch the box may hold text, so ask the person |
| 7 | send_unconfirmed | do not send again; `read` and look for the text before any next step |
| 8 | draft_changed, no_draft | the box does not hold the text to send. draft_changed: see draft-for-approval above; no_draft: the box is empty and no draft is on record |
| 9 | unavailable, screen_locked, signed_out, main_window_missing, main_window_minimized, main_window_offscreen, chat_tab_not_showing, chat_list_missing, row_not_visible, screen_recording_missing, capture_dir_failed, capture_failed, full_view_missing, full_view_not_shown | act on `reason`; signed_out, main_window_missing, main_window_minimized, main_window_offscreen and screen_recording_missing need the person; for chat_tab_not_showing see Opening a room, for screen_locked see Binding a room |
| 10 | room_not_unique | exactly one open window, or one chat-list row for `locate`, must carry the title; ask the person |
