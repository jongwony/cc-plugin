# Codex CLI Adapter

Use after `source=codex` is designated. Start a fresh codex session in the reviewed checkout
through the active codex-plus install's wrapper (`-h` lists its options), run as Execution and
collection below says. Its absolute path is `scripts/codex-run.sh` two levels above the base
directory the codex-plus `codex` skill announces when the driving session invokes it, as the
host reference says; each launch command sets `codex_run` to that path itself, since shell state
does not carry between calls. The model and effort the
invocation does not designate come from `delegate-model.md` where the driving session's rules
carry it; otherwise, unless the user specifies otherwise, the review recipe's `gpt-6.2-astra`
model, with effort by the diff: `high` for small mechanical work, `xhigh` for substantive work,
`max` for the most demanding reviews. Record the actual setting. A child using the driving
model is a separate context, not a different-model comparison.

## Request

Write the prompt to a unique temporary directory (`mktemp -d`). Include:

- PR pointer: `git diff {base_sha}...{head_sha}`, where the captured base is the
  resolved diff cut and head is the current repair landing.
- Working-tree pointer: `git diff {captured_base}` plus each untracked file from
  `git status --porcelain --untracked-files=all`; ask the reviewer to read those files.
- Changed-file list and Phase 0's current design-intent bundle: repository pointers,
  constituted decisions and their basis, declared authority order or its absence, and mission
  pointer or the recorded absence of a declared goal.
- The Source Interface's asks and output, with the labels `VERDICT: approve |
  needs-attention`, `EXERCISED:`, and `DIRECTION:`, and the mission-based severity calibration.
- The Source Interface's reading ask, sized for codex: output reaches the reviewer cut to a
  per-output cap — about 10,000 tokens on codex-cli 0.174.0, shown as `…N tokens truncated…` —
  so it reads the diff, and what it opens of a changed file, in pieces under that cap, one
  large output per call.
  Searches, logs and probe output it opens further only as the review needs them.

## Execution and collection

Run through the host's supervised/background execution facility and wait for its
completion signal. This command is the ordinary prompt-based route:

```bash
codex_run=<absolute path to codex-run.sh>
"$codex_run" --no-subagents -s read-only -C "$review_repo" -m "$review_model" -r "$review_effort" \
  -o "$review_dir/review.txt" "$review_dir/prompt.txt" \
  > "$review_dir/stdout.txt" 2> "$review_dir/stderr.txt"
review_status=$?
printf '%s\n' "$review_status" > "$review_dir/status.txt"
```

Set `review_model` and `review_effort` as above before launch; where the installed CLI or
model does not support that selection, report the limitation rather than substitute. Keep
the captured revisions locally available: a child unable to read a revision or the required
files has not completed the requested review.

The wrapper writes the session's final message, the review, to `review.txt` and propagates
codex's exit status: a nonzero exit in `status.txt`, or a missing or empty `review.txt`, is
not a successful review. Read the review verbatim as an LLM, checking that it contains a
verdict on the requested surface, and from stderr its banner and diagnostic lines on every
outcome, stating when it was empty; read stderr whole only to investigate an unclear outcome. On every outcome, locate the rollout file from stderr's `session id: <uuid>` line with
`find -H "${CODEX_HOME:-$HOME/.codex}/sessions" -name "rollout-*-<uuid>.jsonl"`; it holds the
full event record where the outcome is unclear. Put on the round's `Call:` line the
`payload.multi_agent_version` of its last line whose `type` is `"turn_context"`, or "unread" wherever that value cannot be read; it does not bear
on the verdict. Read the rollout's model-facing tool-output items (`response_item` payloads of
type `custom_tool_call_output` or `function_call_output`, not `event_msg` stored output) for
the `…N tokens truncated…` markers codex inserted where it cut, told apart from marker text the
output quotes, for the same line, as a lower bound: a recorded output can still have reached
the model cut. Capture the results before removing the temporary directory; the rollout file
stays in codex's session store, the user's to remove. A terminal failure follows Phase 1's
no-review path.

When the user requests a curated review skill, read
[Codex review options](codex-review-options.md). It changes the child review recipe,
not the host/source matrix or the loop's disposition authority.
