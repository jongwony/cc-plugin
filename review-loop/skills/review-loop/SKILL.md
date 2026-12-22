---
name: review-loop
description: "Review-resolve loop over a change and its governing surfaces. Verifies each finding against the codebase and the base it is measured from, decides each judgment the grant /bound reads from the user's dispositions reaches, applies the repairs that follow, and re-reviews until the review grants or withholds the landing; at the stop it reports how the change was read, what it judged on what basis, what it did, and the clearance, handing what stays the user's back as open questions."
skills:
  - aitesis:inquire
  - horismos:bound
  - epharmoge:contextualize
---

# Review Loop

## Driving session

The loop runs in a session of its own, the driving session, which the session that started
it starts as the driving host's reference names. The starting session stands where the user
stands: each gate's question, each open judgment as it is recorded, and the
exit presentation go to it as a message, the exit presentation also standing as the driving
session's own closing reply; only a gate or the exit ends the turn. It relays the user's words
or grant and adds no authority of its own: each reply is read whole for whose answer it carries
(`premise/recognition-and-authority.md` §Context and Utterance as First-Class Ground), and where a
gate or an open judgment takes the user's own answer and a reply does not plainly carry their
words, it stays open, and the driving session says so, putting the question again with what it needs. A person who drives the loop directly is addressed directly.

## Caller Signature

```
/review-loop [source?] [scope?] [landing?]

source  : codex | code-review — one, or several reviewing in parallel
scope   : PR number | implicit current-branch PR / working tree
landing : head | stacked       (PR scope only)
```

Read only the driving host's reference before determining availability:

| Host | `source=code-review` | `source=codex` | Reference |
|---|---|---|---|
| Claude Code | Fork the available Claude `/code-review` skill | Run a fresh codex session through codex-plus | [Claude Code](references/host-claude-code.md) |

A host not listed supplies its own reference, covering what a listed one covers, read in its
place. A source it does not cover is unavailable under Phase 0 rule 1, and a writer route it
does not name is not offered (Phase 4). With no driving session named, the loop
runs where it was started and is addressed directly; with no split-consult context named, the
consult is unavailable.

## Source Interface

```
(diff pointer, design intent) → { findings[], verdict, exercised, direction? }
finding   : [critical | high | medium | low | suggestion] file:line — description
verdict   : approve | needs-attention
exercised : axes judged; axes not reached and what stopped each
direction : optional shared-cause hypothesis with its falsifier
```

Every source able to report reach owes `exercised`, including on approval. Ask explicitly
whether the whole changed artifact's contract closes: declared values have producers, branches
have supplied inputs, and obligations reach their consumers. Ask as well whether it still closes
once merging puts the change into a running system: work in flight under the old definition,
the order its parts roll out in, and running state the diff does not show; a source names in
`exercised`, as not reached, each such fact it could not establish — whether merging deploys
the change, or running state it could not read. Ask equally what the artifact carries that its
remaining text already recovers: which obligation fails on a clause's deletion, and which two
places state one thing and would have to be kept in step — on an instruction surface, also
which clause the [editing rule](references/editing-rule.md)'s reading would reshape, and, for a
situation the text does not mention, which obligation governs it, what the reader would do
there, and whether that was observed in a run or predicted from the text. Where the
grant is conveyed (Phase 0 rule 5), ask a source to flag a choice that appears to exceed it.
Ask each source for the reading `Full` requires, recovering before its verdict any span of it
still unseen and naming in `exercised` any span it did not see.
Distinguish source analysis from executed checks. Request `direction` after findings on a non-approval; no single mechanism is
a valid answer, and one lacking a falsifier does not fill the slot. The loop supplies neither
reach nor a source direction by inference.

## Loop

```lean
/-!
How to read this block. It is core Lean 4 and elaborates as written, and you are the model it is
written for: you read it, and by inference over the context you settle each element it leaves
open. Every `axiom` is one of those judgments — a black box to the contract, yours to make from
the material in front of you; its doc comment says what you judge there, and nothing in this
block decides it for you. Every `def`, `inductive`, and `structure` is fixed by the contract.
How a finding is read into the judgments the stages turn on, the order of the phases, and where
the loop holds for the user are the rules below.
-/

namespace ReviewLoop

/-- The session as it stands: the invocation, the user's turns, each source's returns, the
    captured base, the grant, the design-decision ledger, and the trace. -/
axiom Session : Type

/-- A reviewer, by the name the host knows it under. -/
abbrev Source := String

/-- The sources a round owes reviews from. It holds at least one source by construction. -/
structure Sources where
  first : Source
  rest  : List Source

def Sources.toList (d : Sources) : List Source := d.first :: d.rest

/-! ── ENTRY ── -/

/-- How Phase 0 reads the sources. -/
inductive Entry
  | use (d : Sources)
  /-- the one invokable source, said as relayed -/
  | relay (s : Source)
  /-- a gate: the invokable sources with their coverage, cost and reporting limits and no default;
      or why a designated source is unavailable, with making it available, an alternative, or
      stopping — the designation retained until that is settled -/
  | ask
  /-- the loop stops before any review, naming the missing capability -/
  | missing

/-- `designated`: the names of the sources this invocation designates; an effort level designated
    for a source travels with it to its adapter and is not compared here. `invokable`: what the
    host can run now. -/
def entry (designated invokable : List Source) : Entry :=
  match designated, invokable with
  | [], []      => .missing
  | [], [s]     => .relay s
  | [], _       => .ask
  | d :: ds, _  => if (d :: ds).all invokable.contains then .use ⟨d, ds⟩ else .ask

/-- **Your reading**: the sources in force — those `entry` settled (`Entry.use`'s, the one
    `Entry.relay` names, or the user's answer to `Entry.ask`), until a later turn of the user's
    replaces them: a switch offered when a call ended without a usable review, a correction of the
    designation, or an answer to a sources gate raised later. Continuing a round without a failed
    source's review leaves that source in force. `none` while no designation exists: `entry` gave
    `Entry.missing`, or no answer to the initial `Entry.ask` has yet named a source. -/
axiom inForce : Session → Option Sources

/-! ── JUDGMENTS ── -/

/-- A choice the loop meets that no cited ground settles: a repair's shape or scope, a root or a
    local repair, a risk, a disposition. -/
axiom Judgment : Type

/-- **Your reading**: the judgments met that still bear on the artifact as it stands — a
    finding's, one the loop-start `/inquire` handed back, one a writer returned, one the fit pass
    returned, one the state file carried in — decided and answered ones included while their
    answer bears on it; their history stays in the trace. -/
axiom judgments : Session → List Judgment

/-- **Your judgment**: the grant reaches `j`. The arrangement governing `j`, as the loop-start
    `/bound` reads the user's dispositions, entrusts the choice (`aiAutonomous`; a proposal not
    taken, or an arrangement that keeps the selection with the user, grants nothing), and its
    words, read for kind, target and limit and never wider, cover `j`'s whole claim. Outside any
    grant unless the user's own words answer or entrust that item or act: a value only the user
    holds — a choice that changes or contradicts a direction they stated or a decision already
    settled, an unresolved conflict between governing authorities; a judgment whose wrong answer
    would reach a running service or its users through the merge, the merge act's own production
    check staying the merge rule's; an act that cannot be undone, which needs its own
    authorization, judged per act. A question the contract reserves for the user — an epistemic
    risk they would bear (Phase 4 step 2), a recurrence that Recurrence makes theirs — is settled only by
    `Answered`, their own answer to that item; neither a general grant nor a specific entrustment
    settles it. Where a reviewer's unrefuted challenge or a fit sheet of this invocation says the grant's words do not cover `j`,
    this does not hold. Read over the session as it stands: a revised grant re-reads
    the judgments already made. -/
axiom Granted : Session → Judgment → Prop

/-- **Your reading**: the driving session made the choice on the grant and recorded it as Phase
    3's `Decided` record says. -/
axiom Decided : Session → Judgment → Prop

/-- **Your reading**: the user's own words answer `j`. -/
axiom Answered : Session → Judgment → Prop

/-- **Your judgment**: merging the head as it stands would land a written answer to `j`, or carry
    `j`'s consequence to the running service, its users, or sessions loading a changed rule or
    skill; a pre-existing defect left unrepaired rests on this landing only where this change
    exposes or worsens it, and a recurrence rests on it while its failed repair stays in the head. -/
axiom Rests : Session → Judgment → Prop

/-- **Your reading**: carried work remains — a finding a citable ground hands to successor work.
    A drop's citation alone does not set it. -/
axiom Carried : Session → Prop

/-- Neither a recorded choice inside the grant nor the user's words settle `j`. -/
def Open (s : Session) (j : Judgment) : Prop := ¬ (Granted s j ∧ Decided s j) ∧ ¬ Answered s j

/-- An open judgment the landing rests on blocks the merge. -/
def BlocksMerge (s : Session) : Prop := ∃ j ∈ judgments s, Open s j ∧ Rests s j

/-- Carried work, or an open judgment the landing does not rest on, is owed after the landing. -/
def FollowUps (s : Session) : Prop := Carried s ∨ ∃ j ∈ judgments s, Open s j ∧ ¬ Rests s j

/-! ── ROUNDS ── -/

/-- The source an A round schedules alone: Claude's `/code-review`. -/
def claude : Source := "code-review"

/-- Two or more distinct sources are in force. -/
def Sources.dual (d : Sources) : Bool := d.rest.any (· != d.first)

/-- The sources in force run A rounds before B rounds: two or more, Claude's among them. -/
def Sources.staged (d : Sources) : Bool := d.toList.contains claude && d.dual

/-- A round's kind. -/
inductive RoundKind
  /-- Claude alone reviews; every other source stays in force and gives no verdict -/
  | a
  /-- every source in force reviews -/
  | b

/-- The sources a round of this kind owes reviews from. -/
def schedule : RoundKind → Sources → List Source
  | .a, d => if d.toList.contains claude then [claude] else []
  | .b, d => d.toList

/-- A reviewed artifact: the reviewed head, or the working-tree state. -/
abbrev Artifact := String

/-- A round as the trace records it. `sources`: those in force when it ran; `returned`: those
    whose call gave a usable return. The frozen set is the verified writable mechanical repairs
    from Claude's first review, fixed then; no later finding joins it. A frozen repair is discharged
    when an A round's full Claude review (`Full`) of a head carrying it no longer returns its
    defect. -/
structure Round where
  /-- the round's number in this invocation -/
  number   : Nat
  kind     : RoundKind
  artifact : Artifact
  sources  : Sources
  returned : List Source
  /-- in an A round, the frozen repairs this round's Claude review leaves undischarged: not yet
      written, or written with its defect still returned; unused in a B round -/
  outstanding   : Nat
  /-- a defect the recurrence rule identifies returned after its repair was visible -/
  recurred      : Bool
  /-- a finding first verified after the first A round needs a repair judgment the frozen set's
      mechanical repairs do not -/
  otherJudgment : Bool

def Round.scheduled (r : Round) : List Source := schedule r.kind r.sources

/-- **Your reading**: the rounds this invocation's trace records, newest first. -/
axiom trace : Session → List Round

/-- The latest round the trace records. -/
noncomputable def latest (s : Session) : Option Round := (trace s).head?

/-- **Your reading**: the artifact as it stands now — the current repair landing's head, or the
    working tree's state. -/
axiom head : Session → Artifact

/-- **Your reading**: this source's usable return in this round is a full review of the round's
    artifact, whether the round's first review or a re-review: one whose reach covered that
    artifact — it saw the captured diff whole, in working-tree scope with its untracked files,
    and each changed file it opened with no elided span left unseen, and its verdict rests on no
    output it did not see. -/
axiom Full : Session → Round → Source → Prop

/-- **Your reading**: this source's usable return in this round returned `approve` or zero new
    findings that survive verification. A finding is new in its discovery review even when
    deferred or handed over; its later return is not new and keeps its reading. -/
axiom NoNew : Session → Round → Source → Prop

/-- **Your reading**: at least one finding of this source's return in this round, new as `NoNew`
    reads it, survives verification. -/
axiom Held : Session → Round → Source → Prop

/-- This source's return in this round is usable and a full review of the round's artifact. -/
def Round.full (s : Session) (r : Round) (x : Source) : Prop := x ∈ r.returned ∧ Full s r x

/-- That full return is clear: `approve`, or no new finding that survives verification. -/
def Round.clear (s : Session) (r : Round) (x : Source) : Prop := r.full s x ∧ NoNew s r x

/-- **Your judgment**, at Phase 0 from the change and its harvested intent, and again on Claude's
    first review's verified findings before round 1's apply pass: the change carries an invariant
    in dispute, or a consequential risk a second reviewer should challenge before the first edit;
    the invocation then goes to B before any A write. -/
axiom challenge : Session → Bool

/-- The first round's kind. -/
def startKind (d : Sources) (c : Bool) : RoundKind :=
  if d.staged && !c then .a else .b

/-- The outstanding count the round before left, where that round was an A round. -/
def prevA : List Round → Option Nat
  | p :: _ =>
    match p.kind with
    | .a => some p.outstanding
    | .b => none
  | [] => none

/-- The kind after round `r`, given what the A round before it left. B continues as B. A
    continues only while a round strictly lowers the outstanding frozen repairs; the round after
    the first A round, with none before it, is the confirmation round. -/
def nextKind (r : Round) (prev : Option Nat) : RoundKind :=
  match r.kind with
  | .b => .b
  | .a =>
    if r.recurred || r.otherJudgment then .b
    else if r.outstanding = 0 then .b
    else
      match prev with
      | none   => .a
      | some p => if r.outstanding < p then .a else .b

/-- The kind the next round takes. -/
noncomputable def upcoming (s : Session) : RoundKind :=
  match inForce s, trace s with
  | none,   _         => .b
  | some d, []        => startKind d (challenge s)
  | some d, r :: rest =>
    if d.staged then
      if (r.kind matches .a) && challenge s then .b else nextKind r (prevA rest)
    else .b

/-- The Phase 3 split consult's condition, in round `r` on the artifact standing now: one
    scheduled source's full return is clear while another's new findings survive verification. -/
def SplitConsult (s : Session) (r : Round) : Prop :=
  r.artifact = head s ∧ ∃ x ∈ r.scheduled, ∃ y ∈ r.scheduled, x ≠ y ∧
    r.clear s x ∧ y ∈ r.returned ∧ Held s r y

/-! ── READY ── -/

/-- **Your reading**: a return awaits diagnosis. -/
axiom RecurrencePending : Session → Prop

/-- **Your reading**: an edit has landed since the latest review. -/
axiom EditedSinceReview : Session → Prop

/-- **Your reading**: the direction the loop conveys to reviewers (Phase 0 rule 5) differs from
    the one the latest round's reviewers were given; an answer that leaves a judgment
    open does not change it. -/
axiom IntentChangedSinceReview : Session → Prop

/-- **Your reading**: the trace records the latest round's goal reading of the current reviewed
    artifact against the project's stated goal, an empty reading included; or no declared goal
    was found. -/
axiom GoalRead : Session → Prop

/-- `p` holds of the latest round, and that round's artifact is the one standing now. A round
    before it does not count, even on the same artifact. -/
def AtLatest (s : Session) (p : Round → Prop) : Prop :=
  match latest s with
  | none   => False
  | some r => r.artifact = head s ∧ p r

/-- This source's usable return in the latest round is a full review of the artifact standing
    now. -/
def FullyReviewed (s : Session) (x : Source) : Prop := AtLatest s (·.full s x)

/-- The latest round is a B round. -/
def LatestB (s : Session) : Prop :=
  match latest s with
  | none   => False
  | some r => r.kind = .b

/-- The reviews an exit the merge may follow reads: a full return of the current artifact in the
    latest round, a B round, from every source in force. An A return on the same artifact, a
    consult, or a missing return does not count. -/
def Reviewed (s : Session) (d : Sources) : Prop :=
  LatestB s ∧ ∀ x ∈ d.toList, FullyReviewed s x

/-- **Your reading**: on the current artifact a repair is settled and writable on this pass, and
    not yet written. A repair resting on an open judgment, or that `challenge` holds back from an
    A round 1's apply pass, is not writable on that pass. -/
axiom Writable : Session → Prop

/-- **Your reading**: every surfaced finding is read — dropped, carried, repaired, or resting on
    a judgment in `judgments`, a PR-scope Phase 4 step 2 risk included; one the loop cannot verify
    is an open judgment. -/
axiom AllHandled : Session → Prop

/-- The loop's own work on the current artifact is done, and the exit's fit pass may run. -/
def ReadyToExit (s : Session) : Prop :=
  match inForce s with
  | none   => False
  | some d => ¬ RecurrencePending s ∧ ¬ EditedSinceReview s ∧ ¬ IntentChangedSinceReview s ∧
      GoalRead s ∧ ¬ Writable s ∧ AllHandled s ∧ Reviewed s d

/-! ── EXIT ── -/

/-- **Your reading** of the exit's fit pass, the `epharmoge:contextualize` call Phase 5 makes at
    `ready` on the artifact the latest round reviewed: it returned its sheet, and the sheet leaves
    every premise of the round verdict standing. False where the pass did not run or finish, or a stop ended
    the invocation (`Move.stop`); a recovery gate the loop resumed from is none. -/
axiom FitSupportsExit : Session → Prop

/-- **Your reading**: the fit pass at this `ready` returned a sheet that defeats the round
    verdict. -/
axiom Defeated : Session → Prop

/-- **Your reading**: since this arrival at `ready`, an answer arrived, a sheet item made a
    repair writable, or the direction the loop conveys to reviewers changed. -/
axiom Reentered : Session → Prop

/-- The review qualifies the landing. Other gates — a failing check, a production deploy — are
    the merge rule's; in working-tree scope the landing is the user's commit. -/
def Qualifies (s : Session) : Prop :=
  ReadyToExit s ∧ FitSupportsExit s ∧ ¬ Defeated s ∧ ¬ BlocksMerge s

inductive Clearance
  /-- the review clears the landing, no carried work or open judgment owed after it (a drop-only
      review included); its `Decided` items are still reported -/
  | granted
  /-- cleared, with carried work or an open judgment owed after the landing -/
  | grantedWithFollowUps
  /-- the qualification is absent: an open judgment the landing rests on, a fit pass that does
      not support the exit, a stop, an interruption, or no review -/
  | withheld

open Classical in
/-- How every exit is reported; what ended the loop is reported beside it. -/
noncomputable def exitAs (s : Session) : Clearance :=
  if Qualifies s then (if FollowUps s then .grantedWithFollowUps else .granted) else .withheld

/-! ── STAGES ── -/

/-- The stage of the unit that merges. An open judgment holds no stage. -/
inductive Stage | reviewing | writing | ready | exited (c : Clearance)

open Classical in
noncomputable def route (s : Session) : Stage :=
  if Writable s then .writing else if ReadyToExit s then .ready else .reviewing

def sameRound (s t : Session) : Prop := head t = head s ∧ trace t = trace s

/-- Moves between stages, `s` before and `t` after. -/
inductive Move : Session → Stage → Session → Stage → Prop
  /-- a round of the kind `upcoming` gives on the current head is recorded; `t` holds its
      verification, goal reading, the reading of each finding and any answer arriving meanwhile -/
  | reviewed {s t : Session} {r : Round} :
      trace t = r :: trace s → r.kind = upcoming s → r.artifact = head s → head t = head s →
      Move s .reviewing t (route t)
  /-- the writer's commits land a new head -/
  | landed {s t : Session} :
      head t ≠ head s → trace t = trace s → EditedSinceReview t →
      Move s .writing t .reviewing
  /-- the writer pass ended with no new head -/
  | returned {s t : Session} : head t = head s → trace t = trace s → Move s .writing t (route t)
  /-- a `Reentered` answer, item or direction change goes through `route` -/
  | answered {s t : Session} : sameRound s t → Reentered t → ¬ Defeated t →
      Move s .ready t (route t)
  /-- the exit's fit pass, on the round it read, with nothing `Reentered` pending -/
  | fit {s t : Session} : ReadyToExit s → sameRound s t →
      ¬ (Reentered t ∧ ¬ Defeated t) → Move s .ready t (.exited (exitAs t))
  /-- the head changes outside a writer pass, the trace unchanged: the unit is reviewed again -/
  | moved {s t : Session} {k : Stage} : k = .reviewing ∨ k = .ready → head t ≠ head s →
      trace t = trace s → Move s k t .reviewing
  /-- a stop: the user's, the procedure's own, or an outside interruption -/
  | stop {s t : Session} {k : Stage} : (∀ c, k ≠ .exited c) → ¬ FitSupportsExit t →
      Move s k t (.exited .withheld)

end ReviewLoop
```

## Rules

The phases run in order. A gate, a stop for recovery direction included, presents its question and ends the turn: silence settles
nothing, what waits on the gate does not proceed, and the user's answer resumes the work where
it held. An open judgment is not a gate: the loop goes on with what is settled, the exit hands
it over, and an answer arriving earlier re-enters through `route` and is carried out on the next
apply pass that may write it. The user's own words are kept where they answer.

### A rounds and B rounds

Every round, of either `RoundKind`, runs Phases 1–5, and neither kind has a round cap. The frozen set `Round` describes decides only how long A rounds run: an A round
reads every finding it verifies as a B round does, and its apply pass writes every repair settled
in the round, frozen or not.

### Phase 0 — Set the invocation and its ground

1. Settle the sources as `entry` has it.
2. Resolve explicit or current-branch PR scope; otherwise use the working tree. Capture the
   resolved diff base SHA and changed-file list; for working-tree scope, include staged,
   unstaged, and recursively enumerated untracked paths, and keep the captured `HEAD` as
   base even after loop commits. No changes means ask what to review and stop. For a PR, read
   [PR scope](references/pr-scope.md) **before the first review**, and again before repairs.
   This invocation's own designation, base and landing govern, and its rounds start afresh.
3. For PR repairs, settle the landing as [PR scope](references/pr-scope.md) §Landing says.
4. Invoke `/inquire` — the skill call itself — once, at the loop's start, on the change and
   the intent that governs it; its collection is this harvest. The intent is read at the turns
   the user stated it in. The driving session asks the starting session for any the brief does
   not lead to, and always to pass on each later correction or change of direction, with its
   source, as it comes. The loop takes from it the
   applicable rules and adjacent design rationale for the changed surface; the project's goal
   and authority order from its own declarations, or that none was found; for a PR, the state file as
   [PR scope](references/pr-scope.md) §Harvest says; each `premise/` section a clause
   cites, from the premise layer the epistemic-protocols `premise` plugin delivers, the citing
   clause's own statement governing where that layer does not deliver what it cites; and the design-decision
   ledger, which only decisions holding independently of current code state enter, a revised
   decision superseding its predecessor with the retirement on the trace. A question it hands
   back as the user's enters `judgments`. Then invoke `/bound` — the skill call itself — once,
   on the judgments the review will meet: what it reads of the user's dispositions is the grant
   `Granted` reads, a brief's quotation of the user counting only as read at its source; where it
   does not run or return, no grant stands. Its map goes to the starting session or the user as
   drawn; the loop does not wait on it, and a later utterance of the user's re-reads it. Convey repository
   material as pointers, and loop-constituted design decisions as content with their
   constitutive basis and the user's words where they establish direction. Where the sources
   in force are `staged`, read `challenge`.
5. **Preserve reviewer independence.** Convey design intent, the grant among it as the
   governing arrangement — its kind, target and limit — with its cited source: the user's words
   where they set it, the text they accepted where they adopted a shown proposal, or the earlier
   recorded decision that fixes it; allowing the reviewer to challenge defects that intent causes and choices that exceed it. Keep
   fix-status claims, dispositions, do-not-reflag instructions, shared-cause hypotheses,
   split-consult answers, the judgments made on the grant and the state file's contents out of
   what the loop conveys to reviewers; a recorded answer or intent enters
   only as the direction it settles. What a reviewer reads with its own tools is outside this rule. Calibrate source severity by actual
   consequence against the mission: silent wrong results critical, broken runtime behavior
   high, edge-condition failures medium, consistency-only discrepancies and, on an instruction
   surface, a case `premise/specification-and-judgment.md` §Unobserved Failure Cases leaves to
   the multi-turn exchange low/suggestion; a
   convention-explained wording preference is not a defect.
6. Announce once that the user may end the loop at any time, receiving the trace and an
   optional offer to record what outlives it.

### Phase 1 — Obtain the round's reviews

The sources the round schedules (`Round.scheduled`) review the captured pointer with the
current intent bundle through the selected host route and adapter, in parallel, each in its
own context, except where the host reference orders a source; the round's findings are their
union, each keeping its source. Each source's first call confirms its command and contract
through startup, any skill expansion, and returned output; a source or scope mismatch is
diagnosed, and one left unresolved contributes no verdict and follows the incomplete-call rule.

Review is read-only. Where the host reference says a source's runtime cannot hold a review
read-only, it names the check that a call wrote nothing, the capture to restore from, and how
that source is ordered beside the others. A call the check catches ends without a usable
review; its presentation shows the change and asks whether to restore within the
incomplete-call question, settled before any further review call, verification, or apply pass.

A call ending without a usable review contributes no verdict and leaves `ReadyToExit`
unmet: show what returned and ask whether to continue this round without
that source's review, switch source, or stop. A persisting failure makes the source
unavailable under Phase 0 rule 1. An extraction failure calls for inspecting raw output, not
for declaring the source failed; a capable source omitting reach leaves that gap as residual.

### Phase 2 — Verify and attribute

A return that matches an earlier disposition by claim and failure scenario, where no fix
was visible and no constituted decision conveyed since, keeps that disposition and is
relayed with a pointer to its earlier evidence once the driving session confirms that
the basis it cites — the callers, rules and decisions it rests on — still holds on the
current artifact. Every other finding — one whose basis has moved, one bringing a new
counterexample or a changed dependency, and every new one, however plain it looks — is
verified against the current artifact before acting. A finding the artifact refutes — an
existing rule that already prevents its failure included, that rule its basis — is dropped with
that basis and takes no provenance. A principle that already delivers the obligation is such a
rule where the finding seeks only more handling of a case Phase 3 leaves to the exchange and the
text carries none to remove. On an instruction surface, a false statement in the text is a defect
whatever was observed, outside that drop and, unless it settles such a case, every reading of an
unobserved failure case. A survivor's provenance is read at the captured base,
following moves and renames: `preExisting` where the issue already held; `introduced` where the
change alone supplies it; `indeterminate`, on the pre-existing side, where an independent
condition is jointly necessary; in PR scope `loopIntroduced`, as [PR scope](references/pr-scope.md) §Provenance defines it.

A finding whose failure needs a state or timing uncommon on the artifact's ordinary path, with
no failure observed, is read by that failure condition, whatever severity its source gave it.
Where Phase 3 already places this failure case outside the contract or leaves it to the exchange,
that applies before anything is exercised. Otherwise
the driving session exercises it here, reusing a reviewer's probe once verified, and stops
where the evidence tells the alternatives apart or the next uncertainty needs runtime evidence
it cannot reach. It records the trigger and the consequence apart, as one of: no producer on
the operating path; reproduced on the operating path; a producer exists, its timing
unexercised; the condition reached and the claimed consequence refuted, which is a refutation;
unestablished, the evidence out of reach. A synthetic reproduction shows reachability and
cost, not an observed failure.

### Phase 3 — Read the cause and settle disposition

Once per round, even when the sources found nothing, examine the artifact against the
project's stated goal: name the goal and consequence behind any additional finding, verify it
through Phase 2, and classify it with the rest. Record an empty reading too; only where no
declared goal was found is there no pass.

Where `SplitConsult` holds of this round, consult across that split before reading the set:
ask the source still holding findings what in the artifact would turn its verdict to approve,
and give those findings to the clear source to adjudicate, withholding the loop's
dispositions from both. A consult is not a review: its answers are material Phase 2 and this
reading weigh, never a verdict or a vote. A finding that survives it joins the verified set.

Read the verified set for a shared mechanism, competing explanations, unexplained findings,
and a falsifier. A source direction is one candidate, reconsidered after verification;
agreement with the loop's reading is not independent corroboration. A shared-cause reading directs repair only while its falsifier holds off; it neither drops
findings nor becomes constituted design intent. Recheck the falsifier when the surviving set
changes or a repair lands; retire a defeated reading and reclassify unlanded work. Across
rounds, compare new findings with prior fix predicates on the trace: a matching site a sweep
missed calls for completing the enumeration, the one rewrite Recurrence allows, an instance outside the predicate for
reconsidering the abstraction; a later-created or newly matching site falsifies no sweep.

Reopen only a genuinely live competing judgment: a settled direction stays settled whatever
shape its repair takes (`premise/recognition-and-authority.md` §Decision Tiering). Where
governing surfaces conflict, or findings pull one clause or invariant in opposite directions,
a declared authority order or settled direction identifies what governs — the direction, not
the repair shape or execution permission (`premise/instruction-authoring.md` §Conflicting
Instructions). Where nothing settles it or its authority is contested, it is a judgment,
recorded showing both surfaces or readings, their disagreement, their authority relation or its
absence, and any repair landed in one direction, as an open-ended direction question.

A settled decision reaches a finding only where the finding lies within the limits the
decision's terms set and those terms cover the finding's whole claim, its failure scenario and
consequence included (`premise/recognition-and-authority.md` §Detection with Authority). A repair
stands as reaching a settled direction only once the artifact shows it delivers it.

Read each surviving finding as a drop, a carry or a repair: dropped where a
settled decision (a declared standing premise of the repository included) that reaches it, or in PR scope the declared scope where its §Scope beyond the ask takes nothing in, places its ask outside the contract (citing that
decision or scope), or it shows only something unstated, which grounds no repair (on an instruction surface,
`premise/instruction-authoring.md` §Override Gate tells a gap in the text from this); carried where a citable
ground hands it to successor work, with its reason; otherwise a repair,
whose shape and scope a ground settling it fixes only where it says so. A finding that answers a problem an earlier addition created,
rather than the original subject, where that addition computed what the contract leaves to
judgment, goes to the root-or-local judgment Phase 4 step 3 names, its root checked first
(`premise/specification-and-judgment.md` §Cases in Place of a Judgment). What survives grounds a repair through the consequence it verified, read
as an ablation: the least text that resolves that consequence and loses no other obligation —
an existing carrier before a new one, a removal before an addition
(`premise/instruction-authoring.md` §Where a Repair Lands), on an instruction surface as the
[editing rule](references/editing-rule.md) reads it — a recommendation, not the disposition. A repair adding a case so that a judgment holds on one path, where the same judgment
must hold on every path reaching the same end under the same cause, is instead that judgment
placed once where every path passes, or the input domain narrowed. Unless a citable
ground settles the root or where that judgment goes (in PR scope a verified root does, its
removal the repair and no carrier withheld, except on a recurrence), the choice between root
and local is a judgment, for a shared-cause reading too, even when each isolated fix looks mechanical.

An unobserved failure case — one Phase 2 exercised and did not reproduce on the operating path,
or on an instruction surface any with no failure observed — is read under
`premise/specification-and-judgment.md` §Unobserved Failure Cases before a repair is shaped:
the root-or-local judgment brought forward to its first case. A settled decision on how the case is
handled governs it. Otherwise, where on an instruction surface that section leaves the case
to the multi-turn exchange that can correct it, a finding Phase 2 did not drop is repaired by
stating the obligation as a principle in place of handling for the case, citing the section. For
any other case, a declared input domain that includes the condition settles where the judgment
goes, and the repair covers that domain; where the
contract does not settle it, it is a judgment: one per independently unresolved boundary, carrying the scenarios
its answer settles. A narrowing names
the ordinary use it must preserve, and where it would cut an essential obligation the condition
is covered instead; it may stay off the artifact, and a later drop citing it rechecks its basis
on the current artifact.

A repair is Mechanical where, with any citable ground or answer fixed, its plausible shapes do
not materially diverge (`premise/recognition-and-authority.md` §Decision Tiering) or diverge only
within a direction the user answered, and writable where it is Mechanical and on the change's side or a citable scope license takes it
in: the user's direction, the purpose, a mandated sweep, or settled precedent. Any other repair
rests on a judgment, and so does withholding a whole carrier where another repair keeps part of
what it delivers; it is writable once that judgment is not `Open` and what settles it takes the repair. In PR scope,
no repair is writable while a Phase 4 step 2 risk on it is open.

A standing judgment the grant reaches and no answer settles, a choice that leaves no diff
included, is decided by the driving session in context and recorded as `Decided` — the choice,
its basis, the alternative set aside, the grant's words it rests on, and its commits once they
land — in the trace and in PR scope the state file. Any other that no answer settles is open: a landed answer stays as it
stands, its consequence — who would act on the wrong answer, how soon, and what could take it
back — and its `Rests` reading go with it to the starting session or the user when it is
recorded, and the loop goes on with what is settled.

**Recurrence:** identify the same defect by clause or invariant across changes of
wording and file. Before another repair on that ground, compare the failure case
with what the earlier repair promised. Cite that repair and why the defect
returned or differs in the finding's existing trace entry. Settled
policy absorbs an initial uninformed return. A return after a fix was visible or a constituted decision conveyed
requires diagnosis before the loop ends. A still-self-evident incomplete repair, a site a sweep
missed included, keeps its classification and is rewritten once in the next apply pass with the
recurrence history in its hand-off. A recurrence — a return after that diagnosed rewrite, or after
a repair resting on a `Decided` or `Answered` judgment that the diagnosis does not read as a
still-self-evident incomplete repair — discredits the
diagnosis or the judgment and is a new judgment, the user's, open until they answer it, an
earlier answer or grant settling nothing of it. The one exception is a recurrence on a clause that
settles a case Phase 3 leaves to the exchange, its returning failure such a case too: it is a
judgment `Granted` reads like any other. Once such a clause has gone back to its principle, by
whatever repair, the same defect's return in such a case is repaired once more on that reading, and
a return after that is the user's. Each `Decided` record here carries the recurrence history. A recurrence that is the
user's shows the landed repair and its consequence, no further fix written for
it while the loop goes on with what is settled. It leads with the driving session's own proposal and asks to reconsider the
approach — narrowing the domain, removing the root (a surrogate for a judgment another surface
already carries, the premise layer included, named where the driving session found it), or
redesigning — with the directions tried and the failure case each left open. A contested design
decision is a judgment carrying the recurrence history. History carries from A rounds into B rounds; two sources
naming one defect on one artifact add evidence, not a failed repair. Recurrence ends through
repair or constituted direction, not reviewer suppression.

Read trajectory from recurrence, causes, and base provenance, separating introduced,
fix-induced, and pre-existing-side work when deciding what this unit carries; a rising
finding count changes neither the criterion nor source scope.

### Phase 4 — Apply and check the bundle

An apply pass runs where `route` gives `writing`; in a first round that is an A round where
`challenge` holds, its settled repairs go through round 2's Phases 2 and 3 and are written in
its apply pass. For PR scope, follow [PR scope](references/pr-scope.md) before the first edit.
The driving session takes the first writer route that applies: for a pass holding a risk action the
driving session keeps, or a pass step 3 guards, the driving session scans, writes and checks; where the host offers a
full-context fork, one fork per pass does all three (the host reference names the mechanism);
otherwise the driving session does all three. Whichever route writes, a site on an instruction surface is
written against the [editing rule](references/editing-rule.md). A repair is dispatched only
once it is writable as Phase 3 says, an answer it rests on, the user's selected batch included,
recorded first. A writer that meets a judgment leaves the sites resting on it unwritten, and the
pass runs to its end; the driving session decides it where `Granted` holds and records it before
dispatching any repair resting on it. A writer returns at the end of the pass,
or at a gate it cannot settle, carrying what Trace and Exit requires of the pass so far, every
judgment it met among it, so the driving session records rather than re-derives it.

1. The scanner scans planned change points, adjacent interactions, and repeated
   instances, derives each fix's predicate from the violated invariant and verified cause,
   and enumerates its sites. It traces the state a repair touches through its production,
   transfer, invalidation and consumption to every recipient it reaches, not only the one the
   finding names, transitions, interleavings and absence paths included
   (`premise/verification-discipline.md` §Verify Before Done), and states the observation
   that would falsify the repair, selecting bounded checks from it. Each repair carries the
   failure case that required it and its preserved anchor — a constituted decision, an
   earlier failure case on the same clause, or else the ordinary behavior the
   specification already fixes there. Every
   site is semantically verified and risk-screened before it is written; a new unscreened
   site returns for screening. Matching sites are swept in this pass within the settled
   scope, reporting expansion.
2. Risk is separate from Mechanical/Judgment classification. Route substrate actions to host
   permissions; an unsettled epistemic risk to apply, defer, or drop goes to the user in
   working-tree scope at a gate, and in PR scope is open. Rejection blocks an edit not yet written.
3. Repeated fix-induced follow-ups across consecutive rounds move judgment, not
   writing: before the next pass is dispatched, the driving session reads from its
   enumerated predicate and sites whether those repairs have become a chain in which
   each answers a problem the previous addition created rather than the original
   finding's subject. Such a chain suggests the first addition computed what the
   contract leaves to judgment; removing that surrogate with the machinery grown around
   it, against adding the next case, is the plan-level root-or-local judgment. Return to
   autonomous apply after a review without that pattern.
4. Read every written and swept site against its disposition and exercise the repaired
   invariant along what the scan traced and against the failure case and anchor the repair
   carries; a check offered as a guard shows that it rejects
   the failure it names. Repair a known discrepancy within the settled disposition and
   re-check the affected bundle before hand-forward; an edit the check finds no longer
   writable as Phase 3 says is withdrawn before hand-forward and the judgment returned, as above, and the rest re-checked.
   Record unavailable checks with their reason and consequence for confidence.
5. After the checks, unavailable-check limits included, the writer commits to the settled
   landing for PR scope, pushes where that landing has a remote, and returns.

### Phase 5 — Re-review and stop on evidence

Once a round is recorded, `route` gives the next stage: `writing` goes to Phase 4; `ready` runs
[the exit's fit pass](#the-exits-fit-pass), which exits or returns the unit through `route`; `reviewing` refreshes changed files and design
intent and obtains a **full** re-review from each source the next round schedules, after
dispositions that landed no edit too. For PR scope, use the pointer
[PR scope](references/pr-scope.md) supplies, or the reviewed pointer where the head has not moved since the review. These reviews are the next round's: Phase 1's rules apply to them, and their findings and
direction go straight to Phase 2. The loop never merges; whoever merges reads its open judgments first.

Unreached axes, missing reach reports, output beyond what `Full` requires a source to have seen
that it did not see, what `/inquire` could not reach, an unavailable split
consult, and a fit pass's unreached places and mismatches settled as another owner's (with that
owner) remain residual,
reported beside the clearance and never as reviewed: they force no round and set no `FollowUps`.

### The exit's fit pass

At each arrival at `ready` the driving session invokes `/contextualize` — the skill call
itself — on the artifact the latest round reviewed and every `Decided` item, against what the
user wanted, the grant, the design-decision ledger and touched-surface conventions, before the
exit is reported. What the user wanted is read from the accumulated context and their own words,
across the originating conversation, the rounds and earlier invocations; a reviewer's proposal or a surviving edit alone
establishes none of it. The sheet connects each intention to the turn it comes from and the
behavior the codebase shows at the reviewed head or working-tree state. The call
states that nothing outside the conversation is within what this run may write. No pass runs before any round has
reviewed an artifact, or at an immediate stop; a stop the user makes that leaves room for it
runs the pass to report only. A pass's open judgments that still stand carry into each later pass. The sheet folds into the exit, one that defeats the verdict ending it
`withheld` before any other item:

- a repair whose handling the sheet, an answer or the grant settles, and that is writable now,
  is `Writable`, returning the unit through `route`, its judgment recorded `Decided` or
  `Answered`; an item the sheet hands back that no answer or grant settles is an open judgment;
- a `Decided` item whose grant words, the sheet shows, do not reach it no longer counts as
  `Decided`;
- a settled discard is reported as a settled withdrawal;
- a sheet that defeats the verdict (`Defeated`) is reported with its consequence. A pass that
  did not run or finish creates no open judgment of its own.

## Trace and Exit

Present each round's trace and continue without a gate:

```
Round k — A | B — host / sources in force / scheduled sources → usable returns / stage — reviewed base → head or working-tree state — verdict
Challenge: `challenge` readings and their basis, and the repairs held for round 2 (round 1, where the sources in force are staged)
Frozen: outstanding at the previous A round → this round (none before round 1) — next round A (confirmation | shrinking) | B (discharged | stalled | recurred | other judgment | challenge | sources changed) (A rounds only)
Exercised: source-reported reach and gaps (omit for a standing no-channel source)
Call: observed settings or diagnostics, when present; per source, what stayed unseen at its verdict — the record `Full` is read against
Goal: loop's goal reading and its findings, including none (omit if no declared goal)
Roots: Phase 3 shared-cause reading — each shared cause with the findings it explains, or none; any split consult with its question and answer
Relay: findings dispositioned on cited ground → applied | dropped: basis | carried: reason
Decided: judgments made on the grant → the record Phase 3 keeps
Answered: judgments the user answered, at a gate or later → their words, applied | dropped: basis | carried: reason
Open: judgments left the user's → consequence, `Rests` or not
Apply: writer route (fork | driving session) → commits or new head, or tree state (omit if no pass ran)
Landing: repair destination (PR only)
Fit: each fit pass that ran — its sheet, and the stage it returned the unit to or why the exit stands or is withheld
```

Each verified finding carries base provenance and, where Phase 2 exercised it, the outcome
recorded; an applied fix also carries its failure case and anchor, its predicate,
sweep side effects, check artifact, evidence, unexercised limits, unavailable-check reasons,
and, where its ground left the shape open, the shape taken and the alternative set aside, all
with that repair's entry and apart from the source-reported `Exercised` line. Each finding has
one Relay/Decided/Answered/Open home. Preserve write discrepancies
and their reconciliation; carried reasons are records, and later reviews detect findings
fresh.

At every exit, present in this order: how the change and the grant were read; the `Decided`
and `Answered` records, each `Decided` item on its own with the grant's words quoted, a choice
that left no diff included; each clause returned to its principle, by whatever repair; what was done — the rounds this invocation ran and, where a review ran,
the reviewed head or working-tree state (for `withheld`, edits and changes to the conveyed
direction since it, and settled repairs left unwritten), the final round's kind and the sources
in force; the clearance `exitAs` gives and what ended the loop: its own end, the user's stop, a
stop the procedure makes, or an outside interruption; the open judgments, heaviest consequence
first, each judged afresh on the final reviewed artifact for whether it still stands, its
consequence and `Rests`; and, where a review ran, the last pass's sheet, settled withdrawals and
why the exit stands or is withheld, or that it did not run or did not finish, with no cause, and
the accumulated dispositions and residual, standing source limits included — a drop whose basis
reads the user's words or decisions shown on its own, with the words quoted, the reading taken
and the finding dropped, and every other drop as a count with its trace location. Read [exit
handover](references/exit-handover.md) before offering durable recording.

For PR scope, the exit also hands over the PR's reading as [PR scope](references/pr-scope.md) §The
PR's reading says.
