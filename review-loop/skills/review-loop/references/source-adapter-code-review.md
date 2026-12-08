# Claude Review Adapter

The host reference supplies isolation and invocation. This adapter maps the available
Claude `/code-review` implementation to the Source Interface in `SKILL.md`.

- At selection, reuse an available contract record matching the executable/version, selected
  skill implementation/version, and relevant configuration, keeping its exact command,
  accepted scope, output format, reach channel, and evidence pointer on the trace for later
  invocations. Reuse
  capability evidence only; each call establishes its own authentication, reviewed scope, and
  completed result.
- When a record is absent or its identity changes, start with the host's read-only review
  invocation and determine the contract from its skill expansion and output, marking unknown
  limits until observed and refreshing fields runtime evidence contradicts; a contract that
  cannot be established remains an explicit gap.
- Range and intent reach the reviewer only through the skill's args, one string:
  `<effort> --max-findings all <pointer> — design intent: read <intent file> before reviewing`.
  `<effort>` is the invocation's designation, or where none is designated, from
  `delegate-model.md` where the driving session's rules carry it, otherwise from the change's
  size and risk; the chosen level is what the effort check compares against. The pointer is
  `{base_sha}...{head_sha}`, the captured base and the current repair landing; for
  working-tree scope, the working-tree pointer, with each review shown to have examined that
  local surface before it is normalized. The intent file, in a unique `mktemp -d` directory,
  holds everything else the loop sends every source: Phase 0's design-intent bundle, the Source
  Interface's asks with Phase 0 rule 5's severity calibration.
- Before normalizing a completed call, confirm from the child's transcript, which the host
  reference locates, and record on the trace:
  - the isolation: it opens with the skill expansion and none of the driving conversation;
  - the reviewed surface, for PR scope: the review examined the designated surface — the
    diff commands it ran resolve, rather than by an expression's spelling, to the
    designated base and head SHAs and cover the whole current changed-file list with no
    path filter narrowing it, and the files it read come from a checkout at head;
  - the effort: the level its model requests carry, not its expansion's banner;
  - the intent read: its tool record reads the intent file.

  Each that differs from the designation, or that the transcript cannot confirm, is a source
  mismatch under Phase 1.
- Read the tool results of the child's transcript, and of any worker it delegated reading to,
  for output delivered cut — a `<persisted-output>` preview ("Output too large … Full output
  saved to:") whose saved file it did not then read, a Read whose returned lines end before the
  file's last line at head — and put on the round's `Call:` line what they withheld. That record
  is read against `Full` (SKILL.md).

Preserve the native result, then normalize only a completed review:

- A findings-array implementation: an explicit valid `[]` yields `approve`, a nonempty array
  `needs-attention`; map file, line, summary, and failure scenario to findings, severity by
  behavioral consequence rather than rank.
- A narrative implementation: extract its findings and explicit assessment; an explicit
  no-issues conclusion on the requested scope may yield `approve`.
- Skipped PRs, unavailable scope, blocked tools, malformed output, or no actual assessment
  contribute no completed review, even with no findings returned.

Keep any scope exclusions in the source trade-off at entry and residual at exit: Anthropic's
public [code-review plugin](https://github.com/anthropics/claude-code/blob/main/plugins/code-review/commands/code-review.md),
for one, may have PR eligibility checks and an introduced-issues scope, and is not the contract
of every built-in bearing the name. An implementation that cannot honor this invocation's
local pointer is reported incompatible; the review target stays as designated. Its posting
options are separate from returning a review to this loop.

Request reach and direction where the implementation permits them; a fixed findings array
with no reporting fields has no such channel, a limit declared once at entry and exit. Either
slot holds only what the reviewer returned, and direction stays empty when absent.
