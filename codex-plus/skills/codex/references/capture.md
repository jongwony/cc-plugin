# Capture — demo videos through `codex exec`

The Capture plugin's own skills carry the recorder commands, under
`$CODEX_HOME/plugins/cache/openai-curated-remote/capture/<version>/skills/`. This file
keeps only what changes when a capture runs as an unattended `codex exec` turn.

## Before the run

- When a task asks codex for a demo video, check that
  `codex plugin list | grep -E '^capture@openai-curated-remote +installed, enabled'`
  exits 0; where it does not, report that and stop.
- When the prompt asks for a capture, open it with the `@Capture` mention, e.g.
  `@Capture Record a demo of what we just built` (the plugin's default prompt with the
  mention added).
- When the prompt refers to "what we just built" and codex built the page in an earlier
  turn, resume that session with `-S` for the capture turn as SKILL.md step 6 says.
- On each capture turn, a resume after a failed launch included, pass its own `-o <FILE>`
  as `references/run-brief.md` § Take the answer in codex's own words says.
- When choosing the sandbox, use the default `workspace-write` with a codex config whose
  `approval_policy = "on-request"` and `approvals_reviewer = "auto_review"`: under those
  both escalated record commands ran with no person present. `-s read-only` makes the
  wrapper pass `approval_policy=never`, under which no request can be granted.

## What the child prompt carries

- Recording commands: request `sandbox_permissions: "require_escalated"` for the
  browser-launch and recording commands only; for each of those commands report whether
  it requested escalation and the outcome, report every error or denial verbatim with the
  command that produced it, and stop on a declined escalation instead of working around
  it.
- Local page file on macOS: launch installed Google Chrome headless through Playwright
  (`executablePath`, `headless: true`, `chromiumSandbox: true`) and record with the
  plugin's Chromium helper.
- Output: keep the files local, copy the video `cirro encode-capture` wrote and its
  adjacent JSON into `capture-out/` under the run's working directory, set the copied
  JSON's `recording.path` to the copied video, and report both copies' absolute paths.
  Leave out `share-demo-video` and any upload unless the task asks for one.

## After the run

- When codex reports a video, take its path from that `-o` file and check the file
  outside codex before reporting it: `ffprobe` for codec and duration, one frame
  extracted with `ffmpeg` and read back, and the copied JSON's `recording.path` naming the
  copied video.
- When an installed Google Chrome launch the child ran without an escalation request dies
  with `kill EPERM` and SIGABRT, resume with `-S` as SKILL.md step 6 says, asking for the
  escalation above on that command.

## Case — 2026-12-09

codex-cli 0.174.0, capture 0.2.2, cirro 0.4.0; `gpt-6.2-sol` at `medium`, `-t ultrafast`,
`workspace-write`; codex config `approval_policy = "on-request"`,
`approvals_reviewer = "auto_review"`.

1. Turn 1 built a one-page counter app (`app/index.html`). The skill list had no Capture
   skills.
2. Turn 2 (`-S`), a prompt opening with `@Capture Record a demo of what we just built`
   and followed by the run's constraints: keep the result local (no upload, sharing, PR
   attachment or `share-demo-video`), record only the app's own window or page, read
   codex-plus's `references/computer-use.md` before driving a browser or native UI,
   request no macOS permission and retry no denied one, copy the outputs into
   `capture-out/`, and report the output files' absolute paths. The Capture skills
   appeared in the skill list, and codex read them. codex took Playwright from
   `playwright-core` inside an unrelated global npm package and downloaded Playwright's
   `chrome-headless-shell`. Both browser launches for the helper died:
   installed Google Chrome with `kill EPERM` and SIGABRT, the headless shell with Mach
   port `Permission denied (1100)`, SIGTRAP and `kill EPERM`. `cua.createBrowserTab`
   returned `The browser access host is unavailable`, and no video was written.
3. Turn 3 (`-S`), a test clip (`record.mjs test`) and the demo recording
   (`record-demo.mjs demo`), both with `require_escalated`: both ran, and installed
   Google Chrome launched headless through Playwright with the helper, plus
   `cirro encode-capture`, wrote `tally-demo.webm`. Checked outside codex after the run:
   VP9, 1280×714, 7.666 s, with the mid frame showing the count at 5.
   `cirro encode-capture` first refused odd-height frames
   (`Capture dimensions must be positive and even; do not crop`); codex padded one row.
