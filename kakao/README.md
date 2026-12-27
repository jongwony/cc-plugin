# kakao

Several Claude sessions work several KakaoTalk (macOS) chat rooms at the same time: one session per room window. There is no server, no shared queue and no app-wide lock. A session binds its room once with a **handshake**, then reads, drafts and sends in that window directly.

Every action goes through macOS Accessibility (AX) on that one window: set the input box's value, read it back, press that window's send button. On the room window the tool sends no keyboard events, never raises or activates a window, never clicks by coordinates and never closes a window. The one exception sits on the main window: opening a closed room is a single OCU `sky_click` double-click on its chat-list row — named by an OCU `query` on the main window's id with the exact title, never by a coordinate — after the helper's `locate` has scrolled the row into view, because the row exposes no Accessibility action that opens it. Key events and raising act on whichever window has focus, so they would break the other rooms.

## Lifecycle

```mermaid
flowchart TD
  L[locate --room title] -->|located| Q[OCU query: main window id, exact title] -->|one match| D[OCU sky_click double-click on that element] --> H[handshake --room title]
  L -->|already_open| H
  H -->|exit 0| B[room + window_id + app version stored]
  H -->|exit 3: element not settled| O[look with OCU, read-only] --> HH[handshake again with hints] --> B
  B --> R[read --after marker]
  B --> S[send --text]
  B --> DR[draft --text] --> W[a person reviews] --> S2[send]
  S2 -->|exit 8: the person edited it| A[the person approves the edited text] --> S3["send --accept-edited #lt;edited_id#gt;"]
  S --> C{text appeared and input empty?}
  S2 --> C
  S3 --> C
  C -->|yes| B
  C -->|no: exit 7| RR[read first, never resend blindly]
  S & S2 & S3 -->|exit 7 without a press| RR
  R --> B
  B -->|exit 4: window reopened, title or version changed, or an element did not answer| H
```

Each command re-checks the window before acting: the stored window id still exists, its title is still the room, the app version is unchanged, and the needed elements are there. Otherwise it stops with exit 4 and the session handshakes again.

## Install

```bash
xcode-select --install   # swiftc, if not already present
```

- Grant **Accessibility** to the terminal app that runs Claude Code (System Settings → Privacy & Security → Accessibility).
- **Screen Recording** for that app is needed for `shot`. It also lets the handshake cross-check the title against the CoreGraphics window list; without it that check reports `unreadable`, the AX check alone decides, and `shot` stops with `screen_recording_missing`.
- The helper builds itself into `~/.cache/kakao/` on first use and rebuilds when its sources change (`KAKAO_CACHE` overrides the directory).

## Commands

All commands print one JSON object with `ok`, `status`, `exit` and `command`.

| Command | What it does |
| -- | -- |
| `handshake --room <title> [hints]` | Finds exactly one KakaoTalk window with that title, its CGWindowID, the input box (value settable), the send button and the message list. Records the KakaoTalk version. |
| `read --room <title> --window <id> [--after <marker>] [--limit <n>]` | Returns message rows (oldest first) and a marker. Each row's `text` is the bubble text; counters, time labels and names go to `labels` and do not decide where the marker stands. With `--after`, only newer rows, paged forward from the oldest (`more: "newer"`); without it, the newest `--limit` loaded rows (`more: "older"` when loaded rows were left out). Where the marker's place among the loaded rows is not certain, every loaded row comes back whatever the limit, with `marker_found: false`. Only rows the window has loaded are seen; the tool never scrolls. When an element goes on leaving its read unanswered, or the Mac reads locked or the window no longer answers at the end of the read, no rows and no marker come back; `status` and `reason` say why. |
| `draft --room <title> --window <id> --text <text>` | Puts the text into an empty input box and reads it back. |
| `send --room <title> --window <id> [--text <text> \| --accept-edited <edited_id>]` | With text: draft, then press. Without: press for the draft already in the box or, where a person edited it, for the text that `edited_id` names. Then confirms the text appeared and the box emptied. |
| `clear --room <title> --window <id>` | Empties the input box only when it holds exactly the draft this tool placed. |
| `locate --room <title>` | For a closed room: takes the app-wide open lease, checks the main window is not minimized, is on a display and shows its chat tab, finds exactly one chat-list row with that title and scrolls it into view through the list's scroll-bar value. Returns the main window id and the `query` fields the opener uses; `already_open` when the room's window exists. Opens nothing. |
| `shot --room <title> --window <id> [--out <path.png>]` | Captures the bound window with `screencapture -l` without raising it, also while covered or minimized. Refuses an existing `--out` file and reports missing Screen Recording, directory and capture failures separately. |

Handshake hints, for when the defaults do not find an element: `--send-label <label>` (repeatable; default `전송`, `보내기`, `Send`), `--input-identifier <AXIdentifier>`, `--list-identifier <AXIdentifier>`.

## Exit codes

| Exit | Meaning |
| -- | -- |
| 0 | done |
| 2 | usage error |
| 3 | handshake incomplete — `missing` and `candidates` show what was not settled |
| 4 | handshake again — the window, title, version or an element changed, or an element did not answer |
| 5 | input busy — text this tool did not place, or a person is typing in that window |
| 6 | not verified — this tool sent nothing |
| 7 | send unconfirmed — the text may have gone out. Where there is a `reason`, this `send` did not press |
| 8 | draft changed — the box does not hold the text to send: this tool's draft, or the edited text that was approved. Where it holds other text, `edited_id` names that |
| 9 | unavailable — no permission, app not running, no toolchain, or the screen is locked (`screen_locked`) |
| 10 | room not unique — zero or several windows (or, for `locate`, chat-list rows) carry the title |

## Safety rules

- **No keyboard, no raising, no coordinates.** If the send button cannot be found, the send fails; it never falls back to Return. The open step clicks a named element, not a point.
- **One room opens at a time.** `locate` takes an app-wide lease that its room's handshake releases (or that expires after 60 s), so another session's scroll cannot move the row between a locate and its double-click.
- **Other people's text is left alone.** If the input box holds text this tool did not place and no approval names, or does not say what it holds, the command stops. Cleanup removes only text that matches what this tool put there (line endings unified, outer whitespace ignored); when a draft that the app took reads back wrong, the tool removes it, or, where it stays, records it so `clear` can. Text that the app does not say it took, and that reads back otherwise, is left in the box. What a person types in the moment between a draft and its read-back cannot be told from a draft that the app altered, and is removed with it.
- **A person at the keyboard wins.** If KakaoTalk is frontmost, this window is its focused window (or KakaoTalk does not answer which one is), and there was input in the last 2 seconds — or the idle time cannot be read — the command stops.
- **Sent means seen.** `send` succeeds only when the box emptied and a bubble with the text appeared below the ones that were there before the press. Rows are known by their text alone, so where the earlier ones changed, left the list or read alike meanwhile, a sent message can end as not confirmed (exit 7), and, more rarely, an older bubble with the same text can be taken for the new one.
- **No blind resend.** After exit 7 the caller reads the room first; the tool never presses twice for one call. `send` also ends in exit 7, with a `reason` and without a press, where a person may have sent the text: its draft has left the box, or the text may have come into the room while `send` waited out the interval. The rows do not say who wrote them, so another person's equal message counts too, and where the earlier rows are not found again for certain, any loaded row with the text does. Where the draft had left the box, the `send --text` after that exit 7 goes through.
- **An approval names one text.** Without `--text`, `send` presses only for this tool's own draft or for the text whose `edited_id` is passed. The approval is one given after the exit 8 that named the text: what is edited after that exit, outer whitespace aside, stays unsent, whether before the next command, during its wait or before a retry; only what a person types in the instant between the last look at the box and the press is not caught.
- **Per-room minimum interval.** `send` waits until at least 20 seconds (`KAKAO_MIN_INTERVAL`, `--min-interval`) have passed since the last send in that room, then re-checks the window and the box before pressing.
- **One room, one session.** The tool does not stop two sessions from binding the same room; that is how it is meant to be run.

## State

`~/.local/state/kakao/rooms/<hash>.json` (override with `KAKAO_STATE_DIR`): one small file per room with the window id, app version, hints, the last send time and the draft this tool placed. A `flock` on a sibling lock file serializes sends, drafts and clears in the same room; a send holds it from its first look at the window to its press. Nothing keeps running between commands.

## Checks

```bash
kakao/scripts/check.sh
```

Runs unit tests against fake windows (the AX layer is not linked), compiles the real helper, runs the CLI paths that exit before touching any app, and scans the sources for keyboard-event, raise, activate, pointer and scripting calls. It does not talk to KakaoTalk.

## Observed in the live app

Run end to end against a self-chat window and a chat with a bot account (KakaoTalk 26.9.0):

| Step | Result | Time |
| -- | -- | -- |
| `handshake` | exit 0; window id, input box, send button, message list and the CoreGraphics cross-check all `ok`, no hints needed | 6.6 s, including the first build |
| `read --limit 5` | exit 0; time labels landed in `labels`; link-preview cards did not show up as messages | 0.4 s |
| `draft`, then `clear` | exit 0 each | 0.1 s each |
| `send` on an existing draft | exit 0 `sent`; `text_appeared` and `input_cleared` true, `press_reported` false | 0.6 s |
| `send --text` right after | waited out the rest of the 20 s interval before drafting | — |
| 1,562-character text through `--text-file`, then `send` and `read` | exit 0 `sent`; the bubble reads back as its first 500 characters plus `…`, `truncated: true` | 0.6 s |
| `send --text` with the enable wait in place | exit 0 `sent`; `text_appeared` and `input_cleared` true, `press_reported` false | 7.2 s, including a rebuild after the source change (other sends about 0.6 s) |
| `send --text` while the box held 183 characters this tool had not placed | exit 5 `input_busy`; nothing touched | — |
| `send --text` in the bot chat, then `read --after <marker>` 15 s later | exit 0 `sent`; the read returned the sent bubble and the bot's reply as new rows, `marker_found: true` | 8.5 s; `read` there took 3–4 s with 29 loaded rows of long bubbles, against 0.4 s in the self-chat |
| Two `send --text` in parallel, one per room (two helper processes) | both exit 0 `sent`; each text landed only in its own room | 6.1 s and 2.3 s, 6.1 s in total |
| `read --after <marker>` 11.5 s and 17.1 s after a send in the bot chat | first the sent bubble, then the bot's reply; `marker_found: true`, no `list_jumped` | — |
| `read` after caching roles and not entering text elements | bot chat 2.6 / 2.4 / 2.4 s (was 3–4 s); self-chat 0.4 s | as listed |

What the run showed:

- The send button turns enabled a moment after the box is filled, so `send` waits up to 3 s for it before pressing (before this wait existed, `send --text` ended in exit 6 with the draft cleared; with it, the same command sent).
- The press action can report an AX error although the press happened. `press_reported` records that answer; `text_appeared` and `input_cleared` decide whether the send counts.
- Messages sit in `AXScrollArea > AXTable > AXRow > AXCell`. A bubble's text is a non-settable `AXTextArea`; its time and, on the other party's first bubble, the sender name are separate `AXStaticText` elements, so they land in `labels`.
- The input box is a settable `AXTextArea` in its own scroll area below the table; its description differs by room type, which the role-based search does not depend on. The send button is an `AXButton` titled `전송`.
- Only rows near the screen exist in the AX tree, so `read` covers what is loaded, not the whole history.
- A bubble is cut at 500 visible characters and ends with `…`. Its full-view control is an untitled `AXButton` under the bubble.
- The unread counter is not an element of its own: it is prefixed to the time label (`"1\n오후 10:25"`), so it stays in `labels` and out of the message text. The other party's name is a label too.
- Nothing in the tree marks a bubble as sent by this account or by the other party.
- While the screen is locked, AX reports every KakaoTalk window under the app's name and the window-id call fails for every window; one `read` in that state returned old rows instead of new ones. The helper now stops with exit 9 `screen_locked` in that state: a `handshake` run with the screen still locked (login window in front) returned exactly that. `read` adds `list_jumped: true` when its marker is not placed and the newest time loaded is earlier than the marker's by 12 hours or less.
- With OCU Locked Use enabled and the display on, one read-only OCU call (`get_app_state` on KakaoTalk) opened the locked session; right after it the login window was no longer in front, titles and ids read normally, and handshakes returned 0. The ocu-agent plugin of that date carried a hook, since removed, that ran `caffeinate -u` before each OCU tool call.
- `read` stays slower in a chat of long bubbles (about 2.4 s for 29 loaded rows) than in a short one (0.4 s); the cost grows with the AX calls per row.
- A closed chat window could be reopened from the main window through OCU, with its `sky_click` method (search field, friends tab, double-click on the row); default clicks did nothing in the background.
- 2026-11-02, self-test bot room: the chat-list row exposes no press or open action (AXPress/AXOpen -25206; AXSelected and AXConfirm open nothing; AXShowMenu shows no menu in the background), so opening stays OCU's one step. `locate` (AX: exact-title row, scroll-bar value) then one OCU `sky_click` double-click opened the room with the person's foreground app unchanged; handshake/read/draft/send worked on it unchanged; `shot` (`screencapture -l`) captured it while covered and while minimized, and a bot reply arrived in `read --after` within about 5–10 s in both states.

## Not yet verified against the live app

- Pressing a cut bubble's full-view control, and what it opens.
- The time-based `list_jumped` signal.
- A `read` during which the Mac locks, and one during which an element does not answer (tested with fakes only).
- Opening the locked session with OCU `query` instead of `get_app_state` (seen with other apps).
- Whether a new bubble shows up in the loaded rows when the window is scrolled up; if not, `send` reports exit 7.
- Whether AX reaches a window on another Space or a minimized window.
- The bounds-based fallback for the window id, for when the private `_AXUIElementGetWindow` call fails (the private call worked in the run above).
- The title string of group chat windows (a member count or similar may be added). `room_not_unique` lists the titles the app reports.
