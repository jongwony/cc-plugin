---
name: review-loop
description: "Review-resolve loop over a change and its governing surfaces. Verifies each finding against the codebase and the base it is measured from, applies the repairs whose direction is settled, and re-reviews until a round adds none, handing what only the user can decide back as decisions."
skills:
  - aitesis:inquire
  - epharmoge:contextualize
---

# Review Loop

## Driving session

The loop runs in a session of its own, the driving session, which the session that started
it starts as the driving host's reference names. The starting session stands where the user
stands: each gate's question, each decision a delegation reaches as it is recorded, and the
exit presentation go to it as a message; only a gate ends the turn. Each reply is read whole for whose answer it carries
(`premise/recognition-and-authority.md` §Context and Utterance as First-Class Ground); where a
gate or decision takes the user's own answer and a reply does not plainly carry their words,
it stays open, and the driving session says so, putting the question again with what it needs. A person who drives the loop directly is addressed directly.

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
consult is unavailable and recorded as residual.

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
places state one thing and would have to be kept in step. Distinguish source analysis from
executed checks. Request `direction` after findings on a non-approval; no single mechanism is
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
The block reads the sources that `entry` and the user's turns establish, and fixes how a
surviving finding is handled, what the per-PR state file keeps of chains, which phase each round
takes and which sources it schedules, and when the loop ends. The order of the phases, where the
loop holds for the user, and how it resumes are the rules below.
-/

namespace ReviewLoop

/-- The session as it stands: the invocation, the user's turns, each source's returns, the
    captured base, the design-decision ledger, and the trace. -/
axiom Session : Type

/-- A reviewer, by the name the host knows it under. -/
abbrev Source := String

/-- The sources a round owes reviews from. It holds at least one source by construction. -/
structure Sources where
  first : Source
  rest  : List Source

def Sources.toList (d : Sources) : List Source := d.first :: d.rest

/-- A finding a source reported, or one the loop's own goal reading added. -/
structure Finding where
  source : Source
  site   : String
  claim  : String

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

/-! ── FINDINGS ── -/

/-- **Your judgment**, from verifying the finding against the current artifact: the artifact
    refutes it, an existing rule that already prevents its failure included, that rule its basis.
    A refuted finding is dropped with its cited basis and takes no provenance. -/
axiom Refuted : Session → Finding → Prop

/-- Where a surviving finding's issue stood at the captured base, or for `loopIntroduced` at the
    PR head before the first loop repair. -/
inductive Provenance
  /-- the issue already held -/
  | preExisting
  /-- absent at base; the change alone supplies the defect -/
  | introduced
  /-- absent at base, but an independent condition is jointly necessary -/
  | indeterminate
  /-- PR scope: absent at the PR head before the first loop repair, and supplied by a loop
      repair -/
  | loopIntroduced

/-- **Your reading** of where a surviving finding stood, as `Provenance` says, following moves and
    renames. -/
axiom provenance : Session → Finding → Provenance

/-- The side a finding takes when scope is decided. -/
inductive Side | ofChange | preExisting

def Provenance.side : Provenance → Side
  | .introduced     => .ofChange
  | .preExisting    => .preExisting
  | .indeterminate  => .preExisting
  | .loopIntroduced => .ofChange

/-- PR scope: a chain the state file keeps, under the key the driving session's chain reading
    records (§Chains). `links`: the links written to it; `answered`: the starting session's
    delegated answer to a decision from its second link on is used. -/
structure Chain where
  links    : Nat
  answered : Bool

/-- The state file's chains, by key. -/
structure Store where
  chains : String → Option Chain

/-- A write: a link on chain `k`, or the starting session's delegated answer to a decision on
    chain `k` from its second link on. -/
inductive Event | link (k : String) | answer (k : String)

def Store.set (st : Store) (k : String) (c : Chain) : Store :=
  { st with chains := fun k' => if k' = k then some c else st.chains k' }

/-- A delegated answer is taken once per chain, and only from its second link on. -/
def Store.step (st : Store) : Event → Store
  | .link k =>
    match st.chains k with
    | some c => st.set k { c with links := c.links + 1 }
    | none   => st.set k ⟨1, false⟩
  | .answer k =>
    match st.chains k with
    | some c => if !c.answered ∧ 2 ≤ c.links then st.set k { c with answered := true } else st
    | none   => st

def Store.empty : Store := ⟨fun _ => none⟩

/-- **Your reading**: the writes the state file records, in order; none in working-tree scope. -/
axiom written : Session → List Event

noncomputable def store (s : Session) : Store := (written s).foldl Store.step Store.empty

/-- How a finding ends: a verified repair, a drop with its cited basis, or carried with its
    reason — a successor handover or declared residual. -/
inductive Disposition | applied | dropped | carried

/-- **Your reading**: the disposition a citable ground already settles for this finding — the
    user's prior direction, the PR's purpose, a governing rule the Phase 0 harvest found, or
    citable precedent — or `none`. A ground that settles `applied` settles that the finding is
    repaired; it settles the repair's shape and its scope only where it says so, and `classOf`
    and `Licensed` read what it leaves. -/
axiom settled : Session → Finding → Option Disposition

inductive Class
  /-- Extension: a verified bug with a self-evident localized fix, or another deterministic edit
      whose plausible shapes do not materially diverge -/
  | mechanical
  /-- Constitution: materially different repair trajectories (withholding a whole carrier, where
      another repair keeps part of what it delivers, is one), unresolved design trade-offs,
      unentrusted scope/risk decisions (§Scope beyond the ask says when beyond-the-ask work is
      one), a repair that rests on a
      value only the user holds, or a repair whose Mechanical diagnosis a recurrence after its
      diagnosed rewrite has discredited, a chain's second or later link among them unless an
      answered direction takes it in before that answer's repair lands -/
  | judgment

/-- **Your judgment** of a surviving finding that is to be repaired or whose disposition nothing
    cited settles: whether a repair choice is still live once what `settled` gives is taken as
    fixed. -/
axiom classOf : Session → Finding → Class

/-- **Your judgment**: a citable scope license — the user's direction, the purpose, a mandated
    sweep, settled precedent, or in PR scope the user's design delegation the loop-start
    `/inquire` found — takes the repair of this pre-existing-side defect into this unit. -/
axiom Licensed : Session → Finding → Prop

/-- What Phase 3 does with one surviving finding. -/
inductive Handling
  /-- relayed with its basis, recording side effects; no question -/
  | relay (d : Disposition)
  /-- applied and reported with its basis — the cited ground where one settled it — without a
      decision -/
  | apply
  /-- a decision, recorded with its consequence and whether it blocks the merge, and left open
      and unrepaired: the loop picks no side, writes no further repair, leaves one already landed
      as it stands, and goes on with what is settled. Its answer, a scope answer included, sets
      the disposition. -/
  | decide

open Classical in
/-- Whether or not a ground settled that a finding is repaired, what is still live in it and its
    side decide between repair and decision. -/
noncomputable def handling (s : Session) (f : Finding) : Handling :=
  match settled s f with
  | some .dropped => .relay .dropped
  | some .carried => .relay .carried
  | _ =>
    match classOf s f, (provenance s f).side with
    | .judgment, _              => .decide
    | .mechanical, .ofChange    => .apply
    | .mechanical, .preExisting => if Licensed s f then .apply else .decide

/-! ── ROUNDS ── -/

/-- The source Phase A schedules alone: Claude's `/code-review`. -/
def claude : Source := "code-review"

/-- Two or more distinct sources are in force. -/
def Sources.dual (d : Sources) : Bool := d.rest.any (· != d.first)

/-- The sources in force run Phase A before Phase B: two or more, Claude's among them. -/
def Sources.staged (d : Sources) : Bool := d.toList.contains claude && d.dual

/-- A round's kind. It is not one of Phases 0–5: every round runs Phases 1–5. -/
inductive Phase
  /-- Claude alone reviews; every other source stays in force and gives no verdict -/
  | a
  /-- every source in force reviews -/
  | b

/-- The sources a round of this phase owes reviews from. -/
def schedule : Phase → Sources → List Source
  | .a, d => if d.toList.contains claude then [claude] else []
  | .b, d => d.toList

/-- A reviewed artifact: the reviewed head, or the working-tree state. -/
abbrev Artifact := String

/-- A round as the trace records it. `sources`: those in force when it ran; `returned`: those
    whose call gave a usable return. The frozen set is the verified mechanical repairs
    (`Handling.apply`) from Claude's first review, fixed then; no later finding joins it. A frozen
    repair is discharged when an A round's full Claude review (`Full`) of a head carrying it no
    longer returns its defect. -/
structure Round where
  /-- the round's number in this invocation -/
  number   : Nat
  phase    : Phase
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

def Round.scheduled (r : Round) : List Source := schedule r.phase r.sources

/-- **Your reading**: the rounds this invocation's trace records, newest first. -/
axiom trace : Session → List Round

/-- The latest round the trace records. -/
noncomputable def latest (s : Session) : Option Round := (trace s).head?

/-- **Your reading**: the artifact as it stands now — the current repair landing's head, or the
    working tree's state. -/
axiom head : Session → Artifact

/-- **Your reading**: this source's usable return in this round is a full review of the round's
    artifact, whether the round's first review or a re-review: one whose reach covered that
    artifact. -/
axiom Full : Session → Round → Source → Prop

/-- **Your reading**: this source's usable return in this round returned `approve` or zero new
    non-refuted findings. A finding is new in its discovery review even when deferred or handed
    over; its later return is not new and preserves the disposition. -/
axiom NoNew : Session → Round → Source → Prop

/-- **Your reading**: at least one finding of this source's return in this round, new as `NoNew`
    reads it, survives verification. -/
axiom Held : Session → Round → Source → Prop

/-- This source's return in this round is usable and a full review of the round's artifact. -/
def Round.full (s : Session) (r : Round) (x : Source) : Prop := x ∈ r.returned ∧ Full s r x

/-- That full return is clear: `approve`, or zero new non-refuted findings. -/
def Round.clear (s : Session) (r : Round) (x : Source) : Prop := r.full s x ∧ NoNew s r x

/-- **Your judgment**, at Phase 0 from the change and its harvested intent, and again on Claude's
    first review's verified findings before round 1's apply pass: the change carries an invariant
    in dispute, or a consequential risk a second reviewer should challenge before the first edit;
    the invocation then goes to B before any A write. -/
axiom challenge : Session → Bool

/-- The first round's phase. -/
def startPhase (d : Sources) (c : Bool) : Phase :=
  if d.staged && !c then .a else .b

/-- The outstanding count the round before left, where that round was an A round. -/
def prevA : List Round → Option Nat
  | p :: _ =>
    match p.phase with
    | .a => some p.outstanding
    | .b => none
  | [] => none

/-- The phase after round `r`, given what the A round before it left. B continues as B. A
    continues only while a round strictly lowers the outstanding frozen repairs; the round after
    the first A round, with none before it, is the confirmation round. -/
def nextPhase (r : Round) (prev : Option Nat) : Phase :=
  match r.phase with
  | .b => .b
  | .a =>
    if r.recurred || r.otherJudgment then .b
    else if r.outstanding = 0 then .b
    else
      match prev with
      | none   => .a
      | some p => if r.outstanding < p then .a else .b

/-- The phase the next round takes. -/
noncomputable def upcoming (s : Session) : Phase :=
  match inForce s, trace s with
  | none,   _         => .b
  | some d, []        => startPhase d (challenge s)
  | some d, r :: rest =>
    if d.staged then
      if (r.phase matches .a) && challenge s then .b else nextPhase r (prevA rest)
    else .b

/-- The Phase 3 split consult's condition, in round `r` on the artifact standing now: one
    scheduled source's full return is clear while another's new findings survive verification. -/
def SplitConsult (s : Session) (r : Round) : Prop :=
  r.artifact = head s ∧ ∃ x ∈ r.scheduled, ∃ y ∈ r.scheduled, x ≠ y ∧
    r.clear s x ∧ y ∈ r.returned ∧ Held s r y

/-! ── CONVERGENCE ── -/

/-- **Your reading**: every surfaced finding is dispositioned. -/
axiom AllDispositioned : Session → Prop

/-- **Your reading**: a recurrence awaits diagnosis. -/
axiom RecurrencePending : Session → Prop

/-- **Your reading**: an edit has landed since the latest review. -/
axiom EditedSinceReview : Session → Prop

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

/-- That full review of the current artifact is clear. -/
def Clear (s : Session) (x : Source) : Prop := AtLatest s (·.clear s x)

/-- The latest round is a B round. -/
def LatestB (s : Session) : Prop :=
  match latest s with
  | none   => False
  | some r => r.phase = .b

/-- The reviews every qualifying exit reads: a full return of the current artifact in the latest
    round, a B round, from every source in force. An A return on the same artifact (whatever is
    in force at exit), a consult, or a missing return does not count. -/
def Reviewed (s : Session) (d : Sources) : Prop :=
  LatestB s ∧ ∀ x ∈ d.toList, FullyReviewed s x

/-- **Your reading**: the latest round, on the current reviewed artifact, left unwritten no repair
    settled and writable now, by `Handling.apply` or by an answer. A repair whose shape is still
    open, or whose sites wait on an open decision, stays with that decision. -/
axiom NoSettledRepair : Session → Prop

/-- **Your reading**: every surfaced finding is dispositioned or left open as a decision
    (`Handling.decide`, or in PR scope a Phase 4 step 2 risk decision). -/
axiom AllHandled : Session → Prop

/-- What every end the loop reaches on its own shares, on the current reviewed artifact. -/
def Ended (s : Session) : Prop :=
  ¬ RecurrencePending s ∧ ¬ EditedSinceReview s ∧ GoalRead s ∧ NoSettledRepair s

/-- Convergence: every review `Reviewed` reads is clear. -/
def Converged (s : Session) : Prop :=
  match inForce s with
  | none   => False
  | some d => Ended s ∧ AllDispositioned s ∧ Reviewed s d ∧ ∀ x ∈ d.toList, Clear s x

/-- The loop has done what review can settle: what is left is the user's to decide, and every
    source converging is not required. -/
def Settled (s : Session) : Prop :=
  match inForce s with
  | none   => False
  | some d => Ended s ∧ AllHandled s ∧ Reviewed s d

/-! ── EXIT ── -/

/-- **Your reading** of the exit's fit pass, the `epharmoge:contextualize` call Phase 5 makes at
    the loop's own end on the artifact the latest round reviewed: it returned its sheet, and the
    sheet leaves every premise of the round verdict standing; a wrong review range, a settled
    in-loop repair still writable and unwritten that the rounds' reading missed, or the
    withdrawal of a result the verdict relied on, among others, defeats it. False where the pass did not run, ran only at a stop, or was
    interrupted. -/
axiom FitSupportsExit : Session → Prop

/-- **Your reading**: at the loop's own end, an open decision — a finding's, one the fit pass
    returned, or a question the loop-start `/inquire` handed back — blocks the merge. -/
axiom BlocksMerge : Session → Prop

/-- **Your reading**: at the loop's own end, an open decision that does not block the merge
    remains, or successor work was carried. -/
axiom FollowUps : Session → Prop

inductive Exit
  /-- clean convergence: every source clear, no open decision, no successor work -/
  | converged
  /-- mergeable, with non-blocking decisions or successor work left (`FollowUps`) -/
  | settled
  /-- an open decision blocks the merge -/
  | diverged
  /-- non-convergence, reported with the latest reviewed artifact, later edits, unfinished
      repairs, residuals, and retained decisions -/
  | notConverged

open Classical in
/-- How any exit is reported: the user's, a stop, or Phase 5's. A qualifying exit needs
    `FitSupportsExit`, which never raises the reading the rounds give. -/
noncomputable def exitAs (s : Session) : Exit :=
  if FitSupportsExit s ∧ (Converged s ∨ Settled s) then
    if BlocksMerge s then .diverged
    else if Converged s ∧ ¬ FollowUps s then .converged
    else .settled
  else .notConverged

end ReviewLoop
```

## Rules

The phases run in order. A gate presents its question and ends the turn: silence settles
nothing, what waits on the gate does not proceed, and the user's answer resumes the work where
it held. A decision (`Handling.decide`) is not a gate: the exit hands it over, and an answer
arriving earlier is carried out on the next apply pass that may write it. A decision takes the
user's own answer, except in PR scope where a starting session apart from the driving session
holds a delegation Phase 0 rule 4's harvest found reaching it, none assumed
(`premise/recognition-and-authority.md` §Judgment Across Delegation); a repair resting on a
value only the user holds, Phase 4 step 2's risk, and the beyond-the-ask batch take theirs even
then. The user's own words are kept where they answer; in PR scope an answer is recorded when
given, with who answered, its ground and the alternatives it set aside, its commits attached
when they land.

### Chains and the state file (PR scope)

A chain is an invariant a loop repair promised and its descendants. Which chain a
`loopIntroduced` finding Phase 3 keeps belongs to, and whether it is a new link, is the driving
session's reading by the recurrence rule's identity: a failed rewrite on a new head is a new
link, and two reports of one failure on one head are one. That reading is recorded in the state
file with the invariant, fix predicate, site and loop repair commit, and written as
`Event.link` under the chain's key; links count across rounds and invocations. A first link is
repaired as Phase 4 step 3 says for PR scope; a second link is the root-or-local decision, a
broken loop addition left in the head blocking the merge. The starting session's answer to it,
where Rules' delegation reaches it and no answer has yet settled it, is written as
`Event.answer` and its record in one update, and a writer acts on it only once `store` records it; one `store` does not take
goes to the exit's decisions. The user's own answer, a spent chain's included, is carried out
like any answer of theirs. A chain verification shows violated again after its answered repair
landed is spent: its findings go to the exit's decisions for the user's own answer,
merge-blocking ones flagged.

The driving session keeps the per-PR state file the host reference names: the captured base
and the PR head before the first loop repair; the landing and the current head; the sources
and the scope; each beyond-the-ask repair's scope and commit; each chain's links as read above,
with its answer and spend; the user's decisions in their own words and the delegated answers
with their provenance; the open decisions and outstanding repairs; and a pointer to each
finding's evidence and provenance. The user's batch is written to it before any writer acting
on it is dispatched.

### Scope beyond the ask (PR scope)

A pre-existing-side repair `Licensed` admits under the user's design delegation, and a defect
any beyond-the-ask repair supplies, are beyond-the-ask work: each lands in its own commit, riding along
while in-scope work still lands. Once only beyond-the-ask work would keep the PR open, its
non-blocking candidates read as `judgment` (an unentrusted scope decision) and go unwritten to
the exit's decisions; the user's answer picks one batch,
by default between invocations (an answer during the loop is carried out in it), recorded as
their decision and not reopened; the rest, and every non-blocking candidate after it, go to
successor work. Merge-blocking
beyond-the-ask work keeps ordinary handling; a pre-existing defect blocks the merge only where
this change exposes or worsens it.

### Phase A and Phase B

A round's phase is its kind, and every round runs Phases 1–5; `upcoming` gives the next
round's phase and `schedule` its sources. Sources in force that are not `staged` run B rounds
only; neither phase has a round cap. The frozen set `Round` describes decides only how long A
runs: an A round handles every finding it verifies as a B round does, and its apply pass writes
every repair settled in the round, frozen or not.

### Phase 0 — Set the invocation and its ground

1. Settle the sources as `entry` has it.
2. Resolve explicit or current-branch PR scope; otherwise use the working tree. Capture the
   resolved diff base SHA and changed-file list; for working-tree scope, include staged,
   unstaged, and recursively enumerated untracked paths, and keep the captured `HEAD` as
   base even after loop commits. No changes means ask what to review and stop. For a PR, read
   [PR scope](references/pr-scope.md) **before the first review**, and again before repairs.
   This invocation's own designation, base and landing govern, and its rounds start afresh.
3. For PR repairs, relay an already-settled `head` or `stacked` landing, a stated standing
   practice included, with the reading and its basis. When unsettled, review and dispose
   read-only and ask before the first repair; silence at that gate stops repairs. Hold the
   settled landing for this invocation, keeping the captured review base. A correction before
   repairs are committed replaces a misread designation; after commits, show what landed
   where and stop for recovery direction. A different landing belongs to a new invocation.
4. Invoke `/inquire` — the skill call itself — once, at the loop's start, on the change and
   the intent that governs it; its collection is this harvest. The loop takes from it the
   applicable rules and adjacent design rationale for the changed surface; the project's goal
   and authority order from its own declarations, or that none was found; the user's
   delegation, from their rules or the starting session's brief; for a PR, the state file at
   the path the host reference names, whose outstanding repairs enter round 1 as findings
   Phase 2 verifies on the current artifact, and whose answered decisions their recorded answer
   settles where the basis it cites still holds; each `premise/` section a clause
   cites, from the epistemic-protocols premise layer its `route` plugin delivers, the citing
   clause's own statement governing where that layer is absent; and the design-decision
   ledger, which only decisions holding independently of current code state enter, a revised
   decision superseding its predecessor with the retirement on the trace. A question it hands
   back as the user's goes to the exit's open decisions with its consequence and
   merge-blocking flag; what it could not reach goes to the exit's residual. Convey repository
   material as pointers, and loop-constituted design decisions as content with their
   constitutive basis and the user's words where they establish direction. Where the sources
   in force are `staged`, read `challenge`.
5. **Preserve reviewer independence.** Convey design intent, allowing the reviewer to
   challenge defects that intent causes. Keep fix-status claims, dispositions, do-not-reflag
   instructions, shared-cause hypotheses, split-consult answers, chain state and the state
   file's contents out of what the loop conveys to reviewers; a recorded answer enters only as
   the direction it settles. What a reviewer reads with its own tools is outside this rule. Calibrate source severity by actual
   consequence against the mission: silent wrong results critical, broken runtime behavior
   high, edge-condition failures medium, consistency-only discrepancies low/suggestion; a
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

A call ending without a usable review contributes no verdict and satisfies neither
`Converged` nor `Settled`: show what returned and ask whether to continue this round without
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
verified against the current artifact before acting. `Refuted` is read from that
verification; each survivor then takes its `provenance`. A `loopIntroduced` survivor names the
loop repair's commit, the invariant it promised and the counterexample, insertions and
cross-file regressions included; a defect that would hold under any wording of loop-written
text takes the base's provenance.

### Phase 3 — Read the cause and settle disposition

Once per round, even when the sources found nothing, examine the artifact against the
project's stated goal: name the goal and consequence behind any additional finding, verify it
through Phase 2, and classify it with the rest. Record an empty reading too; only where no
declared goal was found is there no pass.

Where `SplitConsult` holds of this round, consult across that split before reading the set:
ask the source still holding findings what in the artifact would turn its verdict to approve,
and give those findings to the converged source to adjudicate, withholding the loop's
dispositions from both. A consult is not a review: its answers are material Phase 2 and this
reading weigh, never a verdict or a vote. A finding that survives it joins the verified set; where
its repair direction stays open, it reads as `judgment` and becomes a decision.

Read the verified set for a shared mechanism, competing explanations, unexplained findings,
and a falsifier. A source direction is one candidate, reconsidered after verification;
agreement with the loop's reading is not independent corroboration. A shared-cause reading directs repair only while its falsifier holds off; it neither drops
findings nor becomes constituted design intent. Recheck the falsifier when the surviving set
changes or a repair lands; retire a defeated reading and reclassify unlanded work. Across
rounds, compare new findings with prior fix predicates on the trace: a matching site a sweep
missed calls for completing the enumeration, an instance outside the predicate for
reconsidering the abstraction; a later-created or newly matching site falsifies no sweep.

Reopen only a genuinely live competing judgment: a settled direction stays settled whatever
shape its repair takes (`premise/recognition-and-authority.md` §Decision Tiering). Where
governing surfaces conflict, or findings pull one clause or invariant in opposite directions,
a declared authority order or settled direction identifies what governs — the direction, not
the repair shape or execution permission (`premise/instruction-authoring.md` §Conflicting
Instructions). Where nothing settles it or its authority is contested, record a decision
showing both surfaces or readings, their disagreement, their authority relation or its
absence, and any repair landed in one direction, as an open-ended direction question.

Each decision carries its consequence — who would act on the wrong answer, how soon, and what
could take it back — and whether it blocks the merge: it does where merging with that wrong
answer would reach the running service, its users, or sessions loading a changed rule or skill.

Before `handling` classifies a surviving finding, read whether it is needed at all. One whose
ask a settled decision or the declared scope already places outside the contract is dropped
as `settled` reads it, citing that decision; one that shows only something unstated grounds no
repair and is dropped on that basis. A PR-scope `loopIntroduced` link follows §Chains. Any
other finding that answers a problem an earlier addition created,
rather than the original subject, where that addition computed what the contract leaves to
judgment, goes to the root-or-local judgment Phase 4 step 3 names, removal its recommendation
(`premise/specification-and-judgment.md` §Cases in Place of a Judgment). What survives grounds a repair through the consequence it verified, read
as an ablation: the least text that resolves that consequence and loses no other obligation —
an existing carrier before a new one, a removal before an addition
(`premise/instruction-authoring.md` §Where a Repair Lands) — a recommendation, not the
disposition. A repair that adds a case, conjunct or guard so that a judgment holds on one path,
where the same judgment must hold on every path reaching the same end, is instead that judgment
placed once where every path passes, the cases standing in for it removed, or the declared
input domain or premises narrowed so the cause falls outside the contract. Unless a citable
ground settles the root or where that judgment goes, the choice between root and local is a
plan-level Judgment item. `handling` then settles each surviving finding.

**Recurrence:** identify the same defect by clause/invariant, not phrasing or line. Settled
policy absorbs an initial uninformed return. A return after a fix was visible or a constituted decision conveyed
requires diagnosis before the loop ends. A still-self-evident incomplete repair stays
Mechanical and is rewritten once in the next apply pass with the recurrence history in its
hand-off; a recurrence after that diagnosed rewrite discredits the Mechanical diagnosis and
becomes a decision showing the landed repair, its consequence and merge-blocking flag judged
with it in place, and the loop writes no further fix but goes on with what is settled. A contested design decision becomes a
decision with the recurrence history. History carries from Phase A into Phase B; two sources
naming one defect on one artifact add evidence, not a failed repair. Recurrence ends through
repair or constituted direction, not reviewer suppression.

Read trajectory from recurrence, causes, and base provenance, separating introduced,
fix-induced, and pre-existing-side work when deciding what this unit carries; a rising
finding count changes neither the criterion nor source scope.

### Phase 4 — Apply and check the bundle

An apply pass runs where the settled dispositions leave a repair to write, except in a Phase A
round 1 where `challenge` holds, whose settled repairs go through round 2's Phases 2 and 3 and
are written in its apply pass; otherwise the round goes to Phase 5. For PR scope, follow
[PR scope](references/pr-scope.md) before the first edit. The driving session settles
disposition and takes the first route that applies: for a pass holding a risk action the
driving session keeps, the driving session scans, writes and checks; where the host offers a
full-context fork, one fork per pass does all three (the host reference names the mechanism);
where it offers a fresh-context delegate, the driving session scans and hands the predicate and
screened sites over in a self-contained brief, and the delegate writes and checks; otherwise
the driving session does all three. A writer returns whenever it stops — at a gate it cannot
settle, or at the end of the pass — carrying what Trace and Exit requires of the pass so far,
so the driving session records rather than re-derives it.

1. The scanner scans planned change points, adjacent interactions, and repeated
   instances, derives each fix's predicate from the violated invariant and verified cause,
   and enumerates its sites. It traces the state a repair touches through its production,
   transfer, invalidation and consumption to every recipient it reaches, not only the one the
   finding names, transitions, interleavings and absence paths included
   (`premise/verification-discipline.md` §Verify Before Done), and states the observation
   that would falsify the repair, selecting bounded checks from it. A live judgment about
   consistency or evidence support returns to Phase 3 before its dependent repair. Every
   site is semantically verified and risk-screened before it is written; a new unscreened
   site returns for screening. Matching sites are swept in this pass within the settled
   scope, reporting expansion.
2. Risk is separate from Mechanical/Judgment classification. Route substrate actions to host
   permissions; an unsettled epistemic risk goes to the user for apply, defer, or drop, and
   takes the user's own answer — in working-tree scope at a gate, in PR scope as a decision
   whose repair alone waits unwritten. Rejection blocks an edit not yet written.
3. Repeated fix-induced follow-ups across consecutive rounds move judgment, not
   writing: the next apply pass returns its enumerated predicate and sites to Phase 3
   before writing. Phase 3 reads whether those repairs have become a chain in which
   each answers a problem the previous addition created rather than the original
   finding's subject. Such a chain suggests the first addition computed what the
   contract leaves to judgment; removing that surrogate with the machinery grown around
   it, against adding the next case, is the plan-level root-or-local judgment. Return to
   autonomous apply after a review without that pattern.
   In PR scope, [chains](#chains-and-the-state-file-pr-scope) take this guard's place: a chain's
   first link is repaired by re-deriving the clause once from the obligation its invariant
   serves, with the chain's history in the writer's hand.
4. Read every written and swept site against its disposition and exercise the repaired
   invariant along what the scan traced; a check offered as a guard shows that it rejects
   the failure it names. Repair a known discrepancy within the settled disposition and
   re-check the affected bundle before hand-forward; a live judgment returns to Phase 3.
   Record unavailable checks with their reason and consequence for confidence.
5. After the checks, unavailable-check limits included, the writer commits to the settled
   landing for PR scope, pushes where that landing has a remote, and returns.
6. A judgment returned to Phase 3 and settled resumes the pending step in the same apply
   pass; one Phase 3 records as a decision carries its dependent repair unrepaired with it,
   and the pending step resumes on the sites that do not depend on it.

### Phase 5 — Re-review and stop on evidence

When the processed round has not reached an end below, a settled repair it handles still
unwritten goes to Phase 4 first, where Phase 4 runs an apply pass; then refresh changed files and design intent and obtain a
**full** re-review from each source the next round schedules, after dispositions that landed
no edit too. For PR scope, use the re-review pointer [PR scope](references/pr-scope.md)
supplies, or the reviewed pointer where the head has not moved.

These reviews are the next round's: Phase 1's rules apply to them, and their findings and
direction go straight to Phase 2. Where `Converged` or `Settled` holds, the loop ends through
[the exit's fit pass](#the-exits-fit-pass). The loop never merges; the session that started
it reads the exit's merge-blocking decisions before it does.

Unreached axes, missing reach reports, and open deferrals remain residual: they force no
further round and are never reported as clearance. An external interruption supplies no
convergence evidence.

### The exit's fit pass

Where `Converged` or `Settled` holds, the driving session invokes `/contextualize` — the
skill call itself — once, at the exit, on the artifact the latest round reviewed, against the
design-decision ledger and touched-surface conventions, before the exit is reported. The call
states that nothing outside the conversation is within what this run may write — the
reviewed artifact, its checkout and the PR included. No pass runs before any round has
reviewed an artifact, or at an immediate stop; a stop the user makes that leaves room for it
runs the pass to report only. The sheet folds into the exit:

- an item it hands back as the user's, or a write it would make but may not, is an exit
  decision with its consequence and merge-blocking flag, unless it is one that defeats
  `FitSupportsExit`; one that blocks the merge makes the exit `diverged`;
- a mismatch settled as another owner's goes to the exit's residual with its owner, and so
  does each place the pass's reach names as not reached;
- a settled discard is reported as a settled withdrawal;
- a premise the sheet shows false, or a withdrawal that defeats the verdict, ends the
  invocation `notConverged` and is reported as an exit decision with its consequence; a discard
  the verdict rested on blocks the merge. A pass that did not run, ran only at a stop, or was
  interrupted withholds qualification and creates no exit decision of its own.

Re-running, reverting or re-reviewing after a withheld exit is a later invocation's, on the
user's answer.

## Trace and Exit

Present each round's trace and continue without a gate:

```
Round k — Phase A | B — host / sources in force / scheduled sources → usable returns / route — reviewed base → head or working-tree state — verdict
Challenge: `challenge` readings and their basis, and the repairs held for round 2 (round 1, where the sources in force are staged)
Frozen: outstanding at the previous A round → this round (none before round 1) — next round Phase A (confirmation | shrinking) | Phase B (discharged | stalled | recurred | other judgment | challenge | sources changed) (Phase A rounds only)
Exercised: source-reported reach and gaps (omit for a standing no-channel source)
Call: observed settings or diagnostics, when present
Goal: loop's goal reading and its findings, including none (omit if no declared goal)
Roots: Phase 3 shared-cause reading — each shared cause with the findings it explains, or none; any split consult with its question and answer
Relay: autonomously dispositioned findings → applied | dropped: basis | carried: reason
Gated: findings a gate put to the user → applied | dropped: basis | carried: reason
Decisions: findings recorded for the user → consequence, blocks the merge or not; answered → who answered, applied | dropped: basis | carried: reason
Chains: chains a link was written to → links, answer and who gave it, spent or not (PR scope)
Apply: writer route (fork | delegate | driving session) → commits or new head, or tree state (omit if no pass ran)
Landing: repair destination (PR only)
Fit: the exit's fit pass where one ran — its sheet, and why the exit stands or is withheld
```

Each verified finding carries base provenance; an applied fix also carries its predicate,
sweep side effects, check artifact, evidence, unexercised limits, unavailable-check reasons,
and, where its ground left the shape open, the shape taken and the alternative set aside, all
with that repair's entry and apart from the source-reported `Exercised` line. Each finding has
one Relay/Gated/Decisions home: Gated where a gate asked the user, working-tree risk gates
included; Decisions where `handling` recorded one, a PR-scope risk decision and a later Phase 4
gate's answer included. Preserve write discrepancies
and their reconciliation; carried reasons are records, and later reviews detect findings
fresh. For PR scope, each round's trace is also appended to the trace beside the state file.

At every exit, present the exit as `exitAs` reads it — `converged`, `settled` or `diverged` as
`Exit` defines them, or `notConverged` — and what ended it — the loop's own end,
the user's stop, or an outside interruption — and, where a review ran: the reviewed head or
working-tree state, the final round's phase and the sources in force; the open decisions,
heaviest consequence first, each with its consequence and merge-blocking flag judged afresh
on the final reviewed artifact, the fit pass's exit decisions among them; the fit pass's
sheet, settled withdrawals and why the exit stands or is withheld, or that it did not run,
with no cause; and the accumulated dispositions and residual, standing source limits
included. Read [exit handover](references/exit-handover.md) before offering durable recording.

For PR scope, the exit also hands over the PR's reading, and the starting session, or the user
where none is separate, writes it into the PR: each beyond-the-ask commit with the defect it
repairs — written on the loop's own reading with the ground that admitted it, or on the user's
answer — apart from the beyond-the-ask work still open as decisions, and the delegated answers.
Dispositions, chain state and the state file's other contents stay out of the PR body.
