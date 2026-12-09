---
name: codex-plus
description: |
  This skill should be used when the user asks to "run codex", "use codex CLI", "delegate to codex", "codex resume", or "continue with codex". Executes tasks via OpenAI Codex CLI with model selection, reasoning effort configuration, and session management.
---

# Codex Skill Guide

## Prompt Delivery
Read `references/run-brief.md` before writing the prompt file: the role every prompt declares, what a prompt judging a decision carries, and how the model, effort and tier are chosen.

1. Generate a short unique suffix (e.g., `a3f9`, timestamp fragment, or task keyword) for this invocation
2. Write the prompt to `<scratchpad>/codex_prompt_<suffix>.txt` using the Write tool — `<scratchpad>` is the session's scratchpad directory, the `/private/tmp/…/scratchpad` path announced in the system prompt; writes there run without permission prompts. When no scratchpad directory is announced, fall back to `/private/tmp`.
3. Run the wrapper `${CLAUDE_PLUGIN_ROOT}/scripts/codex-run.sh [options] <scratchpad>/codex_prompt_<suffix>.txt` as Running a Task, step 4 says.

## Image Generation Requests

When the delegated task is image generation or image editing:

- Include `$imagegen` in the prompt so downstream clients treat it as an explicit image-generation request.
- Keep the local prompt here minimal and task-specific.
- Codex renders through its built-in `image_gen` tool, whose only parameters are `prompt`, `referenced_image_paths`, `num_last_images_to_include` and `transparent_background`. The image model is chosen server-side and not reported, so a model, quality or output format named in the prompt never reaches the call. Carry size, layout, exact text, style and transparency as words in the prompt. For an edit, the prompt names each input image by its absolute path for `referenced_image_paths`; a relative path fails the call.
- The image is saved under `$CODEX_HOME/generated_images/<session-id>/`. When the caller needs the file, the prompt tells codex to copy it into the `-C` directory.
- A named GPT Image model, `quality`, `complexity`, SVG or GIF output and markup edits live only on the Images API. Where the model has to be the one named, the prompt asks the `imagegen` skill for CLI mode with `--model <slug>` (any `gpt-image-*` slug, 2.6 included) and has it run the script as `uv run --with openai python3 …/scripts/image_gen.py`, since the openai SDK is not installed alongside it; `OPENAI_API_KEY` must be exported into the wrapper's environment, which codex passes through to the command. The script takes quality `low|medium|high|auto` and none of the other controls.
- For prompt wording — structure per use case, text rendering, edit instructions, multiple reference images — read https://developers.openai.com/api/docs/guides/image-prompting.

## Goal Requests

When the delegated task is to define, create, or refine a Codex goal — a goal-backed run, an objective with success criteria:

- Include `$define-goal` in the prompt so codex shapes the objective with the `define-goal` skill and sets it through its own goal tools (`get_goal`, `create_goal`), which `codex exec` exposes while the `goals` feature is on (`codex features list`).
- Keep the local prompt here minimal: the intention, the artifact or system it touches, and any validator or scope bound the caller already named. Leave the objective's wording and its quality bar to the skill.
- `define-goal` is a curated skill, not bundled: when it is absent from `$CODEX_HOME/skills`, install it once with codex's bundled `skill-installer` — `$CODEX_HOME/skills/.system/skill-installer/scripts/install-skill-from-github.py --repo openai/skills --path skills/.curated/define-goal` — and it is available from the next run.
- Read the Codex Goals cookbook — https://developers.openai.com/cookbook/examples/codex/using_goals_in_codex — for what a strong goal carries: outcome, verification surface, constraints, boundaries, iteration policy, and the blocked condition.

## Running a Task
1. Choose the model, effort and tier. Whatever the caller named upstream — a model, an effort, a service tier, several models at once — IS the answer: pass it through and do not re-ask it. Otherwise take the model, effort and tier `references/run-brief.md` § Choosing the model, effort and tier names.

   What a choice may name:
   - **Model** — any slug `codex debug models` lists.
   - **Effort** — `low`, `medium`, `high`, `xhigh`, `max`, `ultra`. `ultra` is maximum reasoning with automatic task delegation, as the model catalog describes it. A model's ladder may stop short of the top — `gpt-6-luna`'s ends at `max` — and a parallel run needs an effort every model in it takes; `codex debug models` reports each model's ladder.
   - **Service tier** — `-t TIER`, a name the model's `additional_speed_tiers` lists in `codex debug models`, under the caveat in the Quick Reference. Models carry different tiers, so read each model's list there before choosing one.

2. Select sandbox mode. Omitting `-s` gives `workspace-write` with network access. `-s read-only` runs with network access too, through a codex permission profile; it needs a codex CLI whose permission profiles take `extends`; update the CLI the way it was installed (npm: `npm install -g @openai/codex@latest`). `-s danger-full-access` is for a run that must write outside the workspace.
3. Write the prompt per `references/run-brief.md` to `<scratchpad>/codex_prompt_<suffix>.txt`.
4. Run the wrapper from this session, once and as given, with `run_in_background: true` and its output redirected to files, so codex's banner and full output stay out of the context: `${CLAUDE_PLUGIN_ROOT}/scripts/codex-run.sh [options] -C <absolute DIR> -o <scratchpad>/codex_answer_<suffix>.txt <scratchpad>/codex_prompt_<suffix>.txt > <scratchpad>/codex_<suffix>.out 2> <scratchpad>/codex_<suffix>.err`, with `-m MODEL` / `-r EFFORT` / `-t TIER` / `-s SANDBOX` / `--no-subagents`, plus `-S <SESSION_ID>` to resume.
   - Its completion notice carries the exit code, or the status of a run the host stopped. Then read the answer from the `-o` file, and from the `.err` file only the startup banner's `session id: <uuid>` line, the banner's `sandbox:` line — on a `-s read-only` run, a line without `(network access enabled)` means the run had no network — and codex's own `warning:` lines and timestamped `WARN` / `ERROR` log lines, not tool output it echoes. A service tier codex dropped shows only in such a `warning:` line. On a non-zero exit, read also the `.err` lines the wrapper or bash printed as fatal errors — `Error:`, `Unknown option`, a failed `cd`. Read neither output file whole, unless the caller's own procedure audits the run's record.
   - **Multiple models**: one background run per model, each with its own `-o` and output files, the model name added to their names while the prompt file keeps its `<suffix>` — same prompt, sandbox, and effort, different `-m`, and `-t` set per model: one tier every model in the run advertises, or each model's own.
5. Record each run's `SESSION_ID` against its purpose and the options its latest wrapper turn ran with — `-C`, which step 4 always passes, and `-m`, `-r`, `-t`, `-s`, `--no-subagents`, marking those it omitted. This record is the only resume handle.
6. Resume: write new instructions to a fresh `<scratchpad>/codex_prompt_<suffix>.txt`, then run step 4's command with `-S <SESSION_ID> <RECORDED_OPTIONS>`, the recorded `-C` filling step 4's `-C <absolute DIR>` with no second `-C`. Resume is always by explicit id, which stays deterministic under parallel sessions. **A resumed turn inherits none of the session's model, effort, sandbox, directory or tier** — pass again the options step 5 recorded for that `SESSION_ID`, omitting those it marks omitted, to stay where the session was. For an option the record lacks — never recorded, which differs from recorded as omitted: a pasted id, a record from before this rule — take `-m`, `-r`, `-s` and `-C` from the last `turn_context` line of the session's rollout, `find -H "${CODEX_HOME:-$HOME/.codex}/sessions" -name "rollout-*-<SESSION_ID>.jsonl"` — its `model`, `effort`, `sandbox_policy.type` and `cwd`, a null or absent one counting as lacking — and ask the user for any other, and before re-passing a recovered `danger-full-access` (Error Handling); where `sandbox_policy` shows `read-only` with network access off, tell the user before resuming, since the wrapper's `-s read-only` enables network access. Omit `-m`/`-r` and the wrapper passes its own fallback, `gpt-6.2-astra` at `medium`, so a resumed run started on another model silently moves to `gpt-6.2-astra`. A resumed turn runs under the `-s` given at resume — the wrapper's default, workspace-write, when none is.
7. Summarize each outcome to the user; for parallel work, surface which `SESSION_ID` maps to which branch. Inform the user: "Resume anytime with 'codex resume'."

### Quick Reference
Each command below runs as step 4 says: in the background, with `-o` and its output redirected to files.

Base patterns:
- Analysis or unattended edits, network reachable — `${CLAUDE_PLUGIN_ROOT}/scripts/codex-run.sh -m MODEL -C <absolute DIR> <scratchpad>/codex_prompt_<suffix>.txt` (the default sandbox: workspace-write, network on)
- Read only, network reachable — `${CLAUDE_PLUGIN_ROOT}/scripts/codex-run.sh -s read-only -C <absolute DIR> <scratchpad>/codex_prompt_<suffix>.txt`
- Write outside the workspace — `${CLAUDE_PLUGIN_ROOT}/scripts/codex-run.sh -s danger-full-access -C <absolute DIR> <scratchpad>/codex_prompt_<suffix>.txt`
- Resume a session — as step 6 says.

Modifiers, added to any base pattern above:
- Model and effort — `-m MODEL`, `-r EFFORT` (omitted, the wrapper falls back to `gpt-6.2-astra` at `medium`)
- Service tier — `-t TIER`; omitted, the codex config's `service_tier` applies, and `-t default` asks for the standard tier. A request rather than a guarantee: codex omits a tier the model does not advertise and says so in a `warning:` line on stderr, which step 4 reads; it omits one whose feature is off in `codex features list` without a word
- No self-spawned sub-agents — `--no-subagents` keeps the run to one codex session, on a new session or a resumed one (resume: step 6). It needs a codex CLI whose config accepts `agents.enabled` — `codex -c agents.enabled=false features list` exits 0 on one that does; update the CLI the way it was installed (npm: `npm install -g @openai/codex@latest`)

## Error Handling
- Stop and report failures whenever step 4's completion notice reports a non-zero exit or a stop, or the `-o` file is missing or empty, quoting the `.err` error lines step 4 reads; request direction before retrying.
  When the failure is codex's login — a 401, `refresh_token_reused`, or no login — and the user takes up signing in again, read `references/auth.md` for how the re-login proceeds.
- Before you select `-s danger-full-access`, ask the user for permission using AskUserQuestion unless it was already given. `--skip-git-repo-check` is not a choice you make: the wrapper passes it on every run, because a prompt file in a scratchpad is routinely outside any repository.
- When output includes warnings or partial results, report them beside the outcome summary.

## Reference Guide

Read the prompting guide before writing a prompt for a gpt-6 model, and again whenever a
run came back having stopped early or asked a question instead of deciding.

**File**: `references/gpt-6.2_prompting_guide.md`

That file keeps only what changes for an unattended `codex exec` run. For the rest of
prompting GPT-6.2 — its best practices and migration notes — read OpenAI's
guide itself: https://developers.openai.com/api/docs/guides/latest-model

- Before delegating browser or native computer-use work, read
  `references/computer-use.md` and pass it to the child prompt. Select the entry
  point from that child's actual tools and returned runtime documentation.
- After a local UI run fails, match the observed failure against
  `references/computer-use-troubleshooting.md`.
- Before delegating a demo-video capture through the Capture plugin,
  read `references/capture.md` and pass its "What the child prompt carries" section to
  the child prompt.
