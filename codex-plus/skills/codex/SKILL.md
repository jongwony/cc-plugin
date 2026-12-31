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
- A named GPT Image model, `quality`, `complexity`, SVG or GIF output and markup edits live only on the Images API. Where the model has to be the one named, the prompt asks the `imagegen` skill for CLI mode with `--model <slug>` (any `gpt-image-*` slug, 2.6 included) and has it run the script as `uv run --with openai python3 …/scripts/image_gen.py`, since the openai SDK is not installed alongside it; `OPENAI_API_KEY` must be exported into the wrapper's environment, which codex passes through to the command; a `--daemon` run's commands do not get it, so this run goes without `--daemon`. The script takes quality `low|medium|high|auto` and none of the other controls.
- For prompt wording — structure per use case, text rendering, edit instructions, multiple reference images — read https://developers.openai.com/api/docs/guides/image-prompting.

## Goal Requests

When the delegated task is to define, create, or refine a Codex goal — a goal-backed run, an objective with success criteria:

- Include `$define-goal` in the prompt so codex shapes the objective with the `define-goal` skill and sets it through its own goal tools (`get_goal`, `create_goal`), which `codex exec` exposes while the `goals` feature is on (`codex features list`).
- Keep the local prompt here minimal: the intention, the artifact or system it touches, and any validator or scope bound the caller already named. Leave the objective's wording and its quality bar to the skill.
- `define-goal` is a curated skill, not bundled: when it is absent from `$CODEX_HOME/skills`, install it once with codex's bundled `skill-installer` — `$CODEX_HOME/skills/.system/skill-installer/scripts/install-skill-from-github.py --repo openai/skills --path skills/.curated/define-goal` — and it is available from the next run.
- Read the Codex Goals cookbook — https://developers.openai.com/cookbook/examples/codex/using_goals_in_codex — for what a strong goal carries: outcome, verification surface, constraints, boundaries, iteration policy, and the blocked condition.

## Running a Task
1. Choose the model, effort and tier. Whatever the caller named upstream — a model, an effort, a service tier, several models at once — IS the answer: pass it through and do not re-ask it. On a resume, an option the caller does not name, the directory included, takes the value the session ran with: step 5's record, or for a record without the model or effort, that run's `.err` banner (`model:` and `reasoning effort:` lines) while the file exists; ask the user for any value still unknown rather than guess. A new run takes the model, effort and tier the caller left open from `references/run-brief.md` § Choosing the model, effort and tier.

   What a choice may name:
   - **Model** — any slug `codex debug models` lists.
   - **Effort** — `low`, `medium`, `high`, `xhigh`, `max`, `ultra`. `ultra` is maximum reasoning with automatic task delegation, as the model catalog describes it. `persistent`, on `gpt-6.3-astra`'s ladder alone, keeps working on long-running tasks, as the catalog describes it; that model's `model_messages` in `codex debug models` give it a 24-hour turn budget that refreshes every 12 hours (`persistent_turn_budget`) and instructions to anticipate and perform follow-up tasks beyond the immediate deliverables for the session until a later developer message disables it (`persistent_instructions`). How a `codex exec` run behaves over that span is unverified.
   - **Service tier** — `-t TIER`, a name the model's `additional_speed_tiers` lists in `codex debug models`, under the caveat in the Quick Reference. Models carry different tiers, so read each model's list there before choosing one.

2. Select sandbox mode. Omitting `-s` gives `workspace-write` with network access. `-s read-only` runs with network access too, through a codex permission profile; it needs a codex CLI whose permission profiles take `extends`; update the CLI the way it was installed (npm: `npm install -g @openai/codex@latest`). `-s danger-full-access` is for a run that must write outside the workspace.
   - **Network of a sandboxed run, on macOS** — both sandboxes go through codex's own HTTP(S) proxy. Programs that follow the proxy variables reach the internet, and localhost is open. Refused, as `Operation not permitted`, a failed connection or a name that does not resolve: every unix socket the codex config does not open, among them docker's, ssh-agent's, a terminal app's and one the run's own program makes; direct DNS and TCP, git over ssh included, so git takes an https remote; a program that ignores the proxy variables; a private IP address, where the program follows `NO_PROXY`, as `curl` does, unless the command clears `NO_PROXY` and `no_proxy`. MCP servers, computer use among them, run outside the sandbox and keep what they had.
   - **`--unix-socket PATH`** leaves the existing socket at PATH open, or, where PATH is an existing directory, every socket under it, one made later included, for a task that needs what listens there. A listener that runs commands for its caller, as docker's and a terminal app's do, takes the run out of its sandbox, so opening it needs the permission `-s danger-full-access` needs (Error Handling).
3. Write the prompt per `references/run-brief.md` to `<scratchpad>/codex_prompt_<suffix>.txt`.
4. Run the wrapper from this session in the background (`run_in_background: true`), its stdout and stderr redirected to files so codex's banner and transcript stay out of the context: `${CLAUDE_PLUGIN_ROOT}/scripts/codex-run.sh [options] -C <absolute DIR> -o <scratchpad>/codex_answer_<suffix>.txt <scratchpad>/codex_prompt_<suffix>.txt > <scratchpad>/codex_<suffix>.out 2> <scratchpad>/codex_<suffix>.err`, with `-m MODEL` / `-r EFFORT` / `-t TIER` / `-s SANDBOX` / `--unix-socket PATH` / `--no-subagents` / `--daemon`, plus `-S <SESSION_ID>` to resume. Each run, a resume or a parallel one included, has its own files.
   - Once the completion notice arrives, the `-o` file is the answer. From the `.err` file take only what the report needs: the banner's `session id: <uuid>`, `model:` and `reasoning effort:` lines, codex's `warning:` lines — a service tier codex dropped shows only there — the banner's `sandbox:` line — on `-s read-only`, a line without `(network access enabled)` means the run had no network — and, on a failure, the lines that say why.
   - With `--daemon`, once the `.err` file has its `session id:` line, hand the user `codex resume <SESSION_ID>`.
   - **Another codex account**: where the user or the host's rules name a codex home, prefix the command with `CODEX_HOME=<absolute DIR>`. The login, the daemon and the sessions with their rollout files belong to the home a run uses. So where `CODEX_HOME` is set for a run, by that prefix or by the environment, every command for it, and every `$CODEX_HOME` path in one, uses that home, including a resume and one this skill shows without the prefix; one handed to the user carries the prefix.
   - **Multiple models**: one background run per model, its `-o`, `.out` and `.err` names adding the model name, while the prompt file keeps its `<suffix>` — same prompt, sandbox, and effort, different `-m`, and `-t` set per model: one tier every model in the run advertises, or each model's own.
5. Record each `SESSION_ID` against its purpose, the options its run used, the `CODEX_HOME` it ran under where one was set, the model and effort its banner shows, and whether its prompt carried the channel block (Quick Reference). This record is the only resume handle.
6. Resume: write new instructions to a fresh `<scratchpad>/codex_prompt_<suffix>.txt`, then run step 4's command with `-S <SESSION_ID>` and the options and directory step 1 settles. Resume is always by explicit id, which stays deterministic under parallel sessions. **A resumed turn inherits none of the session's model, effort, sandbox, `--unix-socket` or `--no-subagents`**: a flag left off runs on the wrapper's default (`codex-run.sh -h`), not the session's value. As of codex 0.179.0 it runs in the session's directory unless `-C` names another, and keeps the session's service tier whatever `-t` says; another tier takes a new session. `-S` does not go with `--daemon`: continue a `--daemon` session's work with a new `--daemon` run, or resume it without `--daemon` once the daemon has let it go, about a minute after its last turn with no terminal open on it; until then that resume fails with `already has an active writer`. A session whose prompt carried the channel block takes its later turns through `codex queue`, not `-S`, as that block's section says.
7. Summarize each outcome to the user; for parallel work, surface which `SESSION_ID` maps to which branch. Tell the user that Claude resumes the session, as step 6 says; a bare `codex resume <SESSION_ID>` of a `-s read-only` session fails with `Could not load saved permission profile codex_plus_read_only` once the run has ended, unless a terminal already has it open.

### Quick Reference
Each command below runs as step 4 says: in the background, with `-o` and its output redirected to files.

Base patterns:
- Analysis or unattended edits, network reachable — `${CLAUDE_PLUGIN_ROOT}/scripts/codex-run.sh -m MODEL -C <absolute DIR> <scratchpad>/codex_prompt_<suffix>.txt` (the default sandbox: workspace-write, network on)
- Read only, network reachable — `${CLAUDE_PLUGIN_ROOT}/scripts/codex-run.sh -s read-only -C <absolute DIR> <scratchpad>/codex_prompt_<suffix>.txt`
- Write outside the workspace — `${CLAUDE_PLUGIN_ROOT}/scripts/codex-run.sh -s danger-full-access -C <absolute DIR> <scratchpad>/codex_prompt_<suffix>.txt`
- Resume a session — as step 6 says.

Modifiers, added to any base pattern above:
- Model and effort — `-m MODEL`, `-r EFFORT`
- Service tier — `-t TIER`; omitted, the codex config's `service_tier` applies, and `-t default` asks for the standard tier. A request rather than a guarantee: codex omits a tier the model does not advertise, with the `warning:` line step 4 reads; it omits one whose feature is off in `codex features list` without a word
- No self-spawned sub-agents — `--no-subagents` keeps the run to one codex session, on a new session or a resumed one (resume: step 6). It needs a codex CLI whose config accepts `agents.enabled` — `codex -c agents.enabled=false features list` exits 0 on one that does; update the CLI the way it was installed (npm: `npm install -g @openai/codex@latest`)
- Open to the user while it runs — `--daemon`, on a new session only: `references/tui-handoff.md`, which also says where its options differ. Computer-use work goes without it, and so does a goal-backed run, where the wrapper would return after the goal's first turn. It needs codex's daemon running and `python3` (macOS: `xcode-select --install`; elsewhere the system's package manager)
- A session that goes on over turns after this run — before starting it, read the `stint` skill's `references/codex.md` §Create a Codex session that lives on, where that plugin is installed: it settles whether the prompt carries the channel block

## Error Handling
- Stop and report failures whenever a run exits non-zero, with the lines that say why; request direction before retrying.
  When the failure is codex's login — a 401, `refresh_token_reused`, or no login — and the user takes up signing in again, read `references/auth.md` for how the re-login proceeds.
- Before you select `-s danger-full-access`, ask the user for permission using AskUserQuestion unless it was already given. `--skip-git-repo-check` is not a choice you make: the wrapper passes it on every run, because a prompt file in a scratchpad is routinely outside any repository.
- When output includes warnings or partial results, report them beside the outcome summary.

## Reference Guide

Read the prompting guide before writing a prompt for a gpt-6 model, and again whenever a
run came back having stopped early or asked a question instead of deciding.

**File**: `references/gpt-6_prompting_guide.md`

That file keeps only what changes for an unattended `codex exec` run. For the rest of
prompting the current gpt-6 model — its best practices and migration notes — read OpenAI's
guide itself: https://developers.openai.com/api/docs/guides/latest-model

- When the user asks to see or join a run in a terminal, or a `codex exec` run stops on a
  Computer Use app approval, read `references/tui-handoff.md`.
- Before delegating browser or native computer-use work, read
  `references/computer-use.md` and pass it to the child prompt. Select the entry
  point from that child's actual tools and returned runtime documentation.
- After a local UI run fails, match the observed failure against
  `references/computer-use-troubleshooting.md`.
- Before delegating a demo-video capture through the Capture plugin,
  read `references/capture.md` and pass its "What the child prompt carries" section to
  the child prompt.
