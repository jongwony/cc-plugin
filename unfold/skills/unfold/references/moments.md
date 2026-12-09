# Unfold — Per-Moment Procedures

Detailed execution for `decide`, `group`, the reconcile and the status
update. All read Linear as the source of truth for structure and
current issue state; live-system facts (image in a registry, deploy applied)
are never read from Linear — go to their source.

## Shared: read the chart before writing

A line cannot be laid on a chart whose contents are unknown. Before any write
moment, read the selected project's description (`get_project`; the five
sections: Problem, Proposed outcome, Affected, Constraints, Open questions) and
its decision lines — `list_comments` with `projectId` and
`orderBy: createdAt`, every page, the whole collected set then ordered oldest
to newest. A decision line is a top-level comment (`parentId` null, no
`quotedText`) in the `결정:` form, or an earlier one that states a decision; a
top-level comment opening `종료:` or `재개:` is a lifecycle line and sets no
direction; any other comment is discussion. The sections are rewritten only by
`group` and the decision lines are where the current direction lives, the
latest standing over the earlier. This is the one chart loaded, and every
issue stays metadata-only, except for two reads: the description that shows
which issue carries a chart (below), and a closed issue's attachments for the
종료 line's PRs (§Reconcile). The restriction is on charts: a body a write is
about to change is read in that write's own step.

A project whose description holds no chart keeps it on the issue that carries
it — the project's issue whose description holds the chart's sections, an
empty one possibly omitted. Read that issue's description, and its decision
lines together with any already on the project's own comments, oldest first —
and, before `group` regroups, those on the project's other issues, where an
earlier `decide` placed them by default; write there until the chart is moved
to the project: `decide` as `save_comment` with `issueId`, `group` as
`save_issue` with `id` and `patch`.
Where no issue carries a chart either, the moment says so and asks rather than
writing.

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
   run's result rather than inferred.
3. Draft the comment from the template. Write it at the
   moment the direction changes, not at the end of the session: a session
   the user is steering can change direction more than once, and a session
   switch loses what was not yet on the chart.
4. Cull the draft under SKILL.md §Output discipline — the user culls it, or
   the session does where standing authorization covers the write: a line is
   dropped when it is derivable from what the
   chart already records, when a mechanical fix produced it rather than a
   choice, or when it does not match the unit's intent.
5. On confirmation, or directly where standing authorization covers the
   write, `save_comment` with `projectId` (on a chart an issue carries, as
   §Shared says).

A decision that changes the dependency topology also writes the edge change
(`save_issue` with `blockedBy` / `removeBlockedBy`) alongside its comment.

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
   chart, not just shown in the draft. Who settles the axis — a person or a
   team — is carried over from what the absorbed items and the chart record;
   where they name no one, or name different holders, it is asked before
   drafting, as `decide` asks an unfilled slot.
3. **Classify every item that is not an axis by *why* it is not, and give the
   two kinds different dispositions:**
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
   Which case it is fixes where that line goes: a decision known to be
   pending before the collapse starts is written before step 0 (above); a
   decision discovered while drawing axes is written now, and the regrouping
   then restarts from step 0 against the chart that line is on. A rewritten
   section must not carry a settled axis as open.
5. Draft the rewritten Open questions section — axes with their absorbed
   lists and who settles each, projections as values of the axis that determines them, departures
   with their per-item destinations — together with the content each
   relocation write will carry, not just where it goes. Cull it under
   SKILL.md §Output discipline (derivable, mechanical, off-intent —
   derivability does not reach an axis's representation, its absorbed
   list, or who settles it). The chart's owner is resolved once: the project
   (`save_project` with `id`), or the issue that carries the chart under
   §Shared (`save_issue` with `id`). On confirmation, or directly where
   standing authorization covers the writes, they land in this order:
   - a departure to another section of the same chart rides in the owner's
     write that carries the rewritten Open questions;
   - a departure to another issue or document is its own `save_issue` /
     `save_document`, its body read immediately before it is changed, and it
     lands **before** the chart rewrite removes the item;
   - the owner's write last, as a `patch` on the sections it changes, against
     the chart read immediately before it. Nothing leaves the chart before it
     has landed somewhere.

Write template for one axis:

> **축 N — <the question this axis decides>**
> 흡수: <original item>; <original item>; <original item>
> 정하는 쪽: <the person or team who settles this axis>
> 값: <projection written as a value of this axis>
>
> 이 단위의 물음이 아님: <item> → <where its contents went>

## Reconcile — the project's state follows its issues

Runs at the triggers SKILL.md §Invocation names, once for each project they
touch — after an issue's close, once that issue shows its closed status, read
again until it does; the transitions are the plugin's `lean/transitions.md`. One run
makes the writes below and no more: whatever it leaves inconsistent — a race
with another session, a close made outside a run — is recovered by the nets
the host's promise-unit rule sets (an open project with no open issue goes to
the morning brief; a closed project holding an open issue is reopened by
whoever finds it so). Every write goes out on
confirmation, or directly where standing authorization covers it, and a line
already standing is not written again.

1. Read the project's state (`get_project`), its issues (`list_issues` with
   `project`, `includeArchived: true` and `fields` including `statusType`,
   `completedAt` and `canceledAt`, every page) and its lifecycle lines. An
   open issue is as the host's promise-unit rule defines it; after a move
   out, the moved issue counts as one the project it left held.
2. **An open project that held an issue and holds no open one closes** —
   except while its description holds no chart (§Shared), which the run says
   instead of closing. First, unless every issue was canceled: a ladder step,
   an act of the user's, or an Open questions axis the outcome waits on with no issue
   (SKILL.md §Core rule; the chart read as §Shared reads it) is drafted and
   created instead (`save_issue` with `team`, `title` and `project`), and the
   project stays open. Otherwise:

   > 종료: <what landed — or, where every issue was canceled, why, from the
   > canceled issues' comments (`list_comments` with `issueId`)>. PR: <the
   > PRs, from each closed issue's attachments (`get_issue`)>. 남는 것: <Open
   > questions still standing that the outcome does not wait on, and
   > follow-up work with where it lives outside this project — or none>.

   Where no source gives the reason, the draft shows the gap and the write
   waits on confirmation. `save_comment` with `projectId`, unless a 종료 line
   already stands newer than the latest issue close (`completedAt`,
   `canceledAt`) and the latest 재개 line; then `save_project` with `id` and
   `state: "canceled"` where every issue was canceled, `state: "completed"`
   otherwise; then list the issues once more, and an open one takes step 3.
3. **A closed project that holds an open issue serving its Proposed outcome
   reopens**, the 재개 line being the decision comment the host's rule asks
   for:

   > 재개: <the issue> — <the part of the Proposed outcome it serves>.

   `save_comment` with `projectId`, unless the latest lifecycle line is a
   재개 naming that issue; then `save_project` with `id` and
   `state: "started"`. An issue that pursues a new outcome moves instead to a
   successor project — on a retry, one already created whose Proposed outcome
   is the outcome the issue pursues (`list_projects` with `fields` including
   `description`, every page), else `save_project` with
   `name`, `addTeams`, `labels` carrying the area label, `description` (its
   Problem linking the predecessor's 종료 comment, or the predecessor where it
   has none) and `state: "started"` — then `save_issue` with `id` and
   `project` set to the successor.

## Status update (Pulse)

Where the host's instructions call for one: the cutoff is the latest prior
update's `createdAt` (`get_status_updates` with `type: project`, `project` and
`orderBy: createdAt`), or the project's creation where there is none. The body
reports what got settled since — the decision lines after the cutoff, and the
issues completed or canceled after it (`list_issues` with `project`,
`updatedAt` set to the cutoff, `includeArchived: true` and `fields` including
`statusType`, `completedAt` and `canceledAt`, every page, kept by
`completedAt` or `canceledAt`) — and what the host's trigger for this update
names: the open act of the user's the work parks on, or the verification
evidence just recorded. Each deploy fact carries the time its source gives. Then `save_status_update` with
`type: project`, `project` and `body`, without `health`
(SKILL.md §Core rule).

## Caveats learned in the field

- Milestones have no explicit sortOrder parameter on write; creation order
  fixes display order. Plan gate creation order accordingly.
- Project health (On track / At risk) is permanently manual in Linear,
  never auto-derived state.
- The GitHub integration transitions issue status only when the team's Git
  automations mapping is configured (Team Settings → Workflow) and the PR
  references the issue (identifier in the branch name, identifier in the PR
  title, or magic word in the PR description). A title identifier links the
  issue and moves it on merge just as the other two do — observed: an issue
  named in a PR title closed on merge, while one named only after "Part of"
  in the description stayed open. To reference another unit without closing
  it, keep its identifier out of the PR title and name it in the description
  with a non-closing word ("Part of", which still moves the issue on the PR's
  events before merge) or with "Related to", which moves no state
  (https://linear.app/docs/github#magic-words). When automation seems dead,
  check those two wires — the mapping and the reference — first; the
  never-hand-write-state rule assumes that chain is live.
