# Promise unit — transition table (single source for the Lean model)

This table is what `PromiseUnit/Model.lean` reads; its docstrings cite rows as P#, I#, S#, N#.

A project is the slow layer of pace layering; how it is born, closes and reopens is the issue ↔ project column of the table below, and S6 routes a project whose state no session's close or reopen set right.

Source of the rule: cc-plugin `rules/promise-unit.md` as merged in #415, and the decision comments on the promise's own Linear project.

Actors: choi (the decider of every go-ahead and of a decision that names him; an event carries his recorded word) · session (a Claude session or Stint) · git (Linear's Git automation on merge, and Linear's auto-close settings) · aiward · morningBrief.
Parameters (Linear team settings, not judgments): parentAutoClose, subIssueAutoClose.
Judgments (opaque inputs; a model declares no axiom): servesPromise (an issue serves an existing project's Proposed outcome), "no project serves the issue" (P1), prodEffect ∈ {none, prod, unknown}, contract (a `consent-tiers.md` contract lets the step proceed), the decider's answer (P7), the original a duplicate names (P10), choiWord (choi's recorded word to cancel a withdrawn issue), dropped (a step's work is dropped, P11), allCriteriaEvidenced; for the signals, S2's namesWaitingStep (a named step, the close included, waits on the act) and stillPending, and S3's owesNow and liveSessionMoving (S3's aiwardPushes is S2's route for the same issue, not an input); for filing a chart question (`fileQuestion`), whether choi decides it, settled (the session may settle it) and blocksNamedStep (a named step, the close included, waits on it).
Scope: both Linear workspaces. Where a workspace's own rule narrows which projects are promise projects, when the chart read fires, a new promise's shape, a close's status, or who reopens a project and how the reopen is recorded, that rule decides it, outside the model. The work team's application is planned separately (ROO-425) and is not decided here. Where a chart lives (project description, or a carrier issue until the one-time migration) is not modelled, nor what it gates: a personal-workspace project whose chart has not moved to its description does not close (P4) and is not flagged (S6 (a)).

## Pace layering, two scales

| | session ↔ issue | issue ↔ project |
|---|---|---|
| fast | session | issue |
| slow | issue (work record) | project (decisions and intent) |
| slow layer born | when the session's work is worth recording; search existing issues before creating one | with its first issue, when no existing project serves it (search open and closed projects first) |
| slow layer closes | by its own row: I1, I5, P7–P11 | when it holds no open issue (and held at least one) |
| slow layer reopens | never (a new issue instead) | when a session's attach of a serving issue leaves it holding an open issue (P5) |

## M1 — Promise (one Linear project; chart = project description + decision comments)

Issue kinds: implementation · verification (post-merge, blockedBy an implementation or deploy issue) · deploy (the deploy ladder step after an implementation issue) · go-ahead (choi's, for the implementation or deploy issue that reaches production) · decision (a step, the close included, waits on it; it names its decider, choi or another).

| # | State | Event | Actor | Guard | Next |
|---|---|---|---|---|---|
| P1 | — | firstIssue | session | no open or closed (Completed or Canceled) project serves the issue | Active (project created with the issue; chart written) |
| P2 | Active | attachIssue | session | the issue serves this promise | Active |
| P3 | Active | issueClosed | git or session (I1, I5, P7–P11) | another issue of the project stays open | Active |
| P4 | Active | lastIssueClosed + closeCheck | session (same pass as the close) | project held ≥1 issue and now holds none open | Closed: Canceled where no implementation, deploy or verification issue landed (closed Done), else Completed (`terminal`); the session writes the closing note as unfold §Close and reopen says |
| P5 | Closed | attachIssue | session | the attached issue is open and serves this closed promise's Proposed outcome (attaching a closed issue is outside the model, whose attachIssue appends an open issue; by the rule it leaves a closed project closed) | Active (the reopen recorded as unfold §Close and reopen and the workspace's rule say) |
| P6 | Closed | newOutcome | session | the issue pursues a new outcome | new project via P1, its description linking the closing note (P6 opens a second project and is outside the single-project model) |
| P7 | Active | recordAnswer (go-ahead or decision) | session, recording the decider's answer (choi's for a go-ahead) | the issue is open; a decision's answer is Done | Active; the issue closes Done (approval) or Canceled (refusal) for a go-ahead, Done for a decision; a go-ahead feeds its step's gate (M1 rules) |
| P8 | Active | deploy | session | the deploy issue is open, its implementation issue is closed Done, the step's go-ahead gate passes before the rollout (M1 rules), and every completion criterion of the deploy has its evidence on the issue (allCriteriaEvidenced) | Active; the deploy issue closes Done. The model takes the rollout and the close as one event, reading the gate and the evidence together |
| P9 | Active | cancelGated | session, on choi's recorded word | choi's recorded word to cancel exists, and the issue is open and withdrawn: an implementation or deploy step whose latest go-ahead is closed Canceled; a deploy whose implementation issue is closed Canceled; a verification whose blocker (an implementation or deploy issue) is closed Canceled | Active; the issue closes Canceled |
| P10 | Active | markDuplicate | session | an open go-ahead or decision issue, and the original it names: another issue of the same kind (a go-ahead for the same step) not closed as a duplicate | Active; the issue closes as a duplicate |
| P11 | Active | cancelStep | session | an open implementation or deploy issue whose work is dropped (dropped), never asked of choi — no go-ahead ever filed for the step, nor, for a deploy, for the implementation it follows, whatever the go-ahead's status, a duplicate included — and not withdrawn (P9's guard: a deploy whose implementation closed Canceled) | Active; the issue closes Canceled |

Rules carried by the table:
- Acts of choi (a production or unknown-effect go-ahead, a decision a step waits on) are issues, never sub-issues, so they hold the project open; a decision issue another decider holds holds it open the same way. A chart question the session may not settle that a named step, the close included, waits on is filed as a decision issue naming its decider, whoever it is (`fileQuestion`); S2 pushes only choi's, and whatever S2 does not push stays under S3's judgment (`owedItem`). One the session may settle is settled by a decision comment before the close, outside the model.
- An act of choi's enters a parent-issue promise, first or attached (P1, P2, P5), only under N5's convention (`Config.admits`): a promise whose steps wait on an act of choi's takes a project (decision 791afc15; `parent_issue_promise_files_no_act`). Another decider's decision enters any promise; in a parent-issue promise it is, in Linear, a sub-issue that Sub-issue auto-close can close, which the model does not represent — the work team's shape (ROO-425).
- A step that is an issue takes a `blockedBy` edge on a decision it waits on. Not modelled: a decision carries no step index, so only a go-ahead gates a step in the model.
- The session that records the decider's answer on an act issue closes it (P7). A step once asked of choi (a go-ahead filed for it or for the step it follows) is never dropped by the session (P11): it closes Canceled only on choi's word (P9), and Done by its own completion (I1, P8). Whose word drops any other step's work (P11) is outside the rule.
- The go-ahead gate of a step (P7 rule, merge or deploy alike): the go-ahead keys on the step that reaches production — the deploy issue where production runs apart from the merge, the implementation issue where the merge itself deploys.
  - The latest go-ahead filed for the step, leaving out any closed as a duplicate (P10), decides it: open or Canceled blocks the step whatever prodEffect and contract it carries; Done admits it.
  - Where `consent-tiers.md` calls for a new ask after a Done go-ahead, the session files a new go-ahead issue (attachIssue), which then decides the step. Filing it is the session's obligation, not a transition.
  - With none filed other than ones closed as a duplicate, a step whose prodEffect is none is admitted, and so is one a contract lets proceed; any other gets a go-ahead issue, which then decides it.
  - A re-ask after a refusal is a new go-ahead issue (issues never reopen).
- On a refusal, or where a step closes Canceled (P9, P11), the issues it gated stay open for choi's next word: a re-ask (a new go-ahead) or his word to cancel them (P9). Canceled is a step's withdrawal, Done its completion.
- Rule, not enforced by any transition: where a deploy issue exists for an implementation issue, the post-merge verification is blockedBy the deploy issue, not the implementation issue — a verification closes Done only on its evidence (I5), and evidence of a production change cannot exist before the deploy. A verification that names the implementation instead closes while the deploy is open (`deploy_blocker_is_convention`).
- An index a kind carries names an issue of the right kind: a verification's blocker is an implementation or deploy issue, a deploy follows an implementation issue, a go-ahead names an implementation or deploy step. Opening (P1) and attaching (P2, P5) an issue check none of this. The model gives a verification one blocker, the one it names; I2 reads that one.
- P4's "held ≥1 issue" guard overlaps P1 (a project is born with its first issue). Both stay: P1 prevents the empty project, and P4's guard states the same requirement at the close. N4 models the convention that has neither (the model's `emptyAllowed` drops both).
- P4's close check runs in the same pass as the close; that timing is the session's obligation, not a transition's. A check the session misses leaves the project for S6 (a).
- A session's own close that left an open issue cannot occur in the model: P4 reads the issues and closes in one step (`closed_invariant`). In Linear a close made on a stale read can, and that session reopens the project (the rule's). A closed project holding an open issue that no session's own act left is S6 (b).
- Convention, not enforced by any transition: ladder issues the end condition requires (deploy, post-merge verification) are filed before the implementation issue they follow merges. Filed later, where that merge left the project's last issue closed and the session runs P4's check in the same pass, the project closes and reopens when the ladder issue attaches (P4 then P5) within one session.
- Open — cases the model found, not settled by the rule. Each is pinned by its named run, and the run is its trace. No failure has been observed under any of them in a real promise project. The rule and the model are not extended for them in advance. Each case below is settled when a real promise project meets one, carried by ROO-466 "Lean 모델이 찾은 미관찰 경계 사례를 실제 약속 프로젝트에서 만났을 때 규칙에 반영한다". The runs record the model's reading, not a rule. What reaches choi from each is the push-forward judgment (S3), which the model does not compute.
  - A partial cancel and a re-ask: after a refused step is cancelled and choi re-asks, P9 can still cancel the leftover verification withdrawn by the cancelled blocker — `reask_after_partial_cancel_still_cancels`.
  - A go-ahead no step waits on: an open go-ahead superseded by a newer one (until a session marks it a duplicate of the newer one, P10), or filed for a step already closed, holds the project Active, and S2 (for it, with no step waiting) and S6 are silent — `orphan_go_ahead_holds_project_silently`.
  - A deploy refused before its implementation merges does not withdraw the implementation: P9 cannot cancel it, P11 may drop it on the session's judgment (no go-ahead was filed for it), and once the deploy and its verification are cancelled S6 is silent — `refused_deploy_leaves_impl`.
  - A duplicate of an answered act: a pending go-ahead or decision marked a duplicate (P10) of an earlier answered one lets that answer stand — the earlier approval decides the step, or the close proceeds — `duplicate_reask_restores_approval`, `duplicate_decision_lets_close`.
  - A decision no step waits on holds the project Active, and S2 (for it, with no step waiting) and S6 are silent — `orphan_decision_holds_project_silently`.
  - A verification no longer needed has no close path while its blocker is open or Done: its evidence close (I5) needs evidence, P9 needs a Canceled blocker, and P11 takes no verification; the project stays Active, S6 is silent, and only the push-forward judgment (S3) surfaces it — `unneeded_verification_holds_project`.
  - A go-ahead filed and refused after its step completed: P9 cannot cancel the deploy after the step, and that deploy still deploys — `late_refusal_deploy_still_deploys`.

## M2 — Issue pair (implementation issue + post-merge verification sibling, `blockedBy` edge)

| # | Issue | State | Event | Actor | Guard | Next |
|---|---|---|---|---|---|---|
| I1 | impl | Open | merge | git | PR carries its id (a fact of the merge the model does not represent), and the step's go-ahead gate passes (M1 rules) | Done |
| I2 | verif | Blocked | blockersDone | git (via I1) or session (via P8) | the blocker the verification names is closed Done (which issue it should name: M1 rules) | Unblocked |
| I3 | verif | Unblocked | take | session | — | Held |
| I4 | verif | Held | release | session | session ends without closing | Unblocked |
| I5 | verif | Held | closeOnEvidence | session | every criterion has evidence | Closed Done |
| I6 | impl | Open | cancelStep (P11) | session | its work is dropped and no go-ahead was ever filed for it (P11) | Canceled |
| I7 | verif | Blocked | blockerCanceled | session (via P9 or P11) | the blocker the verification names is closed Canceled | Withdrawn (stays open) |
| I8 | verif | Withdrawn | cancelOnWord (P9) | session, on choi's recorded word | choi's recorded word to cancel exists | Canceled |

The verification sibling is never a sub-issue. Its Done close is I5's and its Canceled close P9's (I8). M1 abstracts Held: its evidence close needs no take; M2 models take and release (I3, I4). M2's blockersDone and blockerCanceled are each the observation of the named blocker's close, made once whether the blocker closed before or after the verification was filed.

## M3 — Signal routing (what reaches choi)

Rows start at S2; S1, S4 and S7 are not used.

| # | Observation | Route |
|---|---|---|
| S2 | an open act issue whose decider is choi, that a named step (the close included) waits on, still pending | push (once per state change; the consumer, aiward, holds what it already pushed) |
| S3 | what a promise owes now and no live session is moving — judged item by item by the morning brief from the project's issues and their edges, the go-ahead gate and the decision lines — other than an act issue aiward pushes (S2) | morningBrief ("push forward") |
| S6 | a project a session only finds mis-stated: (a) Active, held ≥1 issue, holds none open (the close was missed: an issue closed or moved out outside a close pass, a close interrupted); (b) Closed and holding an open issue | morningBrief |
| S5 | anything else | silent |

Closing needs no act of choi and is not pushed. S3's judgment is an opaque input to the model; the model shows only what holds for every value of it (`owed_never_pushes`, `pushed_act_not_on_push_forward`). Moving an issue out of a project is not modelled: projects only gain issues, so the model reads P4's and S6 (a)'s "held ≥1" as "holds ≥1".

## Negative controls (conventions the rule replaces)

| # | Convention | Trace | Violates |
|---|---|---|---|
| N1 | chart issue id on the branch (old cc-plugin/stint branch naming) | merge → Git automation moves the chart issue to Done while other issues of the promise stay open | "a promise closes only when it holds no open issue" — witness ROO-315 |
| N2 | parent issue as the promise, parentAutoClose = true | the merge that leaves every implementation child closed Done also closes the parent (the auto-close fires on that merge, not again without another — `parent_autoclose_needs_a_last_merge`) → parent Done while a verification sibling (not a child) stays open | same |
| N3 | verification as a sub-issue, subIssueAutoClose = true | parent Done → verification Done | "verification closes only on evidence" — cf. ROO-317, ROO-323 |
| N4 | a project allowed to exist with no issue | close check on an empty project → Closed vacuously | "closed ⇒ held ≥1 issue" — prevented by P1 and P4's guard (M1 rules) |
| N5 | an act issue as a sub-issue (a parent-issue promise's go-ahead), subIssueAutoClose = true | parent Done → go-ahead Done → the gate admits a production merge with no answer of choi's recorded (the model keeps the steps live after the parent's close: a merge or deploy runs outside Linear whatever the parent shows) | "a production step waits on choi's recorded go-ahead" — decision 791afc15 (M1 rules: no act of choi's enters a compliant parent-issue promise) |
