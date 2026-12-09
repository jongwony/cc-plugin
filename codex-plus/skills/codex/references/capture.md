# Capture — screenshots and demo videos through `codex exec`

The Capture plugin's own skills carry the recorder commands, under
`$CODEX_HOME/plugins/cache/openai-curated-remote/capture/<version>/skills/`. This file
keeps only what changes when a capture runs as an unattended `codex exec` turn.

## Before the run

- When a task asks codex for a screenshot or a demo video, check that `codex plugin list`
  shows `capture@openai-curated-remote` as `installed, enabled`; where it does not,
  report that and stop.
- When the prompt asks for a capture, open it with the `@Capture` mention, e.g.
  `@Capture Record a demo of what we just built` (the plugin's default prompt with the
  mention added).
- When the prompt refers to "what we just built", give that phrase a referent in the same
  codex session: build in one turn and resume with `-S` for the capture turn as SKILL.md
  step 6 says, or name the target's path or URL in the capture prompt.
- When choosing the sandbox, use the default `workspace-write`. Recording needs an
  escalation request, and `-s read-only` makes the wrapper pass `approval_policy=never`,
  under which no request can be granted. Whether a request is granted without a person
  depends on the codex config's `approval_policy` and `approvals_reviewer`.

## What the child prompt carries

- Recording commands: request `sandbox_permissions: "require_escalated"` for the
  browser-launch or recording command only, and report a declined escalation verbatim
  instead of working around it.
- Web target: prefer launching Chromium headless through Playwright and recording with
  the plugin's Chromium helper. A headless launch opens no window on the screen and needs
  no macOS Screen Recording consent.
- Native window or screen target: `cirro record`, its source listing included, needs the
  escalation above and also macOS Screen Recording consent for the app macOS names; the
  child does not request the macOS consent prompt (`record --list --request-permission`)
  and reports `permission_required` as it appears.
- Output: keep the files local and copy the capture's files (a video with its adjacent
  JSON, or a screenshot) into the run's working directory. Leave out `share-demo-video`
  and any upload unless the task asks for one; attachment links can be reachable outside
  a private repository
  (https://help.openai.com/ko-kr/articles/20001731-capturing-screenshots-and-videos-in-codex).

## After the run

- When codex reports a capture, check the file outside codex before reporting it: for a
  video, `ffprobe` for codec and duration and one frame extracted with `ffmpeg` and read
  back; for a screenshot, the image read back.
- When the browser launch dies with `kill EPERM` and SIGABRT or SIGTRAP — the headless
  shell also printing
  `bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.<pid>: Permission denied (1100)`
  — the command ran inside Codex's sandbox, not without macOS consent: resume with the
  escalation request above.
- When `cua.createBrowserTab` returns `The browser access host is unavailable`, the
  in-app and Chrome browser tools are unreachable from that run; record through the
  Chromium helper instead where the target's state can be rebuilt from its path or URL,
  and otherwise report that the browser host was unavailable.
- When the child reports `permission_required`, the macOS consent is the user's to give:
  hand it to them, naming the app macOS named. The plugin's recorders.md §macOS
  permissions and sandboxing carries the prompt request.

## Case — 2026-12-09

codex-cli 0.174.0, capture 0.2.2, cirro 0.4.0; `gpt-6.2-sol` at `medium`, `-t ultrafast`,
`workspace-write`; codex config `approval_policy = "on-request"`,
`approvals_reviewer = "auto_review"`.

1. Turn 1 built a one-page counter app (`app/index.html`). The skill list had no Capture
   skills.
2. Turn 2 (`-S`), `@Capture Record a demo of what we just built`: the Capture skills
   appeared in the skill list, and codex read them. codex took Playwright from
   `playwright-core` inside an unrelated global npm package (`clawdbot`) and downloaded
   Playwright's `chrome-headless-shell`. Both browser launches for the helper died:
   installed Google Chrome with `kill EPERM` and SIGABRT, the headless shell with Mach
   port `Permission denied (1100)`, SIGTRAP and `kill EPERM`. `cua.createBrowserTab`
   returned `The browser access host is unavailable`, and no file was written.
3. Turn 3 (`-S`), the same recording with `require_escalated` on the two record commands:
   `auto_review` let both run, and headless Chromium with the helper plus
   `cirro encode-capture` wrote `tally-demo.webm`: VP9, 1280×714, 7.666 s, with the mid
   frame showing the count at 5. `cirro encode-capture` first refused odd-height frames
   (`Capture dimensions must be positive and even; do not crop`); codex padded one row.

The case did not exercise `-s read-only` (its `approval_policy=never` effect is read from
the wrapper) or `cirro record` (native window or screen) through `codex exec`.
