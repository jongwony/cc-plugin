---
name: review-loop
description: "Review-resolve loop over a change and its governing surfaces. Verifies each finding against the codebase and the base it is measured from, applies the repairs whose direction is settled, and re-reviews until a round adds none, handing what only the user can decide back as decisions."
skills:
  - aitesis:inquire
  - epharmoge:contextualize
---

# Review Loop

## Driving session

The loop runs in a session of its own, apart from the session that started it, which
reads the driving host's reference before starting it; that reference names how the session
is started. That session is the driving session. The
session that started it stands where the user stands: each
gate's question and the exit presentation go to it as a message, and the turn ends at a gate.
The driving session reads each reply whole against the accumulated context for whose answer
it carries — the user's words, or the starting session's judgment; where it is unclear whether a
reply carries the user's words for a gate or a decision that takes the user's own answer, that
gate or decision stays open. A person who drives the loop directly is addressed directly.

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

A host not listed supplies its own reference from its own surface, covering what a listed
reference covers, and that reference is read in its place. A source it does not cover is
unavailable under Phase 0 rule 1, and a writer route it does not name is the Lean block's
`Delegation.none`. With no driving session named, the loop runs where it was started and is
addressed directly; with no split-consult context named, the consult is unavailable and is
recorded as residual.

## Source Interface

```
(diff pointer, design intent) → { findings[], verdict, exercised, direction? }
finding   : [critical | high | medium | low | suggestion] file:line — description
verdict   : approve | needs-attention
exercised : axes judged; axes not reached and what stopped each
direction : optional shared-cause hypothesis with its falsifier
```

Every source able to report reach owes `exercised`, including on approval. Ask
explicitly whether the whole changed artifact's contract closes: declared values
have producers, branches have supplied inputs, and obligations reach their consumers.
Ask as well whether that contract still closes once merging puts the change into a
running system: work already in flight under the old definition, the order its parts
roll out in, and state the running system holds that the diff does not show. A source
names in `exercised`, as not reached, each fact this rests on that it could not
establish — whether merging deploys the change, or running state it could not read.
Ask equally what the artifact carries that its remaining text already recovers: which
obligation fails on a clause's deletion, and which two places state one thing and would
have to be kept in step. Distinguish source analysis from executed checks.
Request `direction` after findings on a non-approval; no single mechanism is a
valid answer. A mechanism lacking a falsifier does not fill this slot. The loop
supplies neither reach nor a source direction by inference.

## Loop

```lean
/-!
How to read this block. It is core Lean 4 and elaborates as written, and you are the model it is
written for: you read it, and by inference over the context you settle each element it leaves
open. Every `axiom` is one of those judgments — a black box to the contract, yours to make from
the material in front of you; its doc comment says what you judge there, and nothing in this
block decides it for you. Every `def`, `inductive`, and `structure` is fixed by the contract.
The block reads the sources that `entry` and the user's turns establish, and fixes how a
surviving finding is handled and who may answer its decision, what the per-PR state file keeps
across invocations, which sites an apply pass writes, which writer route it takes, which phase each round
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
  /-- a gate: the invokable sources with their actual coverage, cost and reporting limits and no
      default; or why a designated source is unavailable, with making it available, an available
      alternative, or stopping — the designation retained until that is settled -/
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

/-- **Your reading**: the sources in force — those `entry` settled (`Entry.use`'s, or the one
    `Entry.relay` names, or an answer the gate admits to `Entry.ask`), as a later answer the gate
    admits has replaced them: a switch offered when a call ended without a usable review, or a correction of
    the designation. Continuing a round without a failed source's review leaves that source in
    force. `none` while no designation exists: `entry` gave `Entry.missing`, or at the initial
    selection no answer to `Entry.ask` has yet named a source. An established designation stays
    in force until an answer the gate admits changes it, a sources gate raised later included. -/
axiom inForce : Session → Option Sources

/-! ── FINDINGS ── -/

/-- **Your judgment**, from verifying the finding against the current artifact: the artifact
    refutes it. A refuted finding is dropped with its cited basis and takes no provenance. -/
axiom Refuted : Session → Finding → Prop

/-- Where a surviving finding's issue stood at the captured base. -/
inductive Provenance
  /-- the issue already held -/
  | preExisting
  /-- absent at base; the change alone supplies the defect -/
  | introduced
  /-- absent at base, but an independent condition is jointly necessary -/
  | indeterminate
  /-- absent at the PR head captured before the first loop repair, and supplied by a loop repair
      that promised an invariant this finding shows broken; Phase 2 names that repair's commit,
      the invariant and the counterexample -/
  | loopIntroduced

/-- **Your reading** of the captured base for a surviving finding, following moves and renames. -/
axiom provenance : Session → Finding → Provenance

/-- The side a finding takes when scope is decided. -/
inductive Side | ofChange | preExisting

def Provenance.side : Provenance → Side
  | .introduced     => .ofChange
  | .preExisting    => .preExisting
  | .indeterminate  => .preExisting
  | .loopIntroduced => .ofChange

/-! ── CHAINS AND THE STATE FILE ── -/

/-- A chain, as the per-PR state file keeps it: one invariant a loop repair promised, and the
    loop-introduced defects descending from it. -/
structure Chain where
  /-- the loop-introduced defects verified on it, counted across rounds and invocations -/
  links    : Nat
  /-- its one delegated answer is used -/
  answered : Bool

/-- The part of the per-PR state file this block reads: each chain by its key. -/
structure Store where
  chains : String → Option Chain

/-- What the driving session writes to the state file. -/
inductive Event
  /-- a loop-introduced finding Phase 3's reading kept, written to chain `k` as a link -/
  | link (k : String)
  /-- the starting session answered chain `k`'s second-link decision under delegation -/
  | answer (k : String)

def Store.set (st : Store) (k : String) (c : Chain) : Store :=
  { st with chains := fun k' => if k' = k then some c else st.chains k' }

/-- Each write. A delegated answer is taken once per chain, and only on a second link or later. -/
def Store.step (st : Store) : Event → Store
  | .link k =>
    match st.chains k with
    | some c => st.set k { c with links := c.links + 1 }
    | none   => st.set k ⟨1, false⟩
  | .answer k =>
    match st.chains k with
    | some c => if !c.answered ∧ 2 ≤ c.links then st.set k { c with answered := true } else st
    | none   => st

/-- A store with no chain. -/
def Store.empty : Store := ⟨fun _ => none⟩

/-- **Your reading**: the writes the per-PR state file records, in order; none in working-tree
    scope, which keeps no file. -/
axiom written : Session → List Event

/-- The state file as its writes leave it. -/
noncomputable def store (s : Session) : Store := (written s).foldl Store.step Store.empty

/-- Where a finding stands on the chain it is a link of. -/
inductive Stage
  /-- its first link -/
  | first
  /-- its second link or later, the chain's decision unanswered -/
  | second
  /-- the chain's decision is answered and this finding lies within the answered direction — the
      answered finding itself, or a link the direction takes in — the answer's repair not yet
      landed -/
  | answered
  /-- the chain's decision is answered, and this link needs a direction other than the answer's -/
  | departs
  /-- verification showed the chain's invariant violated after an answer's repair landed -/
  | spent

/-- **Your reading**: the stage of the chain this surviving finding is a link of, read with the
    store's record of the chain's links and delegated answer in hand, and with the state file's
    record of its answers and whether it is spent; a finding that shows a chain's invariant
    violated after an answer's repair landed reads `spent` even where it adds no link; `none` where
    the finding is no chain's link, and always in working-tree scope. Which chain a finding belongs to is matched by the invariant it
    serves, by the recurrence rule's identity, and only a `loopIntroduced` finding adds a link. A
    chain is one invariant and its descendants: an invariant a repair on the chain promised in
    place of the chain's own — its first link's re-derivation among them — is the same chain's. -/
axiom stage : Session → Finding → Option Stage

/-- The stages whose finding is a decision until an answer settles it. -/
def Stage.decided : Option Stage → Bool
  | some .second  => true
  | some .departs => true
  | some .spent   => true
  | _             => false

/-- How a finding ends: a verified repair, a drop with its cited basis, or carried with its
    reason — a successor handover or declared residual. -/
inductive Disposition | applied | dropped | carried

/-- **Your reading**: the disposition a citable ground already settles for this finding — the
    user's prior direction, the PR's purpose, a governing rule the Phase 0 harvest found,
    citable precedent, or an answer `answerer` admits to the finding's decision; the user's batch answer settles beyond-the-ask work outside
    the batch that does not block the merge as `carried` — or `none`. A finding whose `stage` is `second`, `departs` or
    `spent` is settled only by such an answer. A ground that
    settles `applied` settles that the finding is repaired; it settles the repair's shape and its
    scope only where it says so, and `classOf` and `Licensed` read what it leaves. -/
axiom settled : Session → Finding → Option Disposition

/-- **Your judgment**: the finding's repair rests on a value only the user holds, and no answer of
    the user's has settled it. -/
axiom UserHeld : Session → Finding → Prop

inductive Class
  /-- Extension: a verified bug with a self-evident localized fix, or another deterministic edit
      whose plausible shapes do not materially diverge -/
  | mechanical
  /-- Constitution: materially different repair trajectories (withholding a whole carrier, where
      another repair keeps part of what it delivers, is one), unresolved design trade-offs,
      unentrusted scope decisions, or a repair whose Mechanical diagnosis a recurrence after
      its diagnosed rewrite has discredited; different shapes within a direction an answer or
      another ground settled are not such trajectories -/
  | judgment

/-- **Your judgment** of a surviving finding that is to be repaired or whose disposition nothing
    cited settles: whether a repair choice is still live once what `settled` gives is taken as
    fixed. -/
axiom classOf : Session → Finding → Class

/-- **Your judgment**: a citable scope license — the user's direction, the purpose, a mandated
    sweep, settled precedent, or, in PR scope where the loop-start `/inquire` found it, the user's
    design delegation for a repair in its own commit — takes the repair of this pre-existing-side
    defect into this unit. -/
axiom Licensed : Session → Finding → Prop

/-- **Your judgment**: in PR scope, Phase 4 step 2 found an epistemic risk in this finding's
    repair that no answer of the user's has settled. It does not hold in working-tree scope, where
    such a risk is a gate. -/
axiom RiskOpen : Session → Finding → Prop

/-- **Your reading**: in PR scope, this finding is beyond-the-ask work that does not block the
    merge, while only beyond-the-ask work is left, its batch not yet answered by the user. It does
    not hold in working-tree scope. -/
axiom BatchCandidate : Session → Finding → Prop

/-- What Phase 3 does with one surviving finding. -/
inductive Handling
  /-- relayed with its basis, recording side effects; no question -/
  | relay (d : Disposition)
  /-- applied and reported with its basis — the cited ground where one settled it — without a
      decision -/
  | apply
  /-- a decision, recorded with its consequence and whether it blocks the merge, and left open
      and unrepaired — not yet a disposition; no further repair is written and one already landed
      stays as it is; the loop neither picks a side nor repeats the fix, and goes on with what is
      settled. The answer `answerer` admits, a scope answer included, sets the disposition
      recorded. -/
  | decide

open Classical in
/-- A settled drop or carry is relayed. A batch candidate is decided whatever else settled it.
    A chain's second link, a link departing from its chain's answer, and a spent chain's finding
    are decided until an answer settles them. An open risk and a repair resting on a value only
    the user holds are decided. Every
    other finding — one an answer settled, a link within its chain's answered direction among
    them — is repaired or decided on what is still live in it and on whether its side is in scope,
    whether or not a ground settled that it is repaired. -/
noncomputable def handling (s : Session) (f : Finding) : Handling :=
  match settled s f with
  | some .dropped => .relay .dropped
  | some .carried => .relay .carried
  | sd =>
    if BatchCandidate s f then .decide
    else if sd ≠ some .applied ∧ Stage.decided (stage s f) = true then .decide
    else if RiskOpen s f ∨ UserHeld s f then .decide
    else
      match classOf s f, (provenance s f).side with
      | .judgment, _              => .decide
      | .mechanical, .ofChange    => .apply
      | .mechanical, .preExisting => if Licensed s f then .apply else .decide

/-- Who may answer a decision. -/
inductive Answerer
  /-- the user's own words -/
  | user
  /-- the user, or the starting session under the user's delegation -/
  | delegable

/-- **Your reading**: in PR scope, with a starting session separate from the driving session, the
    loop-start `/inquire` found the user's delegation — in their own rules or the starting
    session's brief — reaching this finding's decision; never in working-tree scope, and never
    where no separate starting session exists. -/
axiom Delegated : Session → Finding → Prop

open Classical in
/-- A repair resting on a value only the user holds, an open Phase 4 step 2 risk, a finding at
    the `departs` or `spent` stage, a batch candidate, and any decision no delegation reaches take
    the user's own answer; every other decision may be answered under delegation. -/
noncomputable def answerer (s : Session) (f : Finding) : Answerer :=
  if UserHeld s f ∨ RiskOpen s f ∨ stage s f = some .departs ∨ stage s f = some .spent ∨
    BatchCandidate s f ∨ ¬ Delegated s f then .user else .delegable

/-! ── APPLY SITES ── -/

/-- A site an apply pass enumerated, with the open decisions its repair depends on, each named by
    the record it has on the trace and, for PR scope, in the state file. -/
structure Site where
  dependsOn : List String

/-- A site is written in this pass exactly when none of the decisions it depends on is open; an
    open decision holds only its own sites. -/
def Site.writable (openDecisions : List String) (x : Site) : Bool :=
  x.dependsOn.all (fun d => !openDecisions.contains d)

/-! ── APPLY PASS ── -/

/-- The most the host offers for an apply pass: a full-context fork where it offers one, otherwise
    a fresh-context delegate, otherwise none. -/
inductive Delegation | fullContextFork | freshContextDelegate | none

/-- The writer route. `fork`: one full-context fork per apply pass, resumed only within that
    pass. `brief`: a fresh-context delegate, handed the enumerated predicate and screened sites,
    and for a chain link the chain's history, in a self-contained brief.
    `inline`: the driving session writes. -/
inductive Route | fork | brief | inline

/-- `parentHeld`: the pass holds an action the driving session keeps for risk. -/
def route (d : Delegation) (parentHeld : Bool) : Route :=
  if parentHeld then .inline else
    match d with
    | .fullContextFork      => .fork
    | .freshContextDelegate => .brief
    | .none                 => .inline

inductive Actor | drivingSession | delegate

/-- Who scans the planned change points and enumerates the predicate's sites in Phase 4. -/
def scanHolder : Route → Actor
  | .fork => .delegate
  | _     => .drivingSession

/-- Who checks the written sites in Phase 4. -/
def writer : Route → Actor
  | .inline => .drivingSession
  | _       => .delegate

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

/-- A round as the trace records it. `sources`: those in force when it ran. `returned`: the
    sources whose call gave a usable return, in Phase 1's sense. The frozen set is the verified
    mechanical repairs (`handling` gives `Handling.apply`) from Claude's first review, fixed then;
    no later finding joins it. A frozen repair is discharged when an A round's full Claude review
    (`Full`) of a head carrying it no longer returns its defect. -/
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
    in dispute, or a consequential risk that a second reviewer should challenge before the first
    edit. Where it holds, the invocation goes to B before any A write. -/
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

/-- **Your reading**: the latest round, on the current reviewed artifact, left no repair that is
    settled and writable now unwritten, whether `handling` gave it `Handling.apply` or an answer
    `answerer` admits settled it. A repair whose shape is still open, or whose sites wait on an open
    decision (`Site.writable` false), is not writable now and stays with that decision. -/
axiom NoSettledRepair : Session → Prop

/-- **Your reading**: every surfaced finding is dispositioned or left open as a decision
    (`Handling.decide`). -/
axiom AllHandled : Session → Prop

/-- What every end the loop reaches on its own shares, on the current reviewed artifact: no
    recurrence awaits diagnosis, no edit has landed since the latest review, the goal reading is
    on the trace, and no settled repair is left to write. -/
def Ended (s : Session) : Prop :=
  ¬ RecurrencePending s ∧ ¬ EditedSinceReview s ∧ GoalRead s ∧ NoSettledRepair s

/-- Convergence holds only of the current reviewed artifact, and only through the reviews
    `Reviewed` reads, each of them clear; before any designation exists there is nothing to
    converge on. -/
def Converged (s : Session) : Prop :=
  match inForce s with
  | none   => False
  | some d => Ended s ∧ AllDispositioned s ∧ Reviewed s d ∧ ∀ x ∈ d.toList, Clear s x

/-- The loop has done what review can settle: a completed round on the current reviewed artifact,
    with the reviews `Reviewed` reads, added no further settled repair. What is left is the
    user's to decide; every source converging is not required. -/
def Settled (s : Session) : Prop :=
  match inForce s with
  | none   => False
  | some d => Ended s ∧ AllHandled s ∧ Reviewed s d

/-! ── EXIT ── -/

/-- One item the exit's fit pass hands back, as the exit reads it. None is a finding of any round.
    The driving session reads the pass's sheet into these items: what it hands back as the user's,
    and a write it would make but may not, returned through its `reach`, are each a `decision`; a
    settled discard is `discarded`; an in-loop repair left unwritten is `premiseFalse`, never a
    decision. A mismatch the pass settles as another owner's goes to the exit's residual with its
    owner; a flag withdrawn because the result fits, a mismatch kept as it is, and what fits are no
    item; a write the pass made is the guard's to catch. -/
inductive FitItem
  /-- an exit decision, with its consequence and whether it blocks the merge -/
  | decision (blocksMerge : Bool)
  /-- a settled discard (the pass's `discard`), carried out as a recorded withdrawal: the result is
      no longer relied on. `relied`: the qualifying reading rested on the withdrawn result. -/
  | discarded (relied : Bool)
  /-- a premise of the exit shown false — a source reviewed the wrong range, say, or an in-loop
      repair left unwritten: one the loop's own `handling` or an answer `answerer` admits settled,
      writable now.
      Every other adaptation the pass's evidence settles is a `decision`. -/
  | premiseFalse

/-- A snapshot the fit pass's guard compares: the head SHA, for PR scope the PR's remote head too,
    and the content of the checkout's staged, unstaged and untracked files. -/
abbrev Snapshot := String

/-- The exit's fit pass as it stands. Every pass that began carries `before`, `after`: the snapshot
    captured before it and read again once it returned, stopped or was interrupted. -/
inductive Fit
  /-- it never began: no round has reviewed an artifact yet (an exit at `Entry.missing` or at the
      first sources gate included), an immediate stop, or an outside interruption before the pass
      began -/
  | notRun
  /-- it ran at the loop's own end -/
  | ran (before after : Snapshot) (items : List FitItem)
  /-- it ran at a stop the user made that leaves room for it, to report only: its sheet goes into
      the report, the exit stays `notConverged`, and the loop does not go on -/
  | atStop (before after : Snapshot) (items : List FitItem)
  /-- it began and was interrupted before it returned its sheet -/
  | interrupted (before after : Snapshot)

/-- **Your reading**: the fit pass run at this exit, on the artifact the latest round reviewed. -/
axiom fit : Session → Fit

/-- This item withholds a qualifying exit. -/
def FitItem.withholds : FitItem → Bool
  | .decision _   => false
  | .discarded r  => r
  | .premiseFalse => true

/-- The fit pass lets the exit stand: it ran at the loop's own end, the snapshot compares equal
    before and after it, and nothing it handed back withholds the exit. -/
def Fit.clean : Fit → Bool
  | .notRun        => false
  | .ran b a items => b == a && !(items.any FitItem.withholds)
  | .atStop ..     => false
  | .interrupted .. => false

/-- The snapshot changed under a pass that began. -/
def Fit.changed : Fit → Bool
  | .notRun            => false
  | .ran b a _         => b != a
  | .atStop b a _      => b != a
  | .interrupted b a   => b != a

/-- What a pass that began handed back; nothing where none returned. -/
def Fit.items : Fit → List FitItem
  | .ran _ _ items    => items
  | .atStop _ _ items => items
  | _                 => []

/-- The merge-blocking flags of the exit decisions the snapshot and the sheet's `decision` items
    yield: one that blocks the merge for a snapshot change under a pass that began, and each
    `decision` item's flag. A premise shown false and a discard the exit rested on go out as the fit
    section says. -/
def Fit.exitDecisions (f : Fit) : List Bool :=
  (if f.changed then [true] else []) ++
    f.items.filterMap fun
      | .decision m => some m
      | _           => none

inductive Exit
  /-- every source clear; the fit pass's exit decisions, merge-blocking ones included, still go to
      the user -/
  | converged
  /-- not convergence: the loop ends with its decisions handed to the user -/
  | settled
  /-- reported as non-convergence, with the latest reviewed artifact, later edits, unfinished
      repairs, residuals, and retained decisions -/
  | notConverged

open Classical in
/-- How any exit is reported: the user's, a stop, or Phase 5's. A qualifying exit needs the fit
    pass to have run clean; the pass never raises the reading the rounds give. An exit before any
    designation exists, at `Entry.missing` or at the first sources gate, is reported as
    `Exit.notConverged`. -/
noncomputable def exitAs (s : Session) : Exit :=
  if (fit s).clean then
    if Converged s then .converged else if Settled s then .settled else .notConverged
  else .notConverged

end ReviewLoop
```

## Rules

The phases run in order. A gate presents its question and ends the turn: silence settles
nothing, what waits on the gate does not proceed, and the user's answer resumes the work
where it held. A decision (`Handling.decide`) is not a gate: it is recorded, the round goes
on with what is settled, and the exit hands it over; an answer that arrives earlier, the
user's own included, is carried out on the next apply pass that may write it.

`answerer` names who may answer a decision. Where it gives `Answerer.delegable`, the starting
session may answer under the user's delegation, as far as the loop-start `/inquire` found that
delegation to reach in the user's own rules and the starting session's brief (`Delegated`, PR
scope only); where it gives
`Answerer.user`, only the user's own words settle it, and
the repairs that do not depend on it go on meanwhile. A person driving the loop directly answers
as the user. When the loop
records a decision `answerer` makes delegable, the driving session sends it to the starting
session as a message and goes on without a gate. An
answer is recorded when it is given, with who answered — the user's words, or the starting session's
judgment — the ground it cites and the alternatives it set aside; the commits that carry it out
are attached when they land, and an answer that carries an item may have none.

### Chains and the state file

This section and §Scope beyond the ask apply in PR scope only. A working-tree invocation runs
without chains or a state file, and its trace says so once; Phase 4 step 3's
working-tree clause guards its repairs, and a pre-existing-side finding there takes `classOf` and
`Licensed` as in any other scope.

A chain is one invariant a loop repair promised and the `loopIntroduced` defects descending from
it; only a `loopIntroduced` finding adds a link, and a defect is counted once. A chain's links,
answer and spend are written under its root invariant's key, a descendant invariant's among them.
`stage` reads where
a finding stands on its chain. A first link is repaired by the ordinary `handling`, through Phase
4 step 3. A second link is the root-or-local decision: remove the first addition with the
machinery grown around it, or add the next case; it carries its merge consequence
as Phase 3 reads it. The starting session may answer that decision
once per chain (`Event.answer`). Once a chain's decision is answered, by the starting session or
the user, the answer settles a finding within the answered direction — the answered finding
itself, or a link the direction takes in before the answer's repair lands — and it is repaired
within that direction; a link that needs
another direction is a decision for the user's own answer. Once verification shows the chain's
invariant violated, still or again, after an answer's repair has landed, the chain is spent: no
further delegated answer reaches it, and its findings go to the exit's decisions for the user's own
answer, flagged merge-blocking where they block the merge. The user's own answer on a spent chain
is carried out like any answer of theirs.

For PR scope, the driving session keeps the per-PR state file the host reference names, with the
round trace beside it. It holds the captured base and the PR head before the first loop repair;
the landing and the current head; the sources and the scope; each admitted beyond-the-ask
repair's scope and commit, ride-alongs included; each chain by the invariant it serves, with its
links, its answers and whether it is spent; the user's decisions in their own words and the
delegated answers with their provenance; the open decisions and outstanding repairs; and a pointer
to each finding's evidence and provenance. A later invocation reads the file through Phase 0's
`/inquire` harvest. The starting
session's answer to a chain's second-link decision, whatever its disposition, and the user's batch
are written to the file atomically when given, and before any writer that acts on them is
dispatched; a batch answered between invocations is written by the next invocation's driving
session, as its `/inquire` harvest finds it.

### Scope beyond the ask

A pre-existing-side repair `Licensed` admits under the user's design delegation, and a defect a
beyond-the-ask repair supplies, are beyond-the-ask work; every beyond-the-ask repair,
a fix for such a defect included, lands in its own commit; a pre-existing defect the user's
direction, the PR's purpose or a mandated sweep admits is in the ask. Beyond-the-ask repairs
may ride along while in-scope work is still landing. Once only beyond-the-ask work would keep the PR
open, the loop writes none of it that does not block the merge: those
candidates are decisions for the user (`BatchCandidate`). The user's answer picks the batch, by
default between invocations; an answer given while the loop runs is carried out in it, and an
invocation that starts with an answered batch has its goal reading add each selected item as a
finding the answer settles. Once the
batch is answered, `settled` reads that answer as carrying the beyond-the-ask work outside it
that does not block the merge, verified, to successor work. Merge-blocking beyond-the-ask work keeps ordinary handling.

### Phase A and Phase B

A round's phase is its kind, and every round runs Phases 1–5; `upcoming` gives the next
round's phase and `schedule` the sources it reviews with. An invocation whose sources in force
are not `staged` runs Phase B rounds as before. Neither phase has a round cap.

Phase A works down the frozen set `Round` describes; the frozen set decides only how long A
runs. An A round handles every finding it verifies as a B round does, and its apply pass writes
every repair settled in the round, frozen or not.

### Phase 0 — Set the invocation and its ground

1. Settle the sources as `entry` has it.
2. Resolve explicit or current-branch PR scope; otherwise use the working tree.
   Capture the resolved diff base SHA and changed-file list. For working-tree scope,
   include staged, unstaged, and recursively enumerated untracked paths, and retain
   the captured `HEAD` as base even after loop commits. No changes means ask what to
   review and stop. For a PR, read [PR scope](references/pr-scope.md) **before the
   first review** for checkout and base preparation, and again before repairs for landing.
   For a PR, rule 4's harvest reads its state file and the round trace beside it as the
   record of earlier invocations. This invocation's own designation, captured base and
   landing govern, and its rounds start afresh; `loopIntroduced` reads the PR head before the
   first loop repair as the state file records it.
3. For PR repairs, relay an already-settled `head` or `stacked` landing, including a
   stated standing practice. State the reading and its basis. When unsettled, proceed
   with read-only review and finding disposition; ask before the first repair.
   Silence at that gate stops repairs. Hold the settled landing for this invocation
   while keeping the captured review base. An invocation ending without repairs
   needs no landing choice.
   A correction before repairs are committed replaces a misread designation; after
   commits, show what landed where and stop for recovery direction. A deliberately
   different settled landing belongs to a new invocation.
4. Invoke `/inquire` — the skill call itself — once, at the loop's start, on the change
   and the intent that governs it; its collection is this harvest. A question it hands
   back as the user's goes to the exit's open decisions with its consequence and
   merge-blocking flag; what it could not reach goes to the exit's residual.
   Harvest intent for the changed surface: applicable rules, project-guide rationale,
   adjacent design comments, and relevant context already at hand. Resolve the project's
   goal and authority order from its own declarations; report what the search did not
   find. Convey repository material as
   pointers. Convey loop-constituted design decisions as content with their constitutive
   basis, keeping the user's words where they establish direction; a recorded answer, the
   user's own or a delegated one, enters only as the direction it settles, marked with who
   gave it and never with its disposition, and an answer that drops or carries one finding
   does not enter.
   Only decisions
   holding independently of current code state enter this design-decision ledger; a
   revised decision supersedes its predecessor, with the retirement on the trace.
   Where the sources in force are `staged`, read `challenge`.
5. **Preserve reviewer independence.** Convey design intent, allowing the reviewer to
   challenge defects that intent causes. Keep fix-status claims, dispositions,
   do-not-reflag instructions, shared-cause hypotheses, Phase 3 split-consult
   answers, chain state, counts and the state file's contents, beyond what rule 4 lets enter,
   out of reviewer context
   and out of surfaces harvested into it. Calibrate
   source severity by actual consequence against the mission: silent wrong results are
   critical, broken runtime behavior high, edge-condition failures medium, and
   consistency-only discrepancies low/suggestion; a convention-explained wording
   preference is not a defect.
6. Announce once that the user may end the loop at any time, receiving the trace and an
   optional offer to record what outlives it.

### Phase 1 — Obtain the round's reviews

Use the selected host route and source adapter with the captured pointer and current
intent bundle. The sources the round schedules (`Round.scheduled`) review that same pointer
in parallel, each in its own context, except where the host reference orders a source; the
round's findings are their union, each keeping its source.

Use each source's first review call to confirm its command and contract
through startup, any skill expansion, and returned output. When execution contradicts
the expected contract, diagnose that mismatch; unresolved source or scope mismatches
contribute no verdict and follow the incomplete-call rule.

Review is read-only. Where the host reference says a source's runtime cannot hold a
review read-only, that reference names the check that a call wrote nothing, the capture it
can restore from, and how that source is ordered beside the others. A call the check
catches ends without a usable review, and its presentation shows the change and asks
whether to restore within the incomplete-call question, as one question settled before any
further review call, Phase 2 verification, or apply pass.

A call ending without a usable review contributes no verdict and satisfies neither
`Converged` nor `Settled`. Show what returned and ask whether to continue this round without that
source's review, switch source, or stop. A failure that persists makes the source
unavailable under Phase 0 rule 1, where its designation is settled. An extraction
failure calls for inspecting raw output; it does not prove source failure. A capable
source omitting reach leaves the missing report visible as residual.

### Phase 2 — Verify and attribute

A return that matches an earlier disposition by claim and failure scenario, where no fix
was visible and no constituted decision conveyed since, keeps that disposition and is
relayed with a pointer to its earlier evidence once the driving session confirms that
the basis it cites — the callers, rules and decisions it rests on — still holds on the
current artifact. Every other finding — one whose basis has moved, one bringing a new
counterexample or a changed dependency, and every new one, however plain it looks — is
verified against the current artifact before acting. `Refuted` is read from that
verification, a finding whose failure an existing rule already prevents among the refuted, that
rule its cited basis; each survivor then takes its `provenance`.

A survivor absent at the PR head captured before the first loop repair, which a loop repair
supplies by breaking the invariant that repair promised, is `loopIntroduced`: name the repair's
commit, the invariant and the counterexample, and, once Phase 3's reading of whether the
finding is needed keeps it, write the link to its chain before `handling`; a defect verified
again is the same link. This catches insertions and cross-file regressions as
well as edits. An independent defect on loop-written text takes the provenance the base gives it,
pre-existing where it already held at the captured base, and ordinary handling at any severity.
A finding that shows a chain's invariant violated after an answer's repair has landed spends the
chain, recorded at the moment a link would be. A recorded revision is read wherever its object is
still readable, against the recorded landing head under `stacked`; where it is not,
`loopIntroduced` is unavailable for the finding, its provenance is read against the captured
base, and the loss is residual on the trace and at the exit.

### Phase 3 — Read the cause and settle disposition

Once per round, examine the artifact against the project's stated goal, even when
the source found nothing. Name the goal and consequence behind any additional finding,
verify it through Phase 2, and include it in classification. Record an empty goal
reading too; omit this pass only where no declared goal was found.

Where `SplitConsult` holds of this round, consult across that split before reading the set: ask
the source still holding findings what in the artifact would turn its verdict to
approve, and give those findings to the converged source to adjudicate, withholding the
loop's dispositions from both. A consult is not a review. Its answers are material that
Phase 2 and this reading weigh, never a verdict or a vote for either side. A finding that
survives the consult goes to `handling` like any other; where the consult and verification
leave its repair direction open, it reads as `judgment` there and becomes a decision, not a
side the loop picks.

Read the verified set for a shared mechanism, competing explanations, unexplained
findings, and a falsifier. A source direction is one candidate, reconsidered after
verification; agreement with the loop's reading is not independent corroboration.
Materially different root and local repairs are a plan-level judgment even when each
isolated fix looks mechanical.

A shared-cause reading may direct repair only while its falsifier holds off. It neither
drops findings nor becomes constituted design intent. Recheck the falsifier when the
surviving set changes or a repair lands; retire a defeated reading and reclassify
unlanded work. Across rounds, compare new findings with prior fix predicates on the
trace: a previously matching site missed by a sweep calls for completing the
enumeration; an instance outside that predicate calls for reconsidering the abstraction.
A later-created or newly matching site does not falsify an earlier sweep.

Reopen only a genuinely live competing judgment. Packaging an identical mechanical fix
does not reopen disposition.

For conflicting governing surfaces, cite an applicable declared authority order or
settled direction to identify what governs. That settles direction, not repair shape
or execution permission. Where direction remains unsettled or its authority is
contested, record a decision showing both surfaces, their disagreement, and their
authority relation or its absence, put as an open-ended direction question; retain the
answerer's words, marked with who answered.

Where findings pull one clause or invariant in opposite directions and nothing
governing decides between them, the clause holds a judgment the governing surfaces
leave open: a decision showing both readings and any repair already landed in
one direction, not a repair either reading settles.

Each decision carries its consequence — who would act on the wrong answer, how soon,
and what could take it back — and whether it blocks the merge: it does where merging with
that wrong answer would carry it to the running service, its users, or the sessions that
load a changed rule or skill. A pre-existing defect blocks the merge only where this change
exposes or worsens it, and a broken loop addition left in the head blocks it.

Before `handling` classifies a surviving finding, read whether its repair is needed at all.
A finding whose ask a settled decision or the declared scope already places outside the
contract is dropped as `settled` reads it, citing that decision; one that shows only something
unstated grounds no repair and is dropped on that basis. A finding that is no chain's link and answers a
problem an earlier addition created, where a citable ground settles that the addition computed
what the contract leaves to judgment, is repaired by removing the addition with the machinery
grown around it, not by adding the next case — beyond-the-ask work admitted through `Licensed`,
in its own commit, where the addition is on the pre-existing side and no direction of the
user's asks for its removal, and a decision where `Licensed` does not admit it; where nothing
settles that, the choice between the two is the plan-level root-or-local judgment. A chain's link
follows §Chains. What survives grounds a repair through the consequence it verified: the least text that
resolves that consequence and loses no other obligation — an existing carrier before a new
one, a removal before an addition — and that reading is a recommendation, not the
disposition. Before classifying a repair that closes one path, read it across the paths
under the same cause: where it adds a case, conjunct or guard to a definition or a rule
so that a judgment holds on that path, and the same judgment must hold on every path
reaching the same end, the repair is that judgment placed once where every path passes,
with the cases standing in for it removed — or, its alternative, the declared input
domain or premises narrowed so the cause falls outside the contract. Unless a citable ground already settles
where that judgment goes, either way it is a plan-level Judgment item, not Mechanical.

**Recurrence:** identify the same defect by clause/invariant, not phrasing or line.
An initial uninformed return is absorbed by settled policy. Instance-specific
dismissals and deferrals never enter reviewer context. A return after a fix was visible
or a constituted decision conveyed requires diagnosis before the loop ends. A still-self-evident
incomplete repair stays Mechanical and is rewritten once in the next apply pass with
the recurrence history in its hand-off; a recurrence after that diagnosed rewrite
discredits the Mechanical diagnosis and becomes a decision, showing the repair already
landed and judging its consequence and merge-blocking flag with that repair in place, and
the loop does not repeat the fix. A contested design decision becomes a decision with the
recurrence history.
Recurrence history carries from Phase A into Phase B. Two sources naming one defect on one
artifact add evidence for it, not a failed repair.
End recurrence through repair or constituted direction, not reviewer suppression.

Read trajectory from recurrence, causes, and base provenance, not finding-count
trends. Separate introduced, loop-introduced (PR scope) or fix-induced (working-tree scope), and
pre-existing-side work when deciding
what this unit carries. A rising count changes neither the criterion nor source scope.

### Phase 4 — Apply and check the bundle

An apply pass runs where the settled dispositions leave a repair to write, except in a Phase A
round 1 where `challenge` holds, whose settled repairs are held for round 2 and go through its
Phases 2 and 3, with the B findings in hand, before its apply pass writes them; otherwise the
round goes to Phase 5.

For PR scope, follow [PR scope](references/pr-scope.md) before the first edit.

The driving session settles disposition and hands the apply pass to the writer `route`
names; the host reference (for Claude Code, [Claude Code](references/host-claude-code.md)
§ Writer fork) names the fork mechanism.

A writer returns to the driving session whenever it stops — at a judgment it cannot
settle, or at the end of the pass — carrying what Trace and Exit requires of the pass
so far, so the driving session records rather than re-derives it. An open decision holds
only the sites that depend on it (`Site.writable`); the pass writes every other site.

1. The scan holder scans planned change points, adjacent interactions, and repeated
   instances. Derive each fix's predicate from the violated invariant and verified
   cause. Trace relevant state through production, transfer, invalidation, and
   consumption, including transitions and interleavings; where a repair changes what
   reaches whom, the consumers are every recipient of that delivery, with its absence
   paths, not only the recipient the finding names. Enumerate the predicate's sites.
   State the observation that would falsify the repair and select bounded checks from
   it. Return a live judgment about consistency or evidence support to Phase 3 before
   its dependent repair. Semantically verify and risk-screen every site before writing
   it; a new unscreened site returns for screening. Sweep matching sites in this apply
   pass within the settled scope, reporting expansion.
2. Risk is separate from Mechanical/Judgment classification. Route substrate actions
   to host permissions. In PR scope, an unsettled epistemic risk in a repair (`RiskOpen`) is a
   decision on applying, deferring or dropping it, for the user's own answer, and that repair
   waits unwritten; in working-tree scope, it goes to the user for apply, defer, or drop as a
   gate. A defer or drop answer blocks the edit if it is not yet written.
3. In PR scope, a chain's first link is repaired by re-deriving the clause once from the
   original obligation the chain's invariant serves, with the chain's history in the writer's
   hand, rather than by patching the link alone. In working-tree scope, repeated fix-induced
   follow-ups across consecutive rounds move judgment, not writing: the next apply pass returns
   its enumerated predicate and sites to Phase 3 before writing. Phase 3 reads whether those
   repairs have become a chain in which each answers a problem the previous addition created
   rather than the original finding's subject. Such a chain suggests the first addition
   computed what the contract leaves to judgment; removing that surrogate with the machinery
   grown around it, against adding the next case, is the plan-level root-or-local judgment.
   Return to autonomous apply after a review without that pattern.
4. Read every written and swept site against its disposition and exercise the repaired
   invariant through the transitions, orderings and recipients identified by the scan,
   absence paths included; a check offered as a guard shows that it rejects the failure
   it names. Repair a known discrepancy within the settled disposition and re-check the
   affected bundle before hand-forward; a live judgment returns to Phase 3. A check that
   shows an answered chain's invariant violated before the answer's repair lands is a violation
   the repair takes in within the answered direction, or, where it needs another direction,
   a live judgment returned to Phase 3. What a pass that returns early leaves uncommitted,
   `EditedSinceReview` and the exit's `/contextualize`, which reads the checkout, find. Record unavailable checks
   with their reason and consequence for confidence.
5. After the checks, including explicit unavailable-check limits, the writer commits to
   the settled landing for PR scope and pushes where that landing has a remote, then
   returns.
6. After a judgment returned to Phase 3 is settled, resume the pending step in the
   same apply pass with that answer. Where Phase 3 records it as a decision instead, its
   dependent repair is carried unrepaired with it, and the pending step resumes on the
   sites `Site.writable` admits.

### Phase 5 — Re-review and stop on evidence

When the processed round has not reached an end below, a settled repair the round handles
still unwritten goes to Phase 4 first, where Phase 4 runs an apply pass; then refresh changed files and
design intent and obtain a **full** re-review from each source the next round schedules,
including after dispositions that landed no edit. For PR scope, use the re-review pointer supplied
by [PR scope](references/pr-scope.md), or the reviewed pointer where the head has not moved since the review. Where the ledger convention puts a repair's
derivation in its commit message, that message is a fix-status claim under Phase 0 rule
5: point the re-review at the ledger through the pre-repair range only, and state that
the repair commits are judged from their content in the diff as part of the whole range.

These reviews are the next round's: Phase 1's rules for parallel sources and failed
calls apply to them, and their findings and direction go straight to Phase 2. Where
`Converged` or `Settled` holds, the exit's fit pass runs before the exit is reported, and
the loop ends as [that section](#the-exits-fit-pass) says. The loop
never merges; the session that started it reads the exit's merge-blocking decisions before
it does.

Unreached axes, missing reach reports, and open deferrals remain residual; they do not themselves force another round and are
never reported as clearance.

An external interruption supplies no convergence evidence.

### The exit's fit pass

Where `Converged` or `Settled` holds, the driving session invokes `/contextualize` — the
skill call itself — once, at the exit, on the artifact the latest round
reviewed, against the design-decision ledger and touched-surface conventions, before the
exit is reported. A stop the user makes runs the pass to report only, where the stop
leaves room for it (`Fit.atStop`): the report carries its sheet, the exit stays
`notConverged`, and the loop does not go on. Where no round has reviewed an artifact yet,
or at an immediate stop or an outside interruption before the pass begins, the pass does
not run (`Fit.notRun`); a pass that began and did not return its sheet is interrupted
(`Fit.interrupted`).

Every pass runs under one boundary and one guard. The call states that nothing outside
the conversation is within what this run may write — the reviewed artifact, its checkout
and the PR included. Capture a snapshot before the call (`Snapshot`) and read it again
once the pass returns, stops or is interrupted; every pass that began compares the two,
and a change under it is an exit decision that blocks the merge (`Fit.exitDecisions`).
What the pass returns goes into `FitItem` as its doc says: an exit decision takes the
user's own answer, since what surfaces just before the exit lies outside the loop and its
delegation, and one that blocks the merge joins the exit's merge-blocking decisions, a
`Converged` exit included; a
settled discard is reported as a settled withdrawal; the places its reach names as not
reached go to the exit's residual.

Where `Fit.clean` holds, the exit goes out as `exitAs` reads it. Where a pass at the
loop's own end (`Fit.ran`) withholds it, the invocation ends: the exit goes out
`notConverged` with the sheet, and a premise shown false or a discard the exit rested on
is an exit decision with its consequence, the discard blocking the merge. At a stop
(`Fit.atStop`) or an interruption (`Fit.interrupted`), the exit goes out `notConverged`
with the sheet where one returned. Where the pass did not run (`Fit.notRun`), the exit
goes out `notConverged` and reports that it did not run, with no cause. Re-running,
reverting or re-reviewing is a later invocation's, on the user's answer.

## Trace and Exit

Present each round's trace and continue without a gate:

```
Round k — Phase A | B — host / sources in force / scheduled sources → usable returns / route — reviewed base → head or working-tree state — verdict
Challenge: `challenge` readings and their basis (round 1, where the sources in force are staged)
Frozen: outstanding at the previous A round → this round (none before round 1) — next round Phase A (confirmation | shrinking) | Phase B (discharged | stalled | recurred | other judgment | challenge | sources changed) (Phase A rounds only)
Exercised: source-reported reach and gaps (omit for a standing no-channel source)
Call: observed settings or diagnostics, when present
Goal: loop's goal reading and its findings, including none (omit if no declared goal)
Roots: Phase 3 shared-cause reading — each shared cause with the findings it explains, or none; any split consult with its question and answer
Relay: autonomously dispositioned findings → applied | dropped: basis | carried: reason; in a Phase A round 1 where `challenge` holds, its settled repairs marked held for round 2
Decisions: findings recorded as decisions → consequence, blocks the merge or not, `answerer`; answered → who answered, applied | dropped: basis | carried: reason; on this invocation's first round, also the questions Phase 0's `/inquire` handed back as the user's
Chains: chains a link was written to this round → links, delegated answer, spent or not (PR scope)
Apply: writer route (fork | brief | inline) → commits or new head, or tree state (omit if no pass ran)
Landing: repair destination (PR only)
Fit: the exit's fit pass where one ran — its sheet, snapshot before → after, clean or withheld and why
```

Each verified finding carries base provenance; an applied fix also carries its predicate
and sweep side effects, and, where the ground that settled it left the shape open, the shape
chosen and the alternative set aside. Carry the loop's check artifact, evidence, unexercised limits,
and unavailable-check reasons with that repair's Relay/Decisions entry; keep this loop-side
evidence distinct from the source-reported `Exercised` line. Assign exactly one
Relay/Decisions home: Decisions where `handling` recorded one, a Phase 4 step 2 risk
included, and a working-tree risk gate's answer marked answered at a gate; Relay otherwise. For PR scope, each round's trace is
also appended to the trace beside the state file.
Preserve write discrepancies and their
reconciliation; carried reasons are records, while subsequent reviews detect findings
fresh.

At every exit, present the exit as `exitAs` reads it, what ended it — the loop's own end, the
user's stop, or an outside interruption — and, where a review ran, the reviewed head (or
working-tree state), the final round's phase and the sources in force, the open decisions
heaviest consequence first with those that block the merge marked — each decision's consequence and merge-blocking flag
judged afresh on the final reviewed artifact — the fit pass's sheet: its exit decisions among
those open decisions, merge-blocking ones marked whatever the exit, its settled withdrawals, and
the snapshot before and after it, or that the pass did not run — and the accumulated
dispositions and residual, including standing source limits. Read [exit handover](references/exit-handover.md) before
offering durable recording.

For PR scope, the starting session, or the user where none is separate, writes the PR's reading
at the exit from what the exit hands it: every beyond-the-ask commit, each with the defect it
repairs and marked as written on the loop's own reading, with the ground that admitted it, or on
the user's answer, listed apart from the beyond-the-ask work still open as decisions, and the
delegated answers. Finding dispositions, chain state, counts and the state
file's other contents stay out of the PR body and PR comments; what reaches the reviewer is
Phase 0 rule 4's.
