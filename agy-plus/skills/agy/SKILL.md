---
name: agy-plus
description: |
  This skill should be used when the user asks to "run agy", "use agy CLI", "use antigravity CLI", "delegate to agy", "agy resume", or "continue with agy", and when a task touches a Google service (Gmail, Drive, Docs, Calendar, YouTube, Maps, Workspace) or asks to understand a video locally — a local file, or a YouTube URL Claude downloads first (a URL without download, or a timestamped transcript, belongs to `google:video-understanding` where it is enabled). Executes tasks via Google Antigravity CLI (`agy --print`) with flexible model/effort selection, parallel delegation, and explicit session resume.
---

# Agy Skill Guide

Prerequisite: the `agy` CLI on PATH (`curl -fsSL https://antigravity.google/cli/install.sh | bash`), signed in by running `agy` once interactively, or set to a Gemini API key where no browser sign-in is possible (headless, CI, a cloud container) — `references/agy-features.md` § Sandbox & Authentication Troubleshooting. For media input, `yt-dlp` and `ffmpeg` (`brew install yt-dlp ffmpeg`).

## Prompt Delivery
When the task touches a Google service or asks to understand a local media file, read `references/vendor-boundary.md` first: what goes to `agy`, and the context and file Claude prepares before handing it over.

Read `references/run-brief.md` before writing the prompt file: the role every prompt declares, what a prompt judging a decision carries, and how model, effort, and parallel runs are chosen.

1. Generate a short unique suffix (e.g., `a3f9`, timestamp fragment, or task keyword) for this invocation.
2. Write the prompt to `<scratchpad>/agy_prompt_<suffix>.txt` using the Write tool — `<scratchpad>` is the session's scratchpad directory (e.g. `/private/tmp/…/scratchpad` announced in the system prompt; fall back to `/private/tmp` when none is announced).
3. Run the wrapper `${CLAUDE_PLUGIN_ROOT}/scripts/agy-run.sh [options] <scratchpad>/agy_prompt_<suffix>.txt` as Running a Task, step 4 says.

## Image Generation Requests

When the delegated task is image generation:

- `agy` hands the request to its built-in `image-generator` subagent, which calls `generate_image` with only `Prompt`, `AspectRatio` and `ImageName`. The image model is chosen server-side and not reported, and `-m` sets only the orchestrating model. Carry transparency, exact text, style and size as words in the prompt, and ask for the absolute path of each saved image in `response`.
- A payload whose `response` only reports that the subagent was launched, with no result, is incomplete: resume the same `SESSION_ID` and ask for the result and those paths.
- The image is saved under `~/.gemini/antigravity-cli/brain/<conversation_id>/`, not in the `-C` directory, and headless print can deny the agent the shell it would copy with (Error Handling). Claude copies the file to where the caller needs it.
- Claude checks each property the caller asked for — transparency, size — against the saved file itself, not against a rendering of it or `agy`'s description, which can contradict the file.
- A pinned image model or a 4K image → the Gemini API through `gemini-skills:gemini-api-cli`, where it is enabled.

## Running a Task

1. **Choose model, effort, and parallelism.**
   - Whatever the caller named upstream (a model, an effort, several models in parallel) IS the answer: pass it through without re-asking.
   - Otherwise, judge flexibly from the task's complexity and nature (see `references/run-brief.md` § Choosing model, effort, and parallelism):
     - **Model (`-m`)**: any slug from `agy models` (e.g., `gemini-4-neon-medium`, `gemini-4-neon-high`, `gemini-4-carbon-high`, `gemini-3.8-flash-medium`), or omit `-m` to use `agy`'s configured default.
     - **Effort (`-r`)**: optional — a level that family lists in `agy models` (`low`, `medium`, `high`, `xhigh`, `max`). Pair it with a family name without an effort suffix (e.g., `-m gemini-4-neon -r xhigh`) or with no `-m`.
     - **Parallel multi-model runs**: when a decision benefits from independent perspectives or cross-checking, launch one background run per model (step 4) with the same prompt file and different `-m`.
2. **Choose execution mode.**
   - Default is `--mode auto` (set by `agy-run.sh`). Because `auto` can edit files and run tools, the prompt's declared role is what keeps a reviewing/read-only run from modifying the tree — state the role explicitly.
   - Where an account lacks `auto`, `agy` warns on stderr (`--mode auto is not available for this account; continuing in the default mode`) and its default mode still edits files; the declared role stays the guard.
   - Pass `-M accept-edits` when only file edits should be auto-accepted.
   - Pass `-s` (`--sandbox`) when terminal restrictions should be enforced inside `agy`.
3. **Write the prompt** per `references/run-brief.md` to `<scratchpad>/agy_prompt_<suffix>.txt`.
4. **Run the wrapper from this session**, once and as given, with `run_in_background: true` and its output redirected to files, so raw JSON, tool logs, and verbose output stay out of the context: `${CLAUDE_PLUGIN_ROOT}/scripts/agy-run.sh [options] -C <absolute DIR> <scratchpad>/agy_prompt_<suffix>.txt > <scratchpad>/agy_<suffix>.out 2> <scratchpad>/agy_<suffix>.err`, with `-m MODEL` / `-r EFFORT` / `-M MODE` / `-s`, plus `-S <SESSION_ID>` to resume. A parallel run gives each model its own output files, the model name added to their names while the prompt file keeps its `<suffix>`.
   - Its completion notice carries the exit code, or the status of a run the host stopped. Then read from the `.out` payload only its `status`, `error` (present only on failure), `denied_actions`, `usage`, `response` — whole for a review, diagnosis, or decision judgment, as much as the task needs otherwise — and `conversation_id`. With `-f stream-json` these are the `"event":"result"` line's `result` fields when that line is present; `conversation_id` is otherwise the top-level one of the first `"event":"init"` line (a run cut off by `--print-timeout` or an error has no result line). Under `-f text` the `.out` file is the `response` itself, with no `conversation_id` or other payload field. From the `.err` file read only its error and warning lines, the wrapper's own `Error:` and `Unknown option` lines and a failed `cd` included. Read neither file whole, except a `-f text` `.out`, which is the answer, or where the caller's own procedure audits the run's record.
5. **Record each run's `SESSION_ID`** (its `conversation_id`), where the run produced one, against its purpose and the options its latest wrapper turn ran with — `-C`, which step 4 always passes, and `-m`, `-r`, `-M`, `-s`, `-f`, marking those it omitted. This record is the only resume handle.
6. **Resume**: write new instructions to a fresh `<scratchpad>/agy_prompt_<suffix>.txt`, then run step 4's command with `-S <SESSION_ID> <RECORDED_OPTIONS>`, the options step 5 recorded for that `SESSION_ID`, omitting those it marks omitted, the recorded `-C` filling step 4's `-C <absolute DIR>` with no second `-C`. For an option the record lacks — never recorded, which differs from recorded as omitted: a pasted id, a record from before this rule — ask the user.
   - Resume is always by explicit `SESSION_ID` (`--conversation`), never `--continue`, so parallel sessions never race.
   - **Model on resume**: `agy` does not keep a session's model, and a resume without `-m` runs on `agy`'s configured default. Pass a different `-m` only if the caller asks to switch models mid-session.
7. **Summarize each outcome** to the user; for parallel work, surface which `SESSION_ID` maps to which model/branch. Where a run produced an id, inform the user: "Resume anytime with 'agy resume'."

### Quick Reference
Each command below runs as step 4 says: in the background, with its output redirected to files.

Base patterns:
- Default (`auto` mode, JSON output) — `${CLAUDE_PLUGIN_ROOT}/scripts/agy-run.sh -C <absolute DIR> <scratchpad>/agy_prompt_<suffix>.txt`
- Explicit model & effort — `${CLAUDE_PLUGIN_ROOT}/scripts/agy-run.sh -m <FAMILY> -r <EFFORT> -C <absolute DIR> <scratchpad>/agy_prompt_<suffix>.txt` (e.g., `-m gemini-4-neon -r xhigh`)
- Resume a session — as step 6 says.

Modifiers (added to any base pattern):
- Terminal sandbox inside `agy` — `-s`
- Override output format — `-f text` or `-f stream-json` (warning: `text` omits `conversation_id`, so do not use it if you need to resume)
- `agy`-specific flags (`-a/--agent`, `--add-dir`, `--json-schema`, `--disable-slash-commands`, `--print-timeout`, `--project`, `--remote-agent`, `--settings`) — see `references/agy-features.md`

## Error Handling
- Stop and report failures whenever step 4's completion notice reports a non-zero exit or a stop, or the payload reports `"status":"ERROR"`, quoting its `error` and the error lines; request direction before retrying.
- A `"status":"SUCCESS"` payload carrying `denied_actions`, or an empty `response`, is incomplete: headless print mode auto-denies a tool that needs a permission. Report it as incomplete with the denied actions; the remedy is in `references/agy-features.md` § Sandbox & Authentication Troubleshooting.
- Before passing `--dangerously-skip-permissions`, ask the user for permission unless it was already granted.
- Note on host sandboxes: `agy` needs read/write access to `~/.gemini/antigravity-cli/` (logs, `installation_id`, session state) and network access. If a sandboxed Bash tool fails with `operation not permitted` on `~/.gemini/antigravity-cli/`, see `references/agy-features.md` § Sandbox & Authentication Troubleshooting.

## Progressive Disclosure — `agy`-Specific Features
Keep the main workflow lean. Read `references/agy-features.md` only when the task actually needs `agy`-specific capabilities:
- Custom agents (`--agent`, `agy agents`) or multi-directory workspaces (`--add-dir`)
- Understanding a local media file (`read_file`)
- Structured output (`--json-schema`), print timeouts (`--print-timeout`), disabling slash commands (`--disable-slash-commands`)
- Remote agents (`--remote-agent`, `--project`) or session-only overrides (`--settings`)
- Model catalog lookup (`agy models`), MCP/plugin inspection, or sandbox/auth troubleshooting
