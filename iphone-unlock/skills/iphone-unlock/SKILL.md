---
name: iphone-unlock
description: >
  Get the locked USB-attached test iPhone unlocked without anyone touching it: the
  user starts the entry with one `!` line, or with a button on a push to their phone.
  Use when work on the test iPhone is stopped by its lock screen, or the user asks to
  unlock it or to be sent the unlock button ("시험 iPhone 잠금 풀어", "잠금 풀기 버튼 보내줘").
---

# iphone-unlock

## Who runs what

- The user starts every passcode entry. Claude, a subagent included, never runs `unlock` or `store` and never sends the request the button sends, also when asked to; it hands over the line or the button below.

## Prerequisites

- macOS with Xcode, and an Apple Development certificate in the login keychain (Xcode → Settings → Accounts).
- The iPhone paired, on USB, Developer Mode on, StandBy off (Settings → StandBy), a passcode of 4 or 6 digits, its language Korean or English.
- Plugin options: `device_udid` always, `button_device` and `topic_command` for the button. Where a command below shows one empty or as literal `${user_config.…}` text, have the user set it (`/plugin configure iphone-unlock@cc-plugin` in Claude Code, or the README's `--values-stdin` line) before running that command.
- The tool, `~/.local/bin/iphone-unlock`, built from the installed plugin version: where the file is missing, or `find "${CLAUDE_PLUGIN_ROOT}/scripts" -newer "$HOME/.local/bin/iphone-unlock"` prints anything, run `"${CLAUDE_PLUGIN_ROOT}/scripts/build.sh"`.
- The passcode, stored once by the user in a terminal window of their own (a `!` line has no terminal to type into): `iphone-unlock store ${user_config.device_udid}`.
  - The tool acts on the iPhone last stored, not on `device_udid`, and stops unless that value is the connected iPhone's hardware UDID: after the test iPhone changes, the user runs `store` again.
- For the button only: the tailnet-inbound plugin on, the user's phone on that tailnet with the ntfy app, and that tailnet's ACL letting the phone reach this Mac on TCP 8791.
  - `button_device` is that phone's `ID` in `~/.local/tailnet-inbound/bin/tailscale --socket "$HOME/Library/Application Support/tailnet-inbound/tailscaled.sock" status --json`.

## When the test iPhone is locked

- **The user is at the session** → give them this line to run. The `!` has to be the first character: after a space, the line reaches Claude as a message and nothing runs.

  `! iphone-unlock unlock`

- **The user is away, or asks for the button** → start the button as a background Bash; it pushes their phone itself and ends with the outcome:

  `( ${user_config.topic_command} ) | caffeinate -i iphone-unlock button --device '${user_config.button_device}'`

  - `--minutes <1-720>` sets how long the button lives (30 by default).
  - It prints nothing secret. Run it as written: the topic goes through the pipe, not into the transcript.
  - Ending the background Bash closes the button; the push stays on the phone and does nothing.
- **To see whether an unlock would get as far as the passcode screen** → `iphone-unlock check`. It presses Home and types nothing. With Face ID still available, repeated runs use up its tries, and the iPhone then asks for the passcode.

## Outcomes

- Exit 0: the iPhone is unlocked (`check`: an empty passcode screen is up, or the iPhone was unlocked already). The last line says which.
- Exit 1: stopped; the line printed says why and whether digits were typed. Relay it. After "아직 잠겨 있습니다", the stored passcode may be wrong: ask the user before offering another entry.
- Exit 2: wrong arguments. Exit 3: the button expired unpressed.
- After 3 failed entries in a row the tool refuses until it sees the iPhone unlocked (`check` after the user unlocks it by hand). Leave the count file as it is.
