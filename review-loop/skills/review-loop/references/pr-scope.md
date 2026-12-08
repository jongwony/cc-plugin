# PR Scope and Landing

Load for PR scope before the first review; prepare landing before the first repair and
consult again when repairs change head. Use the host's repository/GitHub tools; `gh` below
is an example binding.

1. Resolve the explicit PR, or detect the current branch's PR with `gh pr view`. Capture
   `headRefOid`, `baseRefName`, the resolved merge-base used by the diff, changed paths, and
   diff statistics. Materialize the revisions locally.
2. Review from a checkout of that PR head; fetching the commit alone does not update the
   files a reviewer reads. If local `HEAD` differs, reconcile in a suitable
   checkout/worktree or report the mismatch and stop. Preserve unrelated local work;
   overlapping dirt is stowed or adopted before PR review, and a clean worktree keeps local
   content out of a committed-tree pointer.
3. If the base branch is itself a PR, fetch its current head and test whether the captured
   cut remains its ancestor; a rewrite may break that relation. On a broken relation,
   present the cut, lower PR head, and intervening changes and stop for recovery direction.
4. Before the first repair, resolve any pending landing under Phase 0 and prepare it;
   read-only review proceeds from the PR checkout meanwhile. `head` appends repairs to the
   reviewed head; `stacked` cuts a layer from it. With GitHub stacks, check the
   `github/gh-stack` extension and resolve existing ordered membership and the bottom base
   first; report a missing capability rather than claiming a link.
5. For a stacked layer on GitHub stacks, after the first committed repair and before
   re-review, link it following `gh stack link --help` so existing members and a
   non-default bottom base are preserved, then verify the resulting PR bases and stack
   membership; a base chain alone does not establish linkage.
6. Before re-review, resolve the selected destination's new local head.
   On a stack, re-reading the lower PR's `headRefOid` would omit the repairs: use the
   layer's head. A head changed since the latest round by no loop writer is `moved`.

The resulting verdict covers the reviewed range, the repair layer included when stacked. A
later invocation on the upper PR resolves its own incremental base. The repair layer records
its relationship to the reviewed PR and declares no closing issues of its own; exit recording
follows the work's issue links as [exit handover](exit-handover.md) says.

## Delegation

Where a starting session apart from the driving session holds a delegation Phase 0 rule 4's
harvest found reaching a decision, none assumed (`premise/recognition-and-authority.md`
§Judgment Across Delegation), its answer settles it; a repair resting on a value only the user
holds, placing a silent wrong result, an unrecoverable consequence or an authority escape outside
the contract, Phase 4 step 2's risk, the beyond-the-ask batch and the chain decisions §Chains and the state file reserves take the user's own even then. An answer is recorded when
given, with who answered, its ground and the alternatives it set aside, its commits attached
when they land.

## Landing (Phase 0 rule 3)

For PR repairs, relay an already-settled `head` or `stacked` landing, a stated standing
practice included, with the reading and its basis. When unsettled, review and dispose
read-only and ask before the first repair; silence at that gate stops repairs. Hold the
settled landing for this invocation, keeping the captured review base. A correction before
repairs are committed replaces a misread designation; after commits, show what landed
where and stop for recovery direction. A different landing belongs to a new invocation.

## Harvest (Phase 0 rule 4)

The loop-start harvest takes the state file at
the path the host reference names, whose outstanding repairs enter round 1 as findings
Phase 2 verifies on the current artifact, whose decisions the user's own answer, or a delegated
one (a chain's where `store` took it), settles where the basis it cites still holds (the beyond-the-ask batch regardless), and whose
other open decisions enter this invocation's exit decisions, re-judged on the current artifact for
whether it still stands, its consequence and merge-blocking flag — a delegated reply that arrived after an earlier exit is
written here, as §Chains and the state file or §Delegation records it. An exit after PR
resolution and before the harvest still hands over that file's open decisions.

## Provenance (Phase 2)

`loopIntroduced` is on the change's side and ahead of the others, where it was
absent at the PR head before the first loop repair and a loop repair supplies it. A `loopIntroduced` survivor names the
loop repair's commit, the invariant it promised and the counterexample, insertions and
cross-file regressions included; a defect that would hold under any wording of loop-written
text takes the base's provenance.

## Chains and the state file

A chain is an invariant a loop repair promised and its descendants. Which chain a
`loopIntroduced` finding Phase 3 keeps belongs to, and whether it is a new link, is the driving
session's reading by the recurrence rule's identity: a failed rewrite on a new head is a new
link, and two reports of one failure on one head are one. That reading is recorded in the state
file with the invariant, fix predicate, site and loop repair commit, a new link written as
`Event.link` under the chain's key; links count across rounds and invocations. A first link
whose repair Phase 3 reads writable is repaired as Phase 4 step 3 says for PR scope, any other
is a decision taking the user's own answer; from the second link on, a link is the root-or-local decision, a broken loop addition left in
the head blocking the merge, unless an answered direction takes it in before that answer's
repair lands, or its root is verified on a chain not spent: that root is removed as Phase 3 settles, the link still
counted, its ground, removal and commit under Relay. The starting session's answer to the decision, where §Delegation reaches
it and no answer, the user's own included, has yet settled the chain, is written as `Event.answer` and its record in one update,
and a writer acts on it only once `store` records it; an answer `store` does not take is
recorded as not taken and goes to the exit's decisions. A chain verification shows violated again after its answered repair
landed, by any counterexample, is spent: its findings, a verified root's included, go to the exit's decisions for the
user's own answer, no delegated one written, merge-blocking ones flagged, asking to reconsider
the approach as SKILL.md Phase 3's Recurrence asks it.

The driving session keeps the per-PR state file the host reference names: the captured base
and the PR head before the first loop repair; the landing and the current head; the sources
and the scope; each beyond-the-ask repair's scope and commit; each chain's links as read above,
with its answer and spend; the user's decisions in their own words and the delegated answers
with their provenance; the open decisions and outstanding repairs; and a pointer to each
finding's evidence and provenance. The user's batch is written to it before any writer acting
on it is dispatched. Each round's trace is also appended to the trace beside the state file.

## Scope beyond the ask

A pre-existing-side repair licensed under the user's design delegation, and a defect
any beyond-the-ask repair supplies (its chain link still written), are beyond-the-ask work, written
only as this section says: each lands in its own commit, riding along
only in a pass that writes an in-scope repair unless the user's batch takes it in; otherwise its
non-blocking candidates read as Judgment (an unentrusted scope decision) and go unwritten to
the exit's decisions; the user's answer picks one batch,
by default between invocations, recorded as
their decision and not reopened; the rest, every non-blocking candidate after it, and any left
at the merge go to successor work. Merge-blocking
beyond-the-ask work keeps ordinary handling; a pre-existing defect blocks the merge only where
this change exposes or worsens it.

## The PR's reading (exit)

The exit also hands over the PR's reading, and the starting session, or the driving
session where none is separate, writes it into the PR carrying the commits (a stacked layer's,
linked from the reviewed PR; the reviewed PR where no layer was cut): each verified root removed
with its ground and commit, as inferred unless the user's answer chose it; each beyond-the-ask commit with the defect
it repairs — written on the loop's own reading with the ground that admitted it, or on the user's
answer — apart from the beyond-the-ask work still open as decisions, and the delegated answers
with §Delegation's answer record.
Dispositions, other chain state and the state file's other contents stay out of the PR body.
