# Unfold — Per-Moment Procedures

Detailed execution for `decide`, `group`, the close and reopen writes, the
chart move and the status update. All read Linear as the source of truth for structure and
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
direction; a top-level comment opening `이동:` carries, in their original order,
the decision lines that stood before the chart moved to the project, and the
decision lines written after it stand over it; any other comment is
discussion. The sections are rewritten only by `group` and the decision lines
are where the current direction lives, the latest standing over the earlier.
An `이동:` comment on a project whose description holds no chart yet marks a
move cut short, which §Moving a chart resumes. This is the one chart loaded, and every
issue stays metadata-only except where a step below names an issue read. The
restriction is on charts: a body a write is about to change is read in that
write's own step.

A unit whose project description holds no chart keeps it on the issue that
carries it — an issue of the project, or the unit's project-less issue, whose
description holds the chart's sections (an empty one possibly omitted) and
whose chart is this unit's, judged against the unit's intent; where more than
one issue could carry it, the session asks rather than choosing. Read that
issue's description and the decision lines standing for the unit — the
carrier's, those on the project's other issues (where an earlier `decide`
placed them by default) and those on the project's own comments — oldest
first; write there until the chart moves (§Moving a chart): `decide` as
`save_comment` with `issueId` and `body`, `group` as `save_issue` with `id`
and `patch`. Once an `이동:` comment stands on the project, `decide` writes on
the project. Where no issue carries a chart either, the moment says so and
asks rather than writing.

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
4. Cull the draft under SKILL.md §Output discipline.
5. On confirmation, or directly where standing authorization covers the
   write, read the chart's owner again (§Shared), then `save_comment` with
   `projectId` and `body` — or `issueId` and `body` on a chart an issue
   carries.

A decision that changes the dependency topology also writes the edge change
(`save_issue` with the issue's `id` and `blockedBy` / `removeBlockedBy`)
alongside its comment.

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
   SKILL.md §Output discipline. The chart's owner is resolved once: the project
   (`save_project` with `id`), or the issue that carries the chart under
   §Shared (`save_issue` with `id`); the read immediately before the owner's
   write checks it again, and where the chart has moved the regrouping
   restarts from step 0. On confirmation, or directly where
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

## Moving a chart

When a chart moves from the issue carrying it to the project — at the close of
a project whose chart is on a carrier, or when a project is created for a
project-less unit — is the host's promise-unit rule's. Each write goes out on
confirmation, or directly where standing authorization covers it:

1. `save_comment` with `projectId` and a `body` opening `이동:`, carrying every
   decision line standing for the unit (§Shared), in their original order,
   each with its date, and saying it moves the chart and sets no new
   direction.
2. `save_project` with `id` and a `patch` that prepends the chart, keeping
   what the description already held; the description holding the chart
   marks the move done.
3. On the carrier, `save_issue` with `id` and a `patch` replacing the moved
   chart sections with a link to the project, keeping its other content.
4. The carrier's state changes only where the host's rule says its cleanup
   runs and the carrier is not already closed: `save_issue` with `id` and its
   completed state.

A move cut short after step 1 resumes from step 2.

## Close and reopen — the writes

When a project closes or reopens, which session does it, and which terminal
state it takes, is the host's promise-unit rule's; these are the writes it
makes. Each goes out on confirmation, or directly where standing
authorization covers it. A 종료 line counts as already written only when it
stands after the latest 재개 line, and a 재개 line only when it stands after
the latest 종료 line.

**Close.** Where the chart still lives on a carrier issue (§Shared), §Moving
a chart runs first. Then the 종료 line:

> 종료: <what landed — or, where the rule's terminal state is canceled, why>.
> PR: <the PRs, from each closed issue's attachments (`get_issue`)>. 남는 것:
> <Open questions still standing that the outcome does not wait on, and
> follow-up work with where it lives outside this project — or none>.

`save_comment` with `projectId` and the 종료 `body`, then `save_project` with
`id` and `state` set to the terminal state the rule selects (`"completed"`,
or `"canceled"` with the reason in the 종료 line).

**Reopen.** The 재개 line is the lifecycle line that records the reopen the
host's rule asks for:

> 재개: <the issue> — <the part of the Proposed outcome it serves>.

`save_comment` with `projectId` and the 재개 `body`, then `save_project` with
`id` and `state: "started"`. Work toward a new outcome starts a successor project
instead, created as SKILL.md §Project resolution creates one, its Problem
linking the predecessor's 종료 comment.

## Status update (Pulse)

Where the host's instructions call for one, they also say what it reports.
The cutoff is the latest prior update's `createdAt` (`get_status_updates` with
`type: project`, `project` and `orderBy: createdAt`), or the project's
creation where there is none; issues closed since are read with `list_issues`
(`project`, `updatedAt` set to the cutoff, `includeArchived: true`, `fields`
including `statusType`, `completedAt` and `canceledAt`, every page). Then
`save_status_update` with `type: project`, `project`, `body` and, wherever a
prior update exists, `health`: the latest prior update's value, read from
`get_status_updates` immediately before the write (`get_project` does not
return it), unless the host's instructions give the value for this update. A
first update omits `health`.

## Caveats learned in the field

- Milestones have no explicit sortOrder parameter on write; creation order
  fixes display order. Plan gate creation order accordingly.
- Project health (On track / At risk) is permanently manual in Linear,
  never auto-derived state, and a status update written without `health`
  sets it to On track, over a first update and an existing value alike.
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
