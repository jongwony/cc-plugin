# Claude Code Host

Load before starting the loop's session, which it names below, and again at source selection.
Availability is the running host's advertised capability, not the model name or the presence
of a plugin directory alone.

- `code-review`: resolve the advertised skill and isolation route, reuse matching contract
  evidence under [Claude review output](source-adapter-code-review.md), and confirm scope and
  reporting limits through the first read-only review call. Invoke the skill directly from the
  driving session: a `context: fork` skill runs as a background child whose transcript opens
  with the skill expansion and none of the driving session's conversation, in the driving
  session's working directory, so the driving session works from the checkout `pr-scope.md`
  step 2 prepares. A call that returns the recipe into
  the driving session has no isolated route; report this source unavailable.
- `codex`: resolve the codex-plus plugin's `codex` skill and the `codex` executable and local
  configuration its wrapper runs — an external CLI review, whichever model drives Claude Code.
  It is available only where codex-plus is 3.1.3 or later and the `codex` CLI passes the check
  the codex-plus `codex` skill names for `--no-subagents`.

- Driving session: a Stint, whose main conversation drives the loop.
- Split consult (Phase 3): a fresh context on the source's own side — a new codex session
  through codex-plus with `--no-subagents -s read-only -C` the reviewed checkout, or for
  `code-review` an isolated subagent given the review pointer, intent, and the consult's
  question, since the review skill's report has no place for its answer.
- Writer fork (Phase 4): the `Agent` tool with `subagent_type: "fork"` inherits the loop's
  context, runs in the background, and keeps its tool output out of the driving session; within
  its pass, resume it with `SendMessage` to its agent name.
- State file (PR scope): `~/.local/state/review-loop/<forge-host>/<base-repository-id>/pr-<number>/state.json`,
  with `trace.md` beside it; `<base-repository-id>` is the stable numeric id of the repository
  the PR merges into (for `github.com`, `gh api repos/<owner>/<repo> --jq .id`), reached by every
  session of the same OS user from any worktree or clone. `<number>` is the PR named at
  invocation (the scope argument or the current-branch PR), never a layer cut during it, so
  chains do not cross a stacked landing; on a layer PR, the
  reviewed PR's file is an earlier record the loop-start `/inquire` reads, its open decisions and
  outstanding repairs on the layer entering as this file's would (a chain decision among them
  for the user's own answer, no `Event.answer` across files), an answer to one of its
  decisions written to it. `mkdir -p` the
  directory before the first write; each
  write applies its one update — events, kept in the order written, with their fields — to the
  file's current contents in a temporary file there, `mv`'d over `state.json`; `trace.md` is
  appended to.

After designation, load only the adapter of each selected source:
[Claude review output](source-adapter-code-review.md) or [Codex CLI](source-adapter-codex.md).

A Claude review call's completion arrives as a task notification whose task id names the
child; its transcript is `subagents/agent-<task id>.jsonl` under the driving session's directory
in the host's `projects/` store, and its assistant entries record each request's `effort`.
Review returns to the loop; posting comments, editing, and disposition are separately
authorized actions. For invocation details, check the installed skill and
[Claude skill execution](https://code.claude.com/docs/en/skills#run-skills-in-a-subagent).
