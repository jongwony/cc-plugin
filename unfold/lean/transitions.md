# Promise unit — transition table v2 (single source for the diagram and the Lean model)

v2 follows choi's decision of 2026-12-04 (decision comment on P-ROO-31): a project is the slow layer of pace layering; it is born with its first issue, closes on its own when it holds no open issue, and reopens when an issue serving the same promise attaches. v1 (choi's close decision; ReadyToClose; AwaitingChoi) is superseded. The Delphi endorsement (brief 8) covered v1's closing clauses, not these.

Source of the rule: Delphi-converged draft, brief 8 (facilitating sessions 0671f3ea-7940-48a7-9964-fc0d4053b017 and 28d088ea-fee7-45b0-9d73-25381a9e43f8), revised by the decision above.

Actors: choi · session (a Claude session or Stint) · git (Linear's Git automation on merge) · aiward · morningBrief.
Parameters (Linear team settings, not judgments): parentAutoClose, subIssueAutoClose.
Judgments (opaque): servesPromise (an issue serves an existing project's Proposed outcome), blocksNextStep, prodEffect ∈ {none, prod, unknown}, allCriteriaEvidenced.
Scope: personal workspace. Work team FD: open question.

## Pace layering, two scales

| | session ↔ issue | issue ↔ project |
|---|---|---|
| fast | session | issue |
| slow | issue (work record) | project (decisions and intent) |
| slow layer born | when the session's work is worth recording; search existing issues first (Decision 6) | with its first issue, when no existing project serves it (search open and completed projects first) |
| slow layer closes | by its own criterion: PR merge, or every criterion evidenced | when it holds no open issue (and held at least one) |
| slow layer reopens | never (a new issue instead) | when an issue serving the same promise attaches |

## M1 — Promise (one Linear project; chart = project description + decision comments)

| # | State | Event | Actor | Guard | Next |
|---|---|---|---|---|---|
| P1 | — | firstIssue | session | no open or completed project serves the issue | Active (project created with the issue; chart written) |
| P2 | Active | attachIssue | session | the issue serves this promise | Active |
| P3 | Active | issueClosed | git or session | another issue of the project stays open | Active |
| P4 | Active | lastIssueClosed + closeCheck | session (same pass as the close) | project held ≥1 issue and now holds none open | Closed (session writes the closing note as a project comment: what landed, the PRs, what stays open as knowledge) |
| P5 | Closed | attachIssue | session | the issue serves this closed promise's Proposed outcome | Active (decision comment records the issue that reopened it) |
| P6 | Closed | newOutcome | session | the issue pursues a new outcome | new project via P1, its description linking the closing note |

Rules carried by the table:
- Acts of choi (a production or unknown-effect go-ahead, a decision a step waits on) are issues, so they hold the project open.
- Ladder steps the end condition requires (deploy, post-merge verification) are issues created before the last implementation issue merges, so the project does not close and reopen within one session.
- A merge with prodEffect ∈ {prod, unknown} requires its go-ahead issue closed by choi first.
- Off-session close (the last issue closes on a reviewer merge after the session ended): open question — Linear Automation, or the morning brief lists "closable project" for the next session.

## M2 — Issue pair (implementation issue + post-merge verification sibling, `blockedBy` edge)

| # | Issue | State | Event | Actor | Guard | Next |
|---|---|---|---|---|---|---|
| I1 | impl | Open | merge | git | PR carries its id | Done |
| I2 | verif | Blocked | implDone | git (via I1) | all blockedBy Done | Unblocked |
| I3 | verif | Unblocked | take | session | — | Held |
| I4 | verif | Held | release | session | session ends without closing | Unblocked |
| I5 | verif | Held | closeOnEvidence | session | every criterion has evidence | Closed |

The verification sibling is never a sub-issue; only I5 closes it.

## M3 — Signal routing (what reaches choi)

| # | Observation | Route |
|---|---|---|
| S2 | an open issue of choi's act (go-ahead or decision) names a step waiting on it, still pending after checking the PR, the holding session and later decision comments | push (once per state change) |
| S3 | verification sibling not Closed, all blockers Done, and no live session working it (judged by live sessions, not by status Held/Unblocked) | morningBrief ("push forward") |
| S4 | chart open question naming choi as decider, still unsettled after later decision comments, blocking no named step | morningBrief ("push forward") |
| S6 | project Active with ≥1 issue and none open (off-session close missed) | morningBrief ("closable project") — pending choi's off-session choice |
| S5 | anything else | silent |

v1's S1 (push when ReadyToClose) is retired: closing needs no act of choi.

## Negative controls (conventions the rule replaces)

| # | Convention | Trace | Violates |
|---|---|---|---|
| N1 | chart issue id on the branch (old cc-plugin/stint branch naming) | merge → Git automation moves the chart issue to Done while other issues of the promise stay open | "a promise closes only when it holds no open issue" — witness ROO-315 |
| N2 | parent issue as the promise, parentAutoClose = true | last child merges → parent Done while a verification sibling (not a child) stays open | same |
| N3 | verification as a sub-issue, subIssueAutoClose = true | parent Done → verification Done | "verification closes only on evidence" — cf. ROO-317, ROO-323, FD-2699 |
| N4 | a project allowed to exist with no issue | close check on an empty project → Closed vacuously | "closed ⇒ held ≥1 issue" — prevented by P1 (born with its first issue) |
