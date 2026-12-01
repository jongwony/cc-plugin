# Claude Code Host

Load before starting the loop's session, which it names below, and again at source
selection. Availability is the running host's advertised capability,
not the model name or the presence of a plugin directory alone.

- `code-review`: resolve the advertised skill and isolation route. Reuse matching
  contract evidence under [Claude review output](source-adapter-code-review.md), and
  confirm scope and reporting limits through the first read-only review call.
  Invoke the skill directly from the driving session: a `context: fork` skill runs as a
  background child whose transcript opens with the skill expansion and none of the
  driving session's conversation, in the driving session's working directory, so the
  driving session works from the checkout `pr-scope.md` step 2 prepares. A call that
  returns the recipe into the driving session instead has no isolated route; report this
  source unavailable.
- `codex`: resolve the codex-plus plugin's `codex` skill and the `codex` executable and
  local configuration its wrapper runs. This is an external CLI review, regardless of
  which model drives Claude Code. It is available only where codex-plus is 3.1.3 or
  later and the `codex` CLI passes the check the codex-plus `codex` skill names for
  `--no-subagents`.

- Driving session: a Stint, whose main conversation drives the loop.
- Split consult (Phase 3): a fresh context on the source's own side — a new codex
  session through codex-plus with `--no-subagents -s read-only -C` the reviewed
  checkout, like the review call, or for `code-review` an isolated subagent given the
  review pointer, intent, and the consult's question, since the review skill's report
  has no place for its answer.
- Writer fork (Phase 4): the `Agent` tool with `subagent_type: "fork"` inherits the
  loop's context, runs in the background, and keeps its tool output out of the driving
  session. Each apply pass makes one `Agent` call. Within that pass, resume its fork with
  `SendMessage` to its agent name, as after a judgment Phase 3 settles; the next pass
  makes a new call, which carries the loop's context as it then stands.
- State file (PR scope):
  `~/.local/state/review-loop/<forge-host>/<base-repository-id>/pr-<number>/state.json`,
  JSON, with `trace.md` beside it. `<forge-host>` is the PR's forge host, and
  `<base-repository-id>` is the stable numeric id of the repository the PR merges into, which
  survives renames and is the same from every clone: for `github.com`,
  `gh api repos/<owner>/<repo> --jq .id`; another forge supplies its own. Any session running as the same OS user reaches the file from
  any worktree or clone. `mkdir -p` the PR directory before the first write. Each write
  re-reads `state.json`, applies its event, writes a temporary file in the same directory and
  `mv`s it over `state.json`, then reads it back; the read-back comes before dispatching the
  writer whose pass it records. `trace.md` is appended to (`>>`), never replaced.

After designation, load only the adapter of each selected source:
[Claude review output](source-adapter-code-review.md) or
[Codex CLI](source-adapter-codex.md).

A Claude review call's completion arrives as a task notification whose task id names the
child. The child's transcript is `subagents/agent-<task id>.jsonl` under the driving
session's directory in the host's `projects/` store; its assistant entries record each
request's `effort`. Review returns to the loop; posting comments, editing, and
disposition belong to separately authorized actions.

For implementation-specific invocation details, check the installed skill and
[Claude skill execution](https://code.claude.com/docs/en/skills#run-skills-in-a-subagent).
