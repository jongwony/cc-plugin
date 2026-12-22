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

## Landing (Phase 0 rule 3)

For PR repairs, relay an already-settled `head` or `stacked` landing, a stated standing
practice included, with the reading and its basis. When unsettled, review and dispose
read-only and ask before the first repair; silence at that gate stops repairs. Hold the
settled landing for this invocation, keeping the captured review base. A correction before
repairs are committed replaces a misread designation; after commits, show what landed
where and stop for recovery direction. A different landing belongs to a new invocation.

## Harvest (Phase 0 rule 4)

The loop-start harvest takes the state file at the path the host reference names: its
outstanding repairs enter round 1 as findings Phase 2 verifies on the current artifact; its open
judgments enter `judgments`, each re-judged on the current artifact for whether it still stands,
its consequence and `Rests`, an answer of the user's that arrived after an earlier exit written
there as `Answered`; its governing intent, its `Decided` and `Answered` records, and its diagnosed rewrites, clauses returned to their principle and recurrence history carry into this invocation. An exit after PR resolution and before the harvest still hands over that file's
open judgments.

## Provenance (Phase 2)

`loopIntroduced` is on the change's side and ahead of the others, where it was
absent at the PR head before the first loop repair and a loop repair supplies it. A `loopIntroduced` survivor names the
loop repair's commit, the invariant it promised and the counterexample, insertions and
cross-file regressions included; a defect that would hold under any wording of loop-written
text takes the base's provenance. A `loopIntroduced` survivor's repair re-derives the clause once
from the obligation its invariant serves, with that history in the writer's hand, except on
a recurrence.

## The state file

The driving session keeps the per-PR state file the host reference names: the captured base and
the PR head before the first loop repair; the landing and the current head; the sources and the
scope; the governing intent and the `Decided` and `Answered` records, the user's words in their
own words with the session and turn they come from; each diagnosed
rewrite, each clause returned to its principle and each recurrence, by clause or invariant, with the repairs it followed; the open judgments and outstanding repairs;
and a pointer to each finding's evidence and provenance. Each round's trace is also appended to
the trace beside the state file.

## Scope beyond the ask

A pre-existing-side repair, and a defect any beyond-the-ask repair supplies, are beyond-the-ask
work. Where this change exposes or worsens the defect, or a loop repair supplies it, it is written as in-scope work is. Taking other beyond-the-ask work is a judgment: it is
written only in a pass that writes an in-scope repair, or as the user's selected batch, each in
its own commit and named in the PR's reading; granted work with no such pass, and every later
candidate once a batch is recorded, goes to successor work. Ungranted, it is open, and the user's answer picks one batch, by default between invocations,
recorded and not reopened.

## The PR's reading (exit)

The exit also hands over the PR's reading, and the starting session, or the driving
session where none is separate, writes it into the PR carrying the commits (a stacked layer's,
linked from the reviewed PR; the reviewed PR where no layer was cut): each verified root removed,
once, with its verification ground and commit, as inferred unless the user's answer chose it; the `Decided` and, apart from them, the
`Answered` records — each beyond-the-ask commit a scope judgment admitted under the one that chose it, with the defect it
repairs — the `Decided` ones with the grant's words quoted, the `Answered` ones with the user's
words; each clause returned to its principle, by whatever repair; each beyond-the-ask commit written as in-scope work, with the defect it repairs and the
ground §Scope beyond the ask wrote it on; and the
judgments still open. Dispositions and the state file's other contents stay out of the
PR body.
