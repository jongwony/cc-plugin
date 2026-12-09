# Promise unit — transition table (single source for the Lean model)

This table is what `PromiseUnit/Model.lean` reads; its docstrings cite rows as P#, I#, S#, N#.

A project is the slow layer of pace layering: it is born with its first issue, closes on its own when it holds no open issue, and reopens when an issue serving the same promise attaches; a project left Active with no open issue goes to the morning brief as a closable project.

Source of the rule: a draft converged through a Delphi consult, revised by the decision comments on the promise's own Linear project.

Actors: choi · session (a Claude session or Stint) · git (Linear's Git automation on merge) · aiward · morningBrief.
Parameters (Linear team settings, not judgments): parentAutoClose, subIssueAutoClose.
Judgments (opaque): servesPromise (an issue serves an existing project's Proposed outcome), "no project serves the issue" (P1), blocksNextStep, prodEffect ∈ {none, prod, unknown}, allCriteriaEvidenced, choiWord (choi's recorded word to cancel a withdrawn issue).
Scope: personal workspace. The work team's application is planned separately (ROO-425).

## Pace layering, two scales

| | session ↔ issue | issue ↔ project |
|---|---|---|
| fast | session | issue |
| slow | issue (work record) | project (decisions and intent) |
| slow layer born | when the session's work is worth recording; search existing issues before creating one | with its first issue, when no existing project serves it (search open and completed projects first) |
| slow layer closes | by its own criterion: PR merge, or every criterion evidenced | when it holds no open issue (and held at least one) |
| slow layer reopens | never (a new issue instead) | when an issue serving the same promise attaches |

## M1 — Promise (one Linear project; chart = project description + decision comments)

Issue kinds: implementation · verification (post-merge, blockedBy an implementation or deploy issue) · deploy (the deploy ladder step after an implementation issue) · go-ahead (choi's, for the implementation or deploy issue that reaches production) · decision (choi's, a step waits on it).

| # | State | Event | Actor | Guard | Next |
|---|---|---|---|---|---|
| P1 | — | firstIssue | session | no open or completed project serves the issue | Active (project created with the issue; chart written) |
| P2 | Active | attachIssue | session | the issue serves this promise | Active |
| P3 | Active | issueClosed | git or session | another issue of the project stays open | Active |
| P4 | Active | lastIssueClosed + closeCheck | session (same pass as the close) | project held ≥1 issue and now holds none open | Closed (session writes the closing note as a project comment: what landed, the PRs, what stays open as knowledge) |
| P5 | Closed | attachIssue | session | the issue serves this closed promise's Proposed outcome | Active (decision comment records the issue that reopened it) |
| P6 | Closed | newOutcome | session | the issue pursues a new outcome | new project via P1, its description linking the closing note (P6 opens a second project and is outside the single-project model) |
| P7 | Active | choiCloses (go-ahead or decision) | choi | the issue is open | Active; the issue closes Done (approval) or Canceled (refusal); a go-ahead feeds its step's gate (M1 rules) |
| P8 | Active | deploy | session | the deploy issue is open, its implementation issue is closed Done, and the step's go-ahead gate passes (P7 rules) | Active; the deploy issue closes Done |
| P9 | Active | cancelGated | session, on choi's recorded word | choi's recorded word to cancel exists, and the issue is open and withdrawn: an implementation or deploy step whose latest go-ahead is closed Canceled; a deploy whose implementation issue is closed Canceled; a verification whose blocker (an implementation or deploy issue) is closed Canceled (the cancel cascades) | Active; the issue closes Canceled |

Rules carried by the table:
- Acts of choi (a production or unknown-effect go-ahead, a decision a step waits on) are issues, so they hold the project open. A question naming choi that blocks a named step is filed as a decision issue, never left as a chart question. A decision issue holds the project open; whether it also gates its step is the session's, not modelled (only go-aheads gate a step).
- choi closes a go-ahead Done for approval and Canceled for refusal. A Canceled go-ahead is closed; the step it gated, and the issues gated on that step, stay open until choi re-asks (a new go-ahead issue) or the session cancels them on his word (P9). Meanwhile S7 sends them to the morning brief.
- The go-ahead gate of a step (P7 rule, merge or deploy alike): the go-ahead keys on the step that reaches production — the deploy issue where production runs apart from the merge, the implementation issue where the merge itself deploys — and the latest go-ahead filed for the step decides it. Open blocks; closed Done by choi admits; Canceled blocks whatever prodEffect the step is judged to have. With no go-ahead for the step, its prodEffect must be none. A re-ask after a refusal is a new go-ahead issue (issues never reopen).
- A gated issue withdrawn by a refusal closes Canceled (P9); Canceled is the step's withdrawal, Done its completion. A Canceled blocker withdraws what it blocks rather than leaving it Blocked forever.
- Where a deploy issue exists for an implementation issue, the post-merge verification is blockedBy the deploy issue, not the implementation issue: a verification closes only on its evidence, and evidence of a production change cannot exist before the deploy.
- An index a kind carries names an issue of the right kind: a verification's blocker is an implementation or deploy issue, a deploy follows an implementation issue, a go-ahead names an implementation or deploy step. Opening (P1) and attaching (P2, P5) an issue check none of this. The model gives a verification one blocker; I2's "all blockedBy" reads that one.
- P4's "held ≥1 issue" guard overlaps P1 (a project is born with its first issue). Both stay: P1 prevents the empty project, and P4's guard states the same requirement at the close. N4 models the convention that has neither (the model's `emptyAllowed` drops both).
- Open — how S7 and P9 read a refusal once its step is partly or fully done. Not settled:
  - A go-ahead filed and refused after its step completed: S7 flags a verification directly blocked by the completed step, P9 cannot cancel it (its blocker is Done, not Canceled), and I5 still closes it Done. A deploy after the late-refused implementation is flagged by S7 too, cannot be cancelled under P9 (its implementation is Done), and still deploys under P8.
  - Cancellation runs only in cascade order: a verification, or a deploy after a refused implementation, cannot be cancelled before its refused step is.
  - After a re-ask that follows a partial cancel, the verification left open (withdrawn by its cancelled blocker) has no signal; P9 can still cancel it.
  - An act of choi no step waits on — a go-ahead a newer one for the same step superseded, a go-ahead filed for a step already closed, or a decision whose step already closed — holds the project Active, and neither S6 nor S7 flags it (S2 depends on the session's judgment that a step waits on it).
  - choi refuses a deploy step's go-ahead before its implementation issue merges: the deploy and its verification can be cancelled (P9), and S7 flags the open refused deploy. The implementation issue is not among the deploy's gated issues: the deploy's refusal does not withdraw it, and its merge (no production effect) still passes.
- P4's close check runs in the same pass as the close; that timing is the session's obligation, not a transition's. A check the session misses leaves the project for S6.
- Convention, not enforced by any transition: ladder issues the end condition requires (deploy, post-merge verification) are created before the last implementation issue merges. Created later, where the last implementation issue merged was the project's last open issue and the session runs P4's check in the same pass, the project closes and reopens when the ladder issue attaches (P4 then P5) within one session.

## M2 — Issue pair (implementation issue + post-merge verification sibling, `blockedBy` edge)

| # | Issue | State | Event | Actor | Guard | Next |
|---|---|---|---|---|---|---|
| I1 | impl | Open | merge | git | PR carries its id, and the step's go-ahead gate passes (P7 rules) | Done |
| I2 | verif | Blocked | blockersDone | git (via I1) or session (via P8) | all blockedBy Done (the implementation issue, or its deploy issue where one exists); a blocker closed Canceled withdraws the verification instead (P9) | Unblocked |
| I3 | verif | Unblocked | take | session | — | Held |
| I4 | verif | Held | release | session | session ends without closing | Unblocked |
| I5 | verif | Held | closeOnEvidence | session | every criterion has evidence | Closed Done |

The verification sibling is never a sub-issue. A verification closes Done only on its evidence (I5); Canceled is the step's withdrawal (P9). M2 models the evidence close only. M1 abstracts Held: its evidence close needs no take; M2 models take and release (I3, I4).

## M3 — Signal routing (what reaches choi)

Rows start at S2; S1 is not used.

| # | Observation | Route |
|---|---|---|
| S2 | an open issue of choi's act (go-ahead or decision) names a step waiting on it, still pending after checking the PR, the holding session and later decision comments (a judgment apart from S4's chart-level "unsettled") | push (once per state change; the consumer, aiward, holds what it already pushed) |
| S3 | verification sibling not Closed, all blockers Done, and no live session working it (judged by live sessions, not by status Held/Unblocked) | morningBrief ("push forward") |
| S4 | chart open question naming choi as decider, still unsettled after later decision comments, blocking no named step | morningBrief ("push forward") |
| S6 | project Active with ≥1 issue and none open (the close was missed off-session: choi closed the last act's issue, an issue moved or was canceled, a session ended) | morningBrief ("closable project") |
| S7 | the latest go-ahead for a step closed Canceled, and an issue gated on that step still open (the step, a deploy after it, or a verification blocked by either) | morningBrief ("push forward"), until choi re-asks or the gated issues are cancelled. A re-ask ends S7 even after some gated issues were cancelled (what follows is open in the M1 rules) |
| S5 | anything else | silent |

Closing needs no act of choi. A blocking question naming choi reaches S2 by being filed as a decision issue (M1 rules); left unfiled it would fall to S5.

## Negative controls (conventions the rule replaces)

| # | Convention | Trace | Violates |
|---|---|---|---|
| N1 | chart issue id on the branch (old cc-plugin/stint branch naming) | merge → Git automation moves the chart issue to Done while other issues of the promise stay open | "a promise closes only when it holds no open issue" — witness ROO-315 |
| N2 | parent issue as the promise, parentAutoClose = true | last child merges (every implementation child closed Done) → parent Done while a verification sibling (not a child) stays open | same |
| N3 | verification as a sub-issue, subIssueAutoClose = true | parent Done → verification Done | "verification closes only on evidence" — cf. ROO-317, ROO-323 |
| N4 | a project allowed to exist with no issue | close check on an empty project → Closed vacuously | "closed ⇒ held ≥1 issue" — prevented by P1 and P4's guard (M1 rules) |
