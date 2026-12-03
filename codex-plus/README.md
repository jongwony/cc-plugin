# codex-plus

Runs tasks through the OpenAI Codex CLI (`codex exec`) from Claude Code. The skill writes a prompt file, picks the model, reasoning effort and service tier, and runs `scripts/codex-run.sh` in a subagent. Each run returns a session id, and a later run can resume that session by its id.

Use: ask Claude to "run codex", "delegate to codex" or "codex resume".

Requirements: the `codex` CLI, signed in. `codex debug models` lists the models, the effort levels and the service tiers that each model takes.

## Behavior change in 3.2.4: `-s read-only` has network access

In 3.1.5 and earlier, `-s read-only` ran with no network. `codex-run.sh -s read-only` now runs with network access, through a codex permission profile (`codex_plus_read_only`, extending `:read-only`), and with `approval_policy` never. The default sandbox stays `workspace-write` with network access.

codex prints `sandbox: read-only (network access enabled)` on stderr for such a run. `-s read-only` needs a codex CLI whose permission profiles take `extends`: 0.144.6, 0.167.0-alpha.4.1, 0.172.0 and 0.173.0 ran it, and the profiles of 0.130.0 have no `extends`.

## Breaking change in 3.0.0: `-f` is removed

`codex-run.sh` no longer takes `-f` or `--fast`. Both now stop with `Unknown option: -f` (or `--fast`) and exit 1.

Use `-t fast` to request the fast tier. `-t` (`--service-tier`) takes any tier that the model lists in `additional_speed_tiers` in `codex debug models`, for example `-t ultrafast` on `gpt-6.2-sol`. `-t default` requests the standard tier. Without `-t`, the `service_tier` in your codex config applies.

A tier is a request. When the model does not list the tier, codex drops it and prints a `warning:` line on stderr. When the tier's feature (`fast_mode`, `ultrafast_mode`) is off in `codex features list`, codex drops the tier with no warning.
