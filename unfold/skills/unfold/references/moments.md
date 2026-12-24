# Unfold — Per-Moment Procedures

Detailed execution for `decide`, `group`, the close and reopen writes and the
status update; creating a project is SKILL.md §Project resolution (Filing and attaching). All read Linear as the source of truth for structure and
current issue state; live-system facts (image in a registry, deploy applied)
are never read from Linear — go to their source.

## Shared: read the chart before writing

A line cannot be laid on a chart whose contents are unknown. Before any write,
a moment's or a procedure's, resolve the chart's owner (below), then read it:
for a project, its description (the five
sections: Problem, Proposed outcome, Affected, Constraints, Open questions) and
its decision lines — all the project's own comments and their replies, each
with the time it was written, ordered by that time, oldest
to newest; for an issue that carries the chart, as below. Linear's tools hold
the project description in the project's `content`: the project field they call
`description` is a short summary, and it can be empty on a project whose chart
is whole. A decision line is a
comment that records a direction chosen — the `decide` template's line in
whatever emphasis, or an earlier comment recording what was settled — a reply
included (an integration's sync can thread a posted comment); an inline
comment (one anchored to a passage of the text) is discussion. A comment that records a close or a
reopen — a reopen record names an issue and the part of the Proposed outcome
it serves, with no 이유 or 배제 slot, whatever its lead — is a lifecycle line
and sets no direction; any other comment is discussion. The sections are rewritten only by `group` and the decision lines
are where the current direction lives, the latest standing over the earlier.
This is the one chart loaded; an issue body is read only where a procedure
names the read. Wherever a step here or in SKILL.md judges a project or an issue — whether it is
the one sought, or what it is — it is read by its title and as much of its description as
settles that, and whole where that leaves it open. Finding the issue that carries a chart: the candidates are
all the issues of the project, or those a
search built from
the work's intent finds, in the terms the work itself uses, closed and archived
ones included in both; an issue that search finds
inside a project leads to that project's chart home (its owner, below) and is
judged there. Each is judged for whether its
description carries this unit's chart. The restriction is on
charts: a body a write is about to change is read in that write's own step.

The five sections are the form a new chart is written in. Whether a
description holds a chart is judged on what it says — those sections in
whatever words, or a statement that it is the unit's chart — for the project
and an issue alike. A `Chart:` line holds none; it names the issue that carries
the chart. The chart's owner
is the project where its description holds the chart. Where it does not, the
chart stays on the issue that carries it — the one the project description
names as carrying it (a `Chart:` line, or a sentence that says so), an issue of the project, or the unit's
project-less issue, whose chart is this unit's. Where more than one issue
could carry this unit's chart, the session asks. That issue is the owner, and its decision comments and
chart-description writes go to it; its
chart read is its description — a decision it records counts as a decision
line — and its own decision lines, read as a project's are. On such a chart the read also
takes decisions recorded elsewhere that bear on this unit: on an issue the
work or the chart names (its whole description as well as all its comments),
and, where the carrier belongs to a project, on that
project and those of its issues that share the subject the work or the chart
names (looked for among all of them, closed and archived ones included; the whole
description of each such issue, and all the comments of the project and of each such issue, each with the time it was written) — an issue carrying another unit's chart only where the work or the
chart names it. These stay apart from the chart's ordered history, and each is judged by what
it settles for this unit. Where one conflicts with the chart, the conflict is
shown before the write; where the write depends on a judgment the host
reserves, its decider is asked (`/inquire` where that protocol is loaded, a
direct question where it is not), or the dependent write is parked and
reported where no one can answer. Where no issue carries a chart
either, `decide` and `group` say so and ask rather than writing; filing a
first chart is how one comes to exist.

## decide — decision log (write, one comment)

Written each time the direction changes. Template (one line, plus optional
basis):

> 결정: <chosen path>. 이유: <one-line why>. 배제: <rejected alternative — why not>.

1. The line lands on the chart, where the chart read finds it; a decision
   that chooses one issue's path names that issue in the line.
2. A slot the session cannot fill from what the user actually settled — the
   `이유:` a path was taken, the `배제:` it displaced — is asked, not
   inferred. Ask before drafting that line (`/inquire` where that protocol
   is loaded; a direct question where it is not) and draft from the answer.
   In a run with no one to answer, the line is parked and reported with the
   run's result rather than inferred. Where the host grants the session the
   judgment itself — a question it may settle within its delegated scope —
   the slots come from that judgment, and the line names its decider:
   `결정 (<date>, <session>, choi의 결정 아님):`.
3. Draft the comment from the template. Write it at the
   moment the direction changes, not at the end of the session: a session
   the user is steering can change direction more than once, and a session
   switch loses what was not yet on the chart.
4. Cull the draft under SKILL.md §Output discipline.
5. On confirmation, or directly where standing authorization covers the
   write, post the comment on the chart's owner (§Shared).
6. Then send aiward, the user's resident session, every decision posted:
   which ones matter is aiward's judgment. `<comment id>` is the posted
   comment's full UUID, in lowercase. The heredoc goes out as written, so
   this session's own full id and folder are filled in as values. Where the
   command is absent, nothing is sent and nothing is said of it; a failed
   send is named in the report and leaves the decision as posted.

```bash
if command -v aiward-send >/dev/null; then
  aiward-send --event-id "decision-<comment id>" session - <<'EOF'
<session name> (<session id>, <cwd>): <the comment's URL> — <the decision line, as posted>
EOF
fi
```

A decision that changes the dependency topology also writes the edge change
on the issue, its other edges left as they were,
alongside its comment, the existing edges read immediately before it.

## group — collapse the open set into axes (write, open-set regroup)

The Open questions section accumulates: each item was written at a different
moment, from a different source, and stands on its own. This moment rewrites
how the open set is carried — it is the one moment that rewrites a description
section, and it changes no direction.

0. **Read the chart's open items and its decision comments, in order** — the
   same pre-write read the other moments require. A decision already known to
   be pending is written as its own `decide` line before this read, so the
   read includes it. A collapse performed against a stale reading of the open
   set produces axes for questions a decision comment has already settled.
1. **Draw the axes.** An axis is one independent question the unit must
   decide. Items that differ only in when or where they surfaced belong to one
   axis; a source (an open question, an immediate repair, a design sketch) is
   not an axis.
2. **Every axis names what it absorbed and who settles it.** Under each axis,
   list the original items it took. The absorbed list is written to the
   chart, not just shown in the draft. Who settles the axis — a person, a
   team or the session — is carried over from what the absorbed items and the
   chart record;
   where they name no one, or name different holders, it is asked before
   drafting, as `decide` asks an unfilled slot.
3. **Classify every item that is not an axis by *why* it is not, and give
   each kind its disposition:**
   - **Already settled** — a decision line on the chart, one the chart read
     takes in (§Shared), or an answer the item itself records with its
     evidence settles it. It leaves the Open questions
     section only where that settlement is still on the chart after the
     rewrite — one of its decision lines, or a section the rewrite keeps;
     otherwise it stays, marked answered, with a pointer to the decision or its
     evidence.
   - **Projection onto another axis** — it looked independent but is
     determined once another axis is fixed. It stays on the chart, written as
     a *value* of that axis rather than as an item of its own.
   - **A different object** — an axis of something other than what this unit
     must decide (how the investigation came to know things, how the work is
     run). It leaves the Open questions section, and where each of its
     contents goes — which section, which issue, which document — is stated
     per item.
4. **A grouping is not a decision.** A collapse that changed the direction —
   an axis resolved while being drawn, an option ruled out — carries a
   separate `decide` line; the two moments compose rather than substitute.
   A decision discovered while drawing axes is written now, and the
   regrouping then restarts from step 0 against the chart that line is on. A rewritten
   section must not carry a settled axis as open.
5. Draft the rewritten Open questions section — axes with their absorbed
   lists and who settles each, projections as values of the axis that determines them, departures
   with their per-item destinations — together with the content each
   relocation write will carry, not just where it goes. Cull it under
   SKILL.md §Output discipline. The chart's owner (§Shared) is resolved once. On confirmation, or directly where
   standing authorization covers the writes, they land in this order:
   - a departure to another section of the same chart rides in the owner's
     write that carries the rewritten Open questions;
   - a departure to another issue or document is its own write — a patch
     that adds the item, or a new document on the project, or on the issue
     where the chart has no
     project — the body it changes read whole immediately before it, and it lands **before** the chart rewrite removes the item;
   - the owner's write last, as a patch on the sections it changes, against
     the chart read immediately before it. Nothing leaves the chart before it
     has landed somewhere.

Write template for one axis:

> **축 N — <the question this axis decides>**
> 흡수: <original item>; <original item>; <original item>
> 정하는 쪽: <who settles this axis — a person, a team or the session, as the chart names>
> 값: <projection written as a value of this axis>
>
> 이 단위의 물음이 아님: <item> → <where its contents went>

## Close and reopen — the writes

The writes for a close or reopen (SKILL.md §Core rule), each drafted and
culled under SKILL.md §Output discipline.

**Close.** Read the chart wherever §Shared finds it and, immediately before
the writes, all the project's issues, archived ones included, each with its
title, status type and kind, the kind judged from its description (§Shared):
this read is the input to the rule's close condition, and the writes
below go out where that condition holds. Then the 종료 line:

> 종료: <what landed — or, where the rule's terminal state is canceled, why —
> and any step a refusal left canceled, with whatever else the host's rule
> asks of the closing note>.
> PR: <the PRs that merged for this unit's work, linked to its issues or not, merge state read from their source (SKILL.md §Core rule)>. 남는 것:
> <Open questions still standing that the outcome does not wait on, and
> follow-up work with where it lives outside this project — or none>.

Post the 종료 line as a comment on the project,
then set the project's status to the terminal state the rule
selects.

**Reopen.** The reopen is recorded as the host's rule says: where it names
the reopen (재개) comment, or names no form, the 재개 line —

> 재개: <the issue> — <the part of the Proposed outcome it serves>.

— and where it names a decision comment naming the issue,
`결정: 재개 — <the issue> — <the part of the Proposed outcome it serves>.`, with
no 이유 or 배제 slot. Post it as a comment on the
project — or on the issue carrying the chart (§Shared) where the host's rule
records the reopen there — then set the project's status to a started one.

## Status update (Pulse)

Where the host's instructions call for one, they also say what it reports
and over which period. All the project's prior updates show what was already
reported; the
latest prior update is the one created last. All the project's
closed issues, archived ones included, each with its title, status type and when it was completed or canceled,
leaving out the issue carrying this unit's chart (§Shared), whose own Done is
not evidence, and one the chart judges to serve another unit's chart in the
same project, the PRs that merged for this unit's work (linked to its issues or not, merge state read from their source), and the decision lines of the chart read (§Shared) are what got settled,
the body's inputs; anything else the host's report needs is read from its source
(SKILL.md §Core rule). The body is drafted and culled under SKILL.md §Output
discipline. Then publish the update on the project, with its health set to the latest prior update's value, read immediately before
the write; where none exists, health is left out.

## Caveats learned in the field

- The GitHub integration transitions issue status only when the team's Git
  automations mapping is configured (Team Settings → Workflow) and the PR
  references the issue (identifier in the branch name, identifier in the PR
  title, or magic word in the PR description). A title identifier links the
  issue and moves it on merge just as the other two do — observed: an issue
  named in a PR title closed on merge. Where an identifier may stand so that
  it moves no issue is the host's promise-unit rule's Git automation clause
  (https://linear.app/docs/github#magic-words). When automation seems dead,
  check those two wires — the mapping and the reference — first; the
  never-hand-write-state rule assumes that chain is live.
