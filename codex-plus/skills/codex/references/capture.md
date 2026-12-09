# Capture — demo videos through `codex exec`

The Capture plugin's own skills carry the recorder commands, under
`$CODEX_HOME/plugins/cache/openai-curated-remote/capture/<version>/skills/`. This file
keeps only what changes when a capture runs as an unattended `codex exec` turn.

## Before the run

- When a task asks codex for a demo video, check that `codex plugin list` shows the row
  starting `capture@openai-curated-remote ` as `installed, enabled`
  (`codex plugin list | grep '^capture@openai-curated-remote '`); where it does not,
  report that and stop.
- When the prompt asks for a capture, open it with the `@Capture` mention, e.g.
  `@Capture Record a demo of what we just built` (the plugin's default prompt with the
  mention added).
- When the prompt refers to "what we just built", give that phrase a referent in the same
  codex session: build in one turn and resume with `-S` for the capture turn as SKILL.md
  step 6 says, or name the target's path or URL in the capture prompt.
- When choosing the sandbox, use the default `workspace-write` with a codex config whose
  `approval_policy = "on-request"` and `approvals_reviewer = "auto_review"`: under those
  the recording's escalation request was granted without a person. `-s read-only` makes
  the wrapper pass `approval_policy=never`, under which no request can be granted.

## What the child prompt carries

- Recording commands: request `sandbox_permissions: "require_escalated"` for the
  browser-launch and recording commands only, and report a declined escalation verbatim
  instead of working around it.
- Local page file: launch installed Google Chrome headless through Playwright
  (`executablePath`, `headless: true`) and record with the plugin's Chromium helper. A
  headless launch opens no window on the screen.
- Output: keep the files local, copy the video and its adjacent JSON into the run's
  working directory, set the copied JSON's `recording.path` to the copied video, and
  report both copies' absolute paths. Leave out `share-demo-video` and any upload
  unless the task asks for one; attachment links can be reachable outside a private
  repository
  (https://help.openai.com/ko-kr/articles/20001731-capturing-screenshots-and-videos-in-codex).

## After the run

- When codex reports a video, take its path from codex's final message (the wrapper's
  `-o <FILE>`) and check the file outside codex before reporting it: `ffprobe` for codec
  and duration, and one frame extracted with `ffmpeg` and read back.
- When an installed Google Chrome launch the child ran without an escalation request dies
  with `kill EPERM` and SIGABRT, resume asking for the escalation above on that command.
- When `cua.createBrowserTab` returns `The browser access host is unavailable`, record
  through the Chromium helper instead where the target's state can be rebuilt from its
  path or URL, and otherwise report that the browser host was unavailable.

## Case — 2026-12-09

codex-cli 0.174.0, capture 0.2.2, cirro 0.4.0; `gpt-6.2-sol` at `medium`, `-t ultrafast`,
`workspace-write`; codex config `approval_policy = "on-request"`,
`approvals_reviewer = "auto_review"`.

1. Turn 1 built a one-page counter app (`app/index.html`). The skill list had no Capture
   skills.
2. Turn 2 (`-S`), a prompt opening with `@Capture Record a demo of what we just built`
   and followed by the run's constraints: keep the result local and leave out
   `share-demo-video`, record only the app's own window or page, request no macOS
   permission, and copy the outputs into `capture-out/`. The Capture skills appeared in
   the skill list, and codex read them. codex took Playwright from `playwright-core`
   inside an unrelated global npm package and downloaded Playwright's
   `chrome-headless-shell`. Both browser launches for the helper died:
   installed Google Chrome with `kill EPERM` and SIGABRT, the headless shell with Mach
   port `Permission denied (1100)`, SIGTRAP and `kill EPERM`. `cua.createBrowserTab`
   returned `The browser access host is unavailable`, and no video was written.
3. Turn 3 (`-S`), the same recording with `require_escalated` on the two record commands:
   `auto_review` let both run, and installed Google Chrome launched headless through
   Playwright with the helper, plus `cirro encode-capture`, wrote `tally-demo.webm`:
   VP9, 1280×714, 7.666 s, with the mid frame showing the count at 5.
   `cirro encode-capture` first refused odd-height frames
   (`Capture dimensions must be positive and even; do not crop`); codex padded one row.
