---
name: findmy-location
description: Read where the user is right now from the macOS Find My app. Use when a task needs the user's current location as context.
---

# Find My location

## Prerequisites

- macOS with the Find My app signed in to the user's Apple Account.
- Python 3, standard library only (`brew install python` if missing).
- Open Computer Use 1.1.3 or later (`npm i -g open-computer-use`), granted Accessibility (`ocu doctor`); reading while the Mac is locked needs its Locked Use (`ocu locked-use enable`).
- Find My's interface in Korean; other languages are untested.
- The plugin's `primary_device` option set to the name exactly as Find My lists it, usually the phone; `fallback_device` is optional. Set them with `claude plugin configure findmy-location@cc-plugin`.

## Read

```bash
python3 "${CLAUDE_PLUGIN_ROOT}/scripts/findmy_location.py" --device "${user_config.primary_device}"
```

It prints one JSON line; `rows` holds Find My's device-list rows as the app shows them.

- Take the row that starts with `${user_config.primary_device}, `; use the one starting with `${user_config.fallback_device}, ` when the primary's row shows no recent location. A row reads `<name>, [세부사항 열기,] [<place> | ]<distance from this Mac>, <place or address> · <how long ago>`. Read it as written rather than reconstructing it.
- Each run is one lifecycle, one session at a time: it waits up to 180 s while another session's run holds Find My, starts Find My when it is not running (`cold_start: true`) and then keeps it in front, re-reading for up to 30 s until the primary device's row shows a location, reads, and quits Find My (`quit: false` means it is still running; say so). Give the Bash call a timeout of 400000 ms: a run cut off before its end leaves Find My open. Open, quit or bring Find My forward through nothing but this script.
- `fresh: false` means the primary's row still showed no location when the wait ended. When it reads `일시 정지됨`, or is older than the task can use, run the script once more with `--refresh`, which waits in front the same way. Focus returns to the app that was in front (`focus_restored: false` means it did not; tell the user Find My may still be in front).
- Report the place, the distance and how long ago it was seen. When no row gives a recent location, say so; do not reuse an earlier reading.
- `status: error` — reading Find My failed; `message` says how. Report it rather than retrying unchanged.
- On a locked Mac (`locked_session: true`) the script does the whole unlock itself: it turns the display on (`caffeinate -u`) and lets Open Computer Use's Locked Use open the session for the read. Add no wake, unlock or relock step around it; Locked Use, from its version 1.1.5 on, locks the Mac again as each read ends.
- When the lock stopped a read, the script itself repeats it once. When `message` still names Locked Use:
  - "could not observe a protected GUI session becoming unlocked" → report it with the lock state, the last `Display is turned` line of `pmset -g log`, the power source and the lid state.
  - "belongs to another connection" → another ocu run holds the open session; run the script again once `ocu locked-use status --json` reads locked.
  - Any other refusal → ask the user to unlock the Mac, and run the script again while it is unlocked.

## Privacy

The location serves the task at hand, including a maps lookup the task needs; it is not sent anywhere else.
