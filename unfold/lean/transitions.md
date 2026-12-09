# Promise unit — transition table (single source for the Lean model)

This table is what `PromiseUnit/Model.lean` reads; its docstrings cite rows as P#, I#, S#, N#.

A project is the slow layer of pace layering; how it is born, closes and reopens is the issue ↔ project column of the table below, and S6 routes a project left Active with no open issue.

Source of the rule: a draft converged through a Delphi consult, revised by the decision comments on the promise's own Linear project.

Actors: choi · session (a Claude session or Stint) · git (Linear's Git automation on merge) · aiward · morningBrief.
Parameters (Linear team settings, not judgments): parentAutoClose, subIssueAutoClose.
Judgments (opaque): servesPromise (an issue serves an existing project's Proposed outcome), "no project serves the issue" (P1), blocksNamedStep (a question naming choi blocks a named step), prodEffect ∈ {none, prod, unknown}, allCriteriaEvidenced, choiWord (choi's recorded word to cancel a withdrawn issue); for the signals, S2's namesWaitingStep (a step names the act and waits on it) and stillPending (still pending after checking the PR, the holding session and later decision comments), S3's liveSessionWorking, and S4's settled.
Scope: personal workspace. The work team's application is planned separately (ROO-425).

## Pace layering, two scales

| | session ↔ issue | issue ↔ project |
|---|---|---|
| fast | session | issue |
| slow | issue (work record) | project (decisions and intent) |
| slow layer born | when the session's work is worth recording; search existing issues before creating one | with its first issue, when no existing project serves it (search open and completed projects first) |
| slow layer closes | by its own row: I1, I5, P7–P9 | when it holds no open issue (and held at least one) |
| slow layer reopens | never (a new issue instead) | when an issue serving the same promise attaches |

## M1 — Promise (one Linear project; chart = project description + decision comments)

Issue kinds: implementation · verification (post-merge, blockedBy an implementation or deploy issue) · deploy (the deploy ladder step after an implementation issue) · go-ahead (choi's, for the implementation or deploy issue that reaches production) · decision (choi's, a step waits on it).

| # | State | Event | Actor | Guard | Next |
|---|---|---|---|---|---|
| P1 | — | firstIssue | session | no open or completed project serves the issue | Active (project created with the issue; chart written) |
| P2 | Active | attachIssue | session | the issue serves this promise | Active |
| P3 | Active | issueClosed | git, session, or choi (P7) | another issue of the project stays open | Active |
| P4 | Active | lastIssueClosed + closeCheck | session (same pass as the close) | project held ≥1 issue and now holds none open | Closed (session writes the closing note as a project comment: what landed, the PRs, what stays open as knowledge) |
| P5 | Closed | attachIssue | session | the issue serves this closed promise's Proposed outcome | Active (decision comment records the issue that reopened it) |
| P6 | Closed | newOutcome | session | the issue pursues a new outcome | new project via P1, its description linking the closing note (P6 opens a second project and is outside the single-project model) |
| P7 | Active | choiCloses (go-ahead or decision) | choi | the issue is open | Active; the issue closes Done (approval) or Canceled (refusal); a go-ahead feeds its step's gate (M1 rules) |
| P8 | Active | deploy | session | the deploy issue is open, its implementation issue is closed Done, and the step's go-ahead gate passes (P7 rules) | Active; the deploy issue closes Done |
| P9 | Active | cancelGated | session, on choi's recorded word | choi's recorded word to cancel exists, and the issue is open and withdrawn: an implementation or deploy step whose latest go-ahead is closed Canceled; a deploy whose implementation issue is closed Canceled; a verification whose blocker (an implementation or deploy issue) is closed Canceled (a Canceled blocker makes what it blocks cancellable) | Active; the issue closes Canceled |

Rules carried by the table:
- Acts of choi (a production or unknown-effect go-ahead, a decision a step waits on) are issues, so they hold the project open. A question naming choi that blocks a named step is filed as a decision issue, never left as a chart question. A decision issue holds the project open; whether it also gates its step is the session's, not modelled (only go-aheads gate a step).
- choi closes a go-ahead Done for approval and Canceled for refusal. A Canceled go-ahead is closed; the step it gated, and the issues gated on that step, stay open; S7 flags them until choi re-asks (a new go-ahead issue) or the session cancels them (P9).
- The go-ahead gate of a step (P7 rule, merge or deploy alike): the go-ahead keys on the step that reaches production — the deploy issue where production runs apart from the merge, the implementation issue where the merge itself deploys — and the latest go-ahead filed for the step decides it. Open blocks; closed Done by choi admits; Canceled blocks whatever prodEffect the step is judged to have. With no go-ahead for the step, its prodEffect must be none. A re-ask after a refusal is a new go-ahead issue (issues never reopen).
- A gated issue withdrawn by a refusal closes Canceled (P9); Canceled is the step's withdrawal, Done its completion. A Canceled blocker makes what it blocks cancellable on choi's word (P9).
- Rule, not enforced by any transition: where a deploy issue exists for an implementation issue, the post-merge verification is blockedBy the deploy issue, not the implementation issue — a verification closes Done only on its evidence, and evidence of a production change cannot exist before the deploy. A verification that names the implementation instead closes while the deploy is open (`deploy_blocker_is_convention`).
- An index a kind carries names an issue of the right kind: a verification's blocker is an implementation or deploy issue, a deploy follows an implementation issue, a go-ahead names an implementation or deploy step. Opening (P1) and attaching (P2, P5) an issue check none of this. The model gives a verification one blocker, the one it names; I2 and S3 read that one.
- P4's "held ≥1 issue" guard overlaps P1 (a project is born with its first issue). Both stay: P1 prevents the empty project, and P4's guard states the same requirement at the close. N4 models the convention that has neither (the model's `emptyAllowed` drops both).
- Open — cases the model found, not settled by the rule. Each is pinned by its named run, and the run is its trace. No failure has been observed under any of them in a real promise project. The rule and the model are not extended for them in advance. The first three cases below are settled when a real promise project meets one, carried by ROO-466 "Lean 모델이 찾은 미관찰 경계 사례를 실제 약속 프로젝트에서 만났을 때 규칙에 반영한다"; the other cases wait on choi's decision. The runs record the model's reading, not a rule.
  - A partial cancel and a re-ask: after a refused step is cancelled and choi re-asks, S7 is silent, and P9 can still cancel the leftover verification withdrawn by the cancelled blocker — `reask_after_partial_cancel_silences_s7`.
  - A go-ahead no step waits on: an open go-ahead superseded by a newer one, or filed for a step already closed, holds the project Active, and S2 (for it, with no step waiting), S6 and S7 are silent — `orphan_go_ahead_holds_project_silently`.
  - A deploy refused before its implementation merges does not withdraw the implementation: P9 cannot cancel it, and once the deploy and its verification are cancelled S6 and S7 are silent — `refused_deploy_leaves_impl`.
  - A decision no step waits on holds the project Active, and S2 (for it, with no step waiting), S6 and S7 are silent — `orphan_decision_holds_project_silently`.
  - A go-ahead filed and refused after its step completed: S7 flags the project, P9 cannot cancel the deploy after the step, and that deploy still deploys — `late_refusal_deploy_still_deploys`.
  - Several refused steps that share gated issues — `two_refusals_share_verification`.
  - Two go-aheads filed for one step, the earlier one approved and the newer one still open: the newer decides the step, and the merge stays blocked although choi approved — `earlier_approval_under_open_reask_blocks`.
  - A deploy issue that choi approved and no live session works: S2 for its go-ahead, S3 for the verification it blocks, S6 and S7 are silent (S3 covers verifications only; widening it to deploy issues is choi's to decide) — `unworked_approved_deploy_silent`.
- P4's close check runs in the same pass as the close; that timing is the session's obligation, not a transition's. A check the session misses leaves the project for S6.
- Convention, not enforced by any transition: ladder issues the end condition requires (deploy, post-merge verification) are created before the last implementation issue merges. Created later, where the last implementation issue merged was the project's last open issue and the session runs P4's check in the same pass, the project closes and reopens when the ladder issue attaches (P4 then P5) within one session.

## M2 — Issue pair (implementation issue + post-merge verification sibling, `blockedBy` edge)

| # | Issue | State | Event | Actor | Guard | Next |
|---|---|---|---|---|---|---|
| I1 | impl | Open | merge | git | PR carries its id (a fact of the merge the model does not represent), and the step's go-ahead gate passes (P7 rules) | Done |
| I2 | verif | Blocked | blockersDone | git (via I1) or session (via P8) | the blocker the verification names is closed Done (which issue it should name: M1 rules); a blocker closed Canceled makes the verification cancellable instead (P9) | Unblocked |
| I3 | verif | Unblocked | take | session | — | Held |
| I4 | verif | Held | release | session | session ends without closing | Unblocked |
| I5 | verif | Held | closeOnEvidence | session | every criterion has evidence | Closed Done |

The verification sibling is never a sub-issue. A verification closes Done only on its evidence (I5); its Canceled close is P9's (M1 rules). M2 models the evidence close only. M1 abstracts Held: its evidence close needs no take; M2 models take and release (I3, I4). M2's blockersDone is the observation that the named blocker is Done, made once whether the blocker closed before or after the verification was filed.

## M3 — Signal routing (what reaches choi)

Rows start at S2; S1 is not used.

| # | Observation | Route |
|---|---|---|
| S2 | an open issue of choi's act (go-ahead or decision) that a step names and waits on, still pending after checking the PR, the holding session and later decision comments (a judgment apart from S4's chart-level "unsettled") | push (once per state change; the consumer, aiward, holds what it already pushed) |
| S3 | verification sibling not Closed, the blocker it names Done, and no live session working it (judged by live sessions, not by status Held/Unblocked) | morningBrief ("push forward") |
| S4 | chart open question naming choi as decider, still unsettled after later decision comments, blocking no named step | morningBrief ("push forward") |
| S6 | project Active with ≥1 issue and none open (the close was missed off-session: choi closed the last act's issue, an issue moved or was canceled, a session ended) | morningBrief ("closable project") |
| S7 | in an Active project, the latest go-ahead for a step closed Canceled, and an issue gated on that step still open (the step, a deploy after it, or a verification blocked by either) | morningBrief ("push forward"), until choi re-asks or the gated issues are cancelled |
| S5 | anything else | silent |

Closing needs no act of choi. Left unfiled, a blocking question naming choi falls to S5 (filing: M1 rules).

## Negative controls (conventions the rule replaces)

| # | Convention | Trace | Violates |
|---|---|---|---|
| N1 | chart issue id on the branch (old cc-plugin/stint branch naming) | merge → Git automation moves the chart issue to Done while other issues of the promise stay open | "a promise closes only when it holds no open issue" — witness ROO-315 |
| N2 | parent issue as the promise, parentAutoClose = true | the merge that leaves every implementation child closed Done also closes the parent (the auto-close fires on that merge, not again without another — `parent_autoclose_needs_a_last_merge`) → parent Done while a verification sibling (not a child) stays open | same |
| N3 | verification as a sub-issue, subIssueAutoClose = true | parent Done → verification Done | "verification closes only on evidence" — cf. ROO-317, ROO-323 |
| N4 | a project allowed to exist with no issue | close check on an empty project → Closed vacuously | "closed ⇒ held ≥1 issue" — prevented by P1 and P4's guard (M1 rules) |
