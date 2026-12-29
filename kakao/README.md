# kakao

Several Claude sessions work several KakaoTalk (macOS) chat rooms at the same time: one session per room window. There is no server, no shared queue and no app-wide lock. A session binds its room once with a **handshake**, then reads, drafts and sends in that window directly.

Every action goes through macOS Accessibility (AX) on that one window: set the input box's value, read it back, press that window's send button. On the room window the tool sends no keyboard events, never raises or activates a window, never clicks by coordinates and never closes it. What needs a click, ocu clicks in the background, on an element and not on a point. `full` clicks the button under a cut message, and closes the window that KakaoTalk opens for it. The rest sits on the main window: opening a closed room is a single OCU `sky_click` double-click on its chat-list row — named by an OCU `query` on the main window's id with the exact title, never by a coordinate — after the helper's `locate` has scrolled the row into view, because the row exposes no Accessibility action that opens it. Key events and raising act on whichever window has focus, so they would break the other rooms.

## Lifecycle

```mermaid
flowchart TD
  L[locate --room title] -->|located| Q[OCU query: main window id, exact title] -->|one match| D[OCU sky_click double-click on that element] --> H[handshake --room title]
  L -->|already_open| H
  H -->|exit 0| B[room + window_id + app version stored]
  H -->|exit 3: element not settled| O[look with OCU, read-only] --> HH[handshake again with hints] --> B
  B --> R[read --after marker]
  R -->|a message is cut: cut_id| F[full --cut: one OCU click, read, close] --> B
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
  R0[read --room title, no window id: binds by itself] --> B
  B -->|exit 4: window reopened, title or version changed, or an element did not answer| H
```

Each command re-checks the window before acting: the stored window id still exists, its title is still the room, the app version is unchanged, and the needed elements are there. Otherwise it stops with exit 4 and the session handshakes again.

On a locked Mac each command runs inside one ocu Locked Use session. One that starts while another session holds the Mac open runs beside that one, `full` aside, and ends in `screen_locked`, or after a press in exit 7, where the lock falls on it.

```mermaid
flowchart LR
  C[kakao command] --> K{Mac locked?}
  K -->|no| H[helper]
  K -->|yes| W[display on] --> O[ocu js opens the lock] --> H2[helper, while ocu keeps the session open] --> J[JSON] --> L[the Mac locks again]
  O -->|not opened| W2[wait for the lock, display on, up to twice more] --> H2
```

## Install

```bash
xcode-select --install   # swiftc, if not already present
```

- Grant **Accessibility** to the terminal app that runs Claude Code (System Settings → Privacy & Security → Accessibility).
- **Screen Recording** for that app is needed for `shot`. It also lets the handshake cross-check the title against the CoreGraphics window list; without it that check reports `unreadable`, the AX check alone decides, and `shot` stops with `screen_recording_missing`.
- For a locked Mac, and for `full`: [open-computer-use](https://www.npmjs.com/package/open-computer-use) (`npm i -g open-computer-use`, Node.js), and for a locked Mac its Locked Use (`ocu locked-use enable`).
- The helper builds itself into `~/.cache/kakao/` on first use and rebuilds when its sources change (`KAKAO_CACHE` overrides the directory).

## Commands

All commands print one JSON object with `ok`, `status`, `exit` and `command`.

| Command | What it does |
| -- | -- |
| `handshake --room <title> [hints]` | Finds exactly one KakaoTalk window with that title, its CGWindowID, the input box (value settable), the send button and the message list. Records the KakaoTalk version. |
| `read --room <title> [--window <id>] [--after <marker>] [--limit <n>]` | Without `--window` it does the handshake first. Returns message rows (oldest first) and a marker. Each row's `text` is the bubble text; counters, time labels and names go to `labels` and do not decide where the marker stands. With `--after`, only newer rows, paged forward from the oldest (`more: "newer"`); without it, the newest `--limit` loaded rows (`more: "older"` when loaded rows were left out). Where the marker's place among the loaded rows is not certain, every loaded row comes back whatever the limit, with `marker_found: false`. Only rows the window has loaded are seen. A row that does not answer, or whose parts change while they are read, is brought into view and read again, up to three times and twelve in one `read`, out of the list as it stands then; the list then scrolls back. Where a person is at that window, the list stays where it is. A returned row that still does not answer stands in its place with `unanswered: true`, the status is `partial`, and the marker stands before it; where no row with a message comes before it, or none is loaded, no marker comes back. `unanswered_reads` lists each such try, with the AX error or that the parts changed. When the list, which asks each row what it is, or every row stays silent, or the Mac reads locked or the window no longer answers at the end of the read, no rows and no marker come back; `status` and `reason` say why. |
| `draft --room <title> --window <id> --text <text>` | Puts the text into an empty input box and reads it back. |
| `send --room <title> --window <id> [--text <text> \| --accept-edited <edited_id>]` | With text: draft, then press. Without: press for the draft already in the box or, where a person edited it, for the text that `edited_id` names. Then confirms the text appeared and the box emptied. |
| `clear --room <title> --window <id>` | Empties the input box only when it holds exactly the draft this tool placed. |
| `locate --room <title>` | For a closed room: takes the app-wide open lease, checks the main window is not minimized, is on a display and shows its chat tab, finds exactly one chat-list row with that title and scrolls it into view through the list's scroll-bar value. Returns the main window id and the `query` fields the opener uses; `already_open` when the room's window exists. Opens nothing. |
| `shot --room <title> --window <id> [--out <path.png>]` | Captures the bound window with `screencapture -l` without raising it, also while covered or minimized. Refuses an existing `--out` file and reports missing Screen Recording, directory and capture failures separately. |
| `full --room <title> --cut <cut_id>` | The whole text of a message that its bubble cuts at 500 characters; `read` gives the `cut_id`; messages that show the same text share one, and any of them may be opened, as a rule the newest. Scrolls the list until the bubble's full-view button shows, has ocu click it once, reads the window that KakaoTalk opens, closes that window and scrolls back. Needs ocu on an unlocked Mac too. |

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
| 7 | send unconfirmed — the button was pressed, the draft left the box before that, or the run on a locked Mac ended without a result; whether the text went out is unknown |
| 8 | draft changed — the box does not hold the text to send: this tool's draft, or the edited text that was approved. Where it holds other text, `edited_id` names that |
| 9 | unavailable — no permission, app not running, no toolchain, the screen is locked (`screen_locked`), KakaoTalk is signed out (`signed_out`), ocu missing or not answering, or, for `full`, no button or no window with the whole text |
| 10 | room not unique — zero or several windows (or, for `locate`, chat-list rows) carry the title |

## Safety rules

- **No keyboard, no raising, no coordinates.** If the send button cannot be found, the send fails; it never falls back to Return. The open step and `full` click an element, not a point; `full` clicks only where exactly one button stands at the place the helper gives.
- **One room opens at a time.** `locate` takes an app-wide lease that its room's handshake releases (or that expires after 60 s), so another session's scroll cannot move the row between a locate and its double-click.
- **Other people's text is left alone.** If the input box holds text this tool did not place and no approval names, or does not say what it holds, the command stops. Cleanup removes only text that matches what this tool put there (line endings unified, outer whitespace ignored); when a draft that the app took reads back wrong, the tool removes it, or, where it stays, records it so `clear` can. Text that the app does not say it took, and that reads back otherwise, is left in the box. What a person types in the moment between a draft and its read-back cannot be told from a draft that the app altered, and is removed with it.
- **A person at the keyboard wins.** If KakaoTalk is frontmost, this window is its focused window (or KakaoTalk does not answer which one is), and there was input in the last 2 seconds — or the idle time cannot be read — `draft`, `send`, `clear` and `full` stop where they find that before they act on the window, and `read` goes on without scrolling.
- **Sent means seen.** `send` succeeds only when the box emptied and a bubble with the text appeared below the ones that were there before the press. Rows are known by their text alone, so where the earlier ones changed, left the list or read alike meanwhile, a sent message can end as not confirmed (exit 7), and, more rarely, an older bubble with the same text can be taken for the new one.
- **No blind resend.** After exit 7 the caller reads the room first; the tool never presses twice for one call. Where `send` finds that its draft has left the box, a person may have sent it, so it ends in exit 7 without pressing; the `send --text` after that goes through. A text that a person types and sends themselves while `send` waits is not noticed, so it can go out twice.
- **An approval names one text.** Without `--text`, `send` presses only for this tool's own draft or for the text whose `edited_id` is passed. The approval is one given after the exit 8 that named the text: what is edited after that exit, outer whitespace aside, stays unsent, whether before the next command, during its wait or before a retry; only what a person types in the instant between the last look at the box and the press is not caught.
- **Nothing left out without a word.** A row that does not answer is told in its place. Rows are known by their text alone, so in rare cases a message is passed over unnoticed: `read --after` can miss a new message where the loaded list is one row, or a short one that begins and ends alike (`a, b, a`), and the new list looks the same; and a `read` can pass over a message where the list moves while a row is read again and the text above that row repeats. `send` and `draft` put nothing into a box that does not answer, and `send` does not press beside a list that does not.
- **Per-room minimum interval.** `send` waits until at least 20 seconds (`KAKAO_MIN_INTERVAL`, `--min-interval`) have passed since the last send in that room, then re-checks the window before pressing.
- **One room, one session.** The tool does not stop two sessions from binding the same room; that is how it is meant to be run.

## State

`~/.local/state/kakao/rooms/<hash>.json` (override with `KAKAO_STATE_DIR`): one small file per room with the window id, app version, hints, the last send time and the draft this tool placed. A `flock` on a sibling lock file serializes sends, drafts and clears in the same room; a send holds it from its wait for the interval to its press. Nothing keeps running between commands, except a `send` on a locked Mac whose wait for the interval outlives the ocu run: it answers exit 7, waits on, and can still press.

## Checks

```bash
kakao/scripts/check.sh
```

Runs unit tests against fake windows (the AX layer is not linked), compiles the real helper, runs the launcher with stand-ins for ocu and the lock, runs the CLI paths that exit before touching any app, and scans the sources for keyboard-event, raise, activate, pointer and scripting calls. It does not talk to KakaoTalk.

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
- A bubble is cut at 500 visible characters and ends with `…`. Its full-view control is an untitled `AXButton` under the bubble, which exposes no Accessibility action. One ocu `sky_click` on it opened a window with the whole text (1,281 characters) while another app stayed in front.
- The unread counter is not an element of its own: it is prefixed to the time label (`"1\n오후 10:25"`), so it stays in `labels` and out of the message text. The other party's name is a label too.
- Nothing in the tree marks a bubble as sent by this account or by the other party.
- While the screen is locked, AX reports every KakaoTalk window under the app's name and the window-id call fails for every window; one `read` in that state returned old rows instead of new ones. The helper stops with exit 9 `screen_locked` in that state. `read` adds `list_jumped: true` when its marker is not placed and the newest time loaded is earlier than the marker's by 12 hours or less.
- 2026-12-28, locked Mac, a room with 49 loaded messages: `read --room` from the call to its JSON took 12.7 s, 13.3 s and 13.5 s, one right after the other. About 2 s is the display, 2–4 s the opening of the lock, 0.6 s the handshake and 7 s the read. The Mac was locked again within 2 s.
- The night before, eight of ten `read`s of that room within eight minutes had ended in exit 4, `element_unanswered` where the reason was kept. What most likely caused it was seen the next day: one row, a link-preview card just below the view, whose parts KakaoTalk built anew at nearly every question while the row was out of view. An element held from one question to the next answered AXError -25201, or as another part of the row. Six reads of that row gave six different sets of texts, texts missing or given twice, and only one of the six came with an error; the other rows checked gave the same texts each time. With the row in view, eight of eight reads were the same. After the change, four `read`s in that state gave the same 49 messages, in 13.2–13.6 s and once 21.9 s, with one extra try each.
- Read from the code of KakaoTalk 26.9.0, not tried in a room with unread messages: the app reports a room as read a moment after its window becomes the key or main window, and holds that back when the window stops being key. Its handler for scrolling makes no such call, so the scroll of `read` does not. The ocu click of `full` gives the room's window the key state for a moment, so `full` can.
- 2026-12-29, KakaoTalk 26.9.0: the unread count on the chat tab's button is an `AXStaticText` directly under the main window, before the title of the tab that shows. With a count of 3, `locate` located a room on the chat tab and ended in `chat_tab_not_showing` on the friends and more tabs, whose only other text there is their own title.
- The same day, signed out: one window, with the main window's identifier `Main Window` and the title `로그인`. The helper answers that window with exit 9 `signed_out`, whatever the command. The English title, `Log in`, is from the app's string table.
- `read` stays slower in a chat of long bubbles (about 2.4 s for 29 loaded rows) than in a short one (0.4 s); the cost grows with the AX calls per row.
- A closed chat window could be reopened from the main window through OCU, with its `sky_click` method (search field, friends tab, double-click on the row); default clicks did nothing in the background.
- 2026-11-02, self-test bot room: the chat-list row exposes no press or open action (AXPress/AXOpen -25206; AXSelected and AXConfirm open nothing; AXShowMenu shows no menu in the background), so opening stays OCU's one step. `locate` (AX: exact-title row, scroll-bar value) then one OCU `sky_click` double-click opened the room with the person's foreground app unchanged; handshake/read/draft/send worked on it unchanged; `shot` (`screencapture -l`) captured it while covered and while minimized, and a bot reply arrived in `read --after` within about 5–10 s in both states.

## Not yet verified against the live app

- `send --accept-edited <edited_id>`, and the exit 7 for a draft that a person sent (tested with fakes only).
- `signed_out` (tested with a fake of the window seen).
- The time-based `list_jumped` signal.
- A `read` during which the Mac locks, and a `send` in a room with a row that KakaoTalk builds anew (tested with fakes only).
- `full` on an unlocked Mac, and on a locked one any command but `read`, `locate` and `full` through the launcher.
- Whether opening the lock shows as read the room whose window was in front when the Mac locked.
- Whether a new bubble shows up in the loaded rows when the window is scrolled up; if not, `send` reports exit 7.
- Whether AX reaches a window on another Space or a minimized window.
- The bounds-based fallback for the window id, for when the private `_AXUIElementGetWindow` call fails (the private call worked in the run above).
- The title string of group chat windows (a member count or similar may be added). `room_not_unique` lists the titles the app reports.
