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
gate's question and the exit presentation go to it as a message, the turn ends at a gate,
and its reply is read as the user's answer; where a decision or a gate takes the user's own
answer, that reply carries their words. A person who drives the loop directly is
addressed directly.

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
    `Entry.relay` names, or the user's answer to `Entry.ask`), as a later turn of the user's has
    replaced them: a switch offered when a call ended without a usable review, or a correction of
    the designation. Continuing a round without a failed source's review leaves that source in
    force. `none` while no designation exists: `entry` gave `Entry.missing`, or at the initial
    selection no answer to `Entry.ask` has yet named a source. An established designation stays
    in force until a turn of the user's changes it, a sources gate raised later included. -/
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
  /-- absent at the artifact captured before the first loop repair (the PR head, or the tree
      Phase 0 records for working-tree scope), and supplied by a loop repair that promised an
      invariant this finding shows broken; Phase 2 names that repair — its commit, or where it has
      none its apply pass's record on the trace — the invariant and the counterexample -/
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

/-- Where a chain's one delegated answer stands. -/
inductive ChainAnswer
  /-- no answer to the chain's second-link decision yet -/
  | unused
  /-- its second-link decision is answered, by the starting session under delegation or by the
      user; that answer's repair may be written -/
  | used
  /-- after that answer's repair, verification showed the chain's invariant violated, still or
      again: the loop writes no more repairs of that invariant, and only the user's own answer
      settles it -/
  | spent
  deriving DecidableEq -- elab: `Store.step` compares answers

/-- A chain: one invariant a loop repair promised, and the loop-introduced defects descending from
    it, counted cumulatively across rounds and invocations. -/
structure Chain where
  /-- the loop-introduced defects verified on it -/
  links  : Nat
  answer : ChainAnswer

/-- The part of the store the contract reads: each chain by its key, the invariant it serves, and
    whether the beyond-the-ask list is closed. -/
structure Store where
  chains : String → Option Chain
  closed : Bool

/-- What the driving session writes to the store. -/
inductive Event
  /-- Phase 2 verified a loop-introduced link on chain `k`, written once per defect -/
  | link (k : String)
  /-- chain `k`'s second-link decision answered, by the starting session under delegation or by
      the user -/
  | answer (k : String)
  /-- after chain `k`'s answer's repair, verification showed its invariant violated -/
  | violate (k : String)
  /-- the starting session closed the beyond-the-ask list on one batch -/
  | close
  /-- a later invocation's Phase 0 read the file back -/
  | restore

def Store.set (st : Store) (k : String) (c : Chain) : Store :=
  { st with chains := fun k' => if k' = k then some c else st.chains k' }

/-- Each write. An answer is taken only on a second link whose answer is unused; a
    violation spends only a used answer; the list closes once; restoring reads the file as
    written. -/
def Store.step (st : Store) : Event → Store
  | .link k =>
    match st.chains k with
    | some c => st.set k { c with links := c.links + 1 }
    | none   => st.set k ⟨1, .unused⟩
  | .answer k =>
    match st.chains k with
    | some c => if c.answer = .unused ∧ 2 ≤ c.links then st.set k { c with answer := .used } else st
    | none   => st
  | .violate k =>
    match st.chains k with
    | some c => if c.answer = .used then st.set k { c with answer := .spent } else st
    | none   => st
  | .close   => if st.closed then st else { st with closed := true }
  | .restore => st

/-- A store with no chain and the beyond-the-ask list open. -/
def Store.empty : Store := ⟨fun _ => none, false⟩

/-- **Your reading**: the writes the store records, in order — for PR scope the state file's, the
    ones Phase 0 restored first; for working-tree scope this invocation's. -/
axiom written : Session → List Event

/-- The store as its writes leave it. -/
noncomputable def store (s : Session) : Store := (written s).foldl Store.step Store.empty

/-- **Your judgment**: the key of the chain this surviving finding is a link of, or `none`. A chain
    is keyed by the invariant it serves, matched by the recurrence rule's identity; where a stored
    chain's invariant matches, its stored key is returned, whatever fix predicate or site the
    finding names. A `loopIntroduced` finding is a link of the chain of the loop repair Phase 2
    names. Once a chain's answer is used, a finding that shows the chain's invariant violated is the
    chain's, even where its counterexample predates the loop. -/
axiom chainKey : Session → Finding → Option String

/-- The chain this finding is a link of, as the store holds it once Phase 2 has written the link. -/
noncomputable def chainOf (s : Session) (f : Finding) : Option Chain :=
  (chainKey s f).bind (store s).chains

/-- The finding is on a chain whose invariant the loop repairs no more. -/
def Spent (s : Session) (f : Finding) : Prop :=
  ∃ c, chainOf s f = some c ∧ c.answer = .spent

/-- The finding is on a chain whose second-link decision is answered and not yet spent. -/
def Answered (s : Session) (f : Finding) : Prop :=
  ∃ c, chainOf s f = some c ∧ c.answer = .used

/-- The finding is a chain's second link or later, and the chain's delegated answer is unused. -/
def SecondLink (s : Session) (f : Finding) : Prop :=
  ∃ c, chainOf s f = some c ∧ c.answer = .unused ∧ 2 ≤ c.links

/-- **Your judgment**: once the beyond-the-ask list is closed, this finding belongs to the batch
    recorded when it closed. -/
axiom InBatch : Session → Finding → Prop

/-- **Your judgment**: this finding blocks the merge, as Phase 3 reads a decision's merge-blocking
    flag; beyond that reading, a pre-existing defect blocks the merge only where this change exposes
    or worsens it, and a broken loop addition left in the head blocks it. -/
axiom BlocksMerge : Session → Finding → Prop

/-- **Your reading**, from how the work was admitted: this finding is beyond-the-ask work — a
    pre-existing-side defect admitted only under the user's design delegation, not by the user's
    direction, the PR's purpose or a mandated sweep; or a defect a beyond-the-ask repair supplied,
    a link of a chain such a repair started or an independent defect in text it wrote. The store
    keeps each admitted beyond-the-ask repair's scope and commit. -/
axiom BeyondAsk : Session → Finding → Prop

/-- How a finding ends: a verified repair, a drop with its cited basis, or carried with its
    reason — a successor handover or declared residual. -/
inductive Disposition | applied | dropped | carried

/-- **Your reading**: the disposition a citable ground already settles for this finding — the
    user's prior direction, the PR's purpose, a governing rule the Phase 0 harvest found,
    citable precedent, or an answer `answerer` admits to the finding's decision — or `none`. A
    ground that settles `applied` settles that the finding is repaired; it settles the repair's
    shape and its scope only where it says so, and `classOf` and `Licensed` read what it
    leaves. -/
axiom settled : Session → Finding → Option Disposition

/-- **Your judgment**: the finding's repair rests on a value only the user holds. -/
axiom UserHeld : Session → Finding → Prop

inductive Class
  /-- Extension: a verified bug with a self-evident localized fix, or another deterministic edit
      whose plausible shapes do not materially diverge -/
  | mechanical
  /-- Constitution: materially different repair trajectories (withholding a whole carrier, where
      another repair keeps part of what it delivers, is one), unresolved design trade-offs,
      unentrusted scope/risk decisions, a repair `UserHeld` names, or a repair whose Mechanical
      diagnosis a recurrence after its diagnosed rewrite has discredited -/
  | judgment

/-- **Your judgment** of a surviving finding that is to be repaired or whose disposition nothing
    cited settles: whether a repair choice is still live once what `settled` gives is taken as
    fixed. -/
axiom classOf : Session → Finding → Class

/-- **Your judgment**: a citable scope license — the user's direction, the purpose, a mandated
    sweep, settled precedent, or the user's design delegation for a repair in its own commit —
    takes the repair of this pre-existing-side defect into this unit. -/
axiom Licensed : Session → Finding → Prop

/-- **Your judgment**: Phase 4 step 2 found an epistemic risk in this finding's repair that no
    answer of the user's has settled. -/
axiom RiskOpen : Session → Finding → Prop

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
/-- A spent chain is decided, whatever ground would drop or carry it. A settled drop or carry is
    relayed. Once the beyond-the-ask list is closed, beyond-the-ask work outside its batch that does
    not block the merge is carried, whatever else holds of it. An open risk, a repair resting on a
    value only the user holds and a chain's second link are decided, and so is a link on an
    answered chain that the answer's direction does not take in. Every other finding is
    repaired or decided on what is still live in it and on whether its side is in scope, whether or
    not a ground settled that it is repaired. -/
noncomputable def handling (s : Session) (f : Finding) : Handling :=
  if Spent s f then .decide else
  match settled s f with
  | some .dropped => .relay .dropped
  | some .carried => .relay .carried
  | _ =>
    if (store s).closed = true ∧ BeyondAsk s f ∧ ¬ InBatch s f ∧ ¬ BlocksMerge s f then
      .relay .carried
    else if RiskOpen s f ∨ UserHeld s f ∨ SecondLink s f then .decide
    else if Answered s f ∧ settled s f ≠ some .applied then .decide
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

open Classical in
/-- A repair resting on a value only the user holds, an open Phase 4 step 2 risk, an answered
    chain and a spent chain take the user's own answer; every other decision may be answered under
    delegation. -/
noncomputable def answerer (s : Session) (f : Finding) : Answerer :=
  if UserHeld s f ∨ RiskOpen s f ∨ Answered s f ∨ Spent s f then .user else .delegable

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
  /-- the round's number in the trace, the rounds a restored state file records included -/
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

/-- **Your reading**: the rounds this invocation's trace records, newest first, the rounds a
    restored state file records included. -/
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
on with what is settled, and the exit hands it over; an answer that arrives earlier is
carried out on the next apply pass that may write it.

`answerer` names who may answer a decision. Where it gives `Answerer.delegable`, the starting
session may answer under the user's delegation; where it gives `Answerer.user`, only the user's
own words settle it, and the repairs that do not depend on it go on meanwhile. Each reply says
whose answer it is, and a person driving the loop directly answers as the user. When the loop
records a decision `answerer` makes delegable, the driving session sends it to the starting
session as a message and goes on without a gate; the answer is carried out on the next apply pass
that may write it, and the repairs that do not depend on it go on meanwhile. Where no separate
starting session exists — the driving session is the session the user invoked the loop in, or
the user drives it directly — there is no one to delegate to: the decision is the user's and goes
to the exit's decisions, and the driving session never answers its own delegable decision. An
answer is recorded when it is given, with who answered — the user's words, or the starting session's
judgment — the ground it cites and the alternatives it set aside; the commits that carry it out
are attached when they land, and an answer that carries an item may have none.

### Chains and the state file

A chain is one invariant a loop repair promised and the `loopIntroduced` defects descending from
it. Its links are counted cumulatively across rounds and invocations; `Store.step` names each
write, and a delegated answer leaves the count as it was. A chain's first link is repaired by the
ordinary `handling`, through Phase 4 step 3. Its second link is the root-or-local decision: remove
the first addition with the machinery grown around it, or add the next case; it carries its merge
consequence, and a broken loop addition left in the head blocks the merge. The starting session
may answer that decision once per chain; the user's answer, where the user gives it, marks the
chain answered the same way (`Event.answer`). A link verified on an answered chain before that answer's
repair lands joins the repair: the writer that carries out the answer takes it in within the
answered direction, and the loop writes no separate patch and opens no new decision; where it
cannot be taken in without another direction, the decision on it takes the user's own answer.
Once verification shows that chain's invariant violated,
still or again, after that answer's repair, the chain is spent: the loop writes no more repairs
of that chain's invariant — an independent defect at the same site takes ordinary handling — and
it goes to the exit's decisions for the user's own answer, flagged merge-blocking where it blocks
the merge.

For PR scope, the driving session keeps the per-PR state file the host reference names, with the
round trace beside it. It holds the captured base and the PR head before the first loop repair;
the landing and the current head; the sources in force and the scope; each round's whole `Round`
record, so `upcoming` reads restored rounds as it reads its own, and Phase A's outstanding frozen
repairs; each admitted beyond-the-ask repair's scope and commit, ride-alongs included, and the
closed beyond-the-ask list with its batch; each chain by the invariant it serves, with its fix
predicate and site, its links, its answer and its carried state; every recorded
answer with its provenance; the open decisions and outstanding repairs; and a pointer to each
finding's evidence and provenance. The driving session writes it by read-modify-write: it
re-reads the file, applies only this write's event (`Store.step`) to what the file holds now,
replaces the file atomically, and reads it back to confirm the event took effect — for an answer,
that the file records this answer, by who gave it and what it says — repeating the cycle where it
did not. Where the read-back shows another answer already recorded for that decision, the session
takes the recorded one and dispatches nothing on its own. Two sessions writing in the same
instant can still lose one write; that race is residual, not a guarantee. A batch closure or a
chain's answer is written before the writer that acts on it is dispatched, Phase 2's links and
violations before Phase 3 reads them, and every write before the invocation exits. Working-tree scope keeps no state file: its store — chains, answers and the list —
lives in its invocation, and `Store.step` governs its writes the same way.

### Scope beyond the ask

A pre-existing-side repair `Licensed` admits under the user's design delegation, and a defect a
beyond-the-ask repair supplies, are beyond-the-ask work (`BeyondAsk`); every beyond-the-ask repair,
a fix for such a defect included, lands in its own commit; a
pre-existing defect the user's direction, the PR's purpose or a mandated sweep admits is in the
ask.
Beyond-the-ask repairs may ride along while in-scope work is still landing. Once only
beyond-the-ask work would keep the PR open, the starting session selects one finite batch — a
delegable decision, sent to it as the Rules say — which is recorded as the list closes before any
of it is written; from then on `handling` carries the
beyond-the-ask work outside that batch that does not block the merge to successor work, verified.
A delegated answer settles direction without reopening the list.

### Phase A and Phase B

A round's phase is its kind, and every round runs Phases 1–5; `upcoming` gives the next
round's phase and `schedule` the sources it reviews with. An invocation whose sources in force
are not `staged` runs Phase B rounds as before. Neither phase has a round cap.

Phase A works down the frozen set `Round` describes, and its apply pass writes only frozen-set
repairs. Every other finding an A
round verifies stays pending, unless `settled` drops or carries it, which is relayed in the round
that verified it; at the handoff, the frozen repairs still unwritten join them. A pending
finding is recorded with its verification evidence on that round's `Pending` line. The first
Phase B round verifies it again through Phase 2
against that round's artifact, beside its own findings, and then gives it ordinary `handling`
whether or not a B reviewer reports it again; an answer that arrives during Phase A for a
finding outside the frozen set is carried out on the first Phase B round's apply pass. At any
exit, each finding still pending takes the reading `handling` gives it on the final artifact: a
decision goes out as an open decision with its consequence and merge-blocking flag, among the
exit's merge-blocking decisions where it blocks, and any other finding as successor work with its
verification evidence.

### Phase 0 — Set the invocation and its ground

1. Settle the sources as `entry` has it.
2. Resolve explicit or current-branch PR scope; otherwise use the working tree.
   Capture the resolved diff base SHA and changed-file list. For working-tree scope,
   include staged, unstaged, and recursively enumerated untracked paths, and retain
   the captured `HEAD` as base even after loop commits; record their contents before
   any loop repair as a tree object, written through a temporary index so the real index
   stays as it was, which is the artifact `loopIntroduced` reads. No changes means ask what to
   review and stop. For a PR, read [PR scope](references/pr-scope.md) **before the
   first review** for checkout and base preparation, and again before repairs for landing.
   For a PR, restore its state file where one exists, from any worktree or clone: the
   rounds it records continue this invocation's trace, and no chain, answer or closed list
   resets. Its open decisions, outstanding repairs and recorded answers stand as it holds
   them. This invocation's own designation, captured base and landing govern; what the file
   records of earlier invocations' sources, scope, base and landing is their record. The
   rules for round 1 — `challenge`, Phase A round 1 — apply only where the trace holds no
   round. The revisions it records — the pre-loop head, the landing, repair commits — are
   evidence pointers, not preconditions; where one is no longer reachable from the
   reviewed head, the trace notes that once per invocation. Loop repairs no state
   file records, such as those of a loop run before the file existed, are not recovered;
   report that as residual.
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
   user's own or a delegated one, enters as constituted direction marked with who gave it.
   Only decisions
   holding independently of current code state enter this design-decision ledger; a
   revised decision supersedes its predecessor, with the retirement on the trace.
   Where the sources in force are `staged`, read `challenge`.
5. **Preserve reviewer independence.** Convey design intent, allowing the reviewer to
   challenge defects that intent causes. Keep fix-status claims, dispositions,
   do-not-reflag instructions, shared-cause hypotheses, Phase 3 split-consult
   answers, chain state, counts and the state file's other contents out of reviewer context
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
verification; each survivor then takes its `provenance`.

A survivor absent at the artifact captured before the first loop repair, which a loop repair
supplies by breaking the invariant that repair promised, is `loopIntroduced`, in either scope:
name the repair — its commit, or where it has none its apply pass's record on the trace — the
invariant and the counterexample, and write the link to its chain before handling, once per
defect: a finding already written as a link, the same defect by the recurrence rule's identity,
is not written again when it is verified again, as a Phase A pending finding is in the first
Phase B round. This catches insertions and cross-file regressions as well as edits. An
independent defect on loop-written text takes the provenance the base gives it, pre-existing
where it already held at the captured base, and ordinary handling at any severity. A finding that
shows a chain's invariant violated after the chain's delegated answer's repair spends the chain
(`Event.violate`), written before handling. A recorded revision is read wherever its object is
still readable, against the recorded landing head under `stacked`; where it is not, the
finding's provenance is `indeterminate`, and the loss is residual on the trace and at the exit.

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

`handling` settles each surviving finding the round handles; a Phase A round handles those
[Phase A and Phase B](#phase-a-and-phase-b) names.

Reopen only a genuinely live competing judgment. Packaging an identical mechanical fix
does not reopen disposition.

For conflicting governing surfaces, cite an applicable declared authority order or
settled direction to identify what governs. That settles direction, not repair shape
or execution permission. Where direction remains unsettled or its authority is
contested, record a decision showing both surfaces, their disagreement, and their
authority relation or its absence, put as an open-ended direction question; retain the
user's words when they answer.

Where findings pull one clause or invariant in opposite directions and nothing
governing decides between them, the clause holds a judgment the governing surfaces
leave open: a decision showing both readings and any repair already landed in
one direction, not a repair either reading settles.

Each decision carries its consequence — who would act on the wrong answer, how soon,
and what could take it back — and whether it blocks the merge: it does where merging with
that wrong answer would carry it to the running service, its users, or the sessions that
load a changed rule or skill.

Read every repair as an ablation before classifying it. A finding grounds a repair
through the consequence it verified; a finding that shows only something unstated
grounds none and is dropped on that basis. The repair is the least text that resolves
that consequence and loses no other obligation — an existing carrier before a new one,
a removal before an addition — and that reading is a recommendation, not the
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
trends. Separate introduced, loop-introduced, and pre-existing-side work when deciding
what this unit carries. A rising count changes neither the criterion nor source scope.

### Phase 4 — Apply and check the bundle

An apply pass runs where the settled dispositions leave a repair to write, except in a Phase A
round 1 where `challenge` holds; otherwise the round goes to Phase 5.

For PR scope, follow [PR scope](references/pr-scope.md) before the first edit.

The driving session settles disposition and hands the apply pass to the writer `route`
names; the host reference (for Claude Code, [Claude Code](references/host-claude-code.md)
§ Writer fork) names the fork mechanism. Each pass dispatches its own writer, resumed only
within that pass.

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
   to host permissions; an unsettled epistemic risk in a repair (`RiskOpen`) is a decision
   on applying, deferring or dropping it, for the user's own answer. That repair waits
   unwritten and the pass goes on with the sites that do not depend on it.
   Rejection blocks an edit not yet written.
3. A chain's first link is repaired by re-deriving the clause once from the original
   obligation the chain's invariant serves, with the chain's history in the writer's hand,
   rather than by patching the link alone.
4. Read every written and swept site against its disposition and exercise the repaired
   invariant through the transitions, orderings and recipients identified by the scan,
   absence paths included; a check offered as a guard shows that it rejects the failure
   it names. Repair a known discrepancy within the settled disposition and re-check the
   affected bundle before hand-forward; a live judgment returns to Phase 3. Where a check of
   an answered chain's repair shows the chain's invariant violated, the writer stops and
   returns without repairing it, and the driving session writes `Event.violate`. Record
   unavailable checks with their reason and consequence for confidence.
5. After the checks, including explicit unavailable-check limits, the writer commits to
   the settled landing for PR scope and pushes where that landing has a remote, then
   returns.
6. After a judgment returned to Phase 3 is settled, resume the pending step in the
   same apply pass with that answer. Where Phase 3 records it as a decision instead, its
   dependent repair is carried unrepaired with it, and the pending step resumes on the
   sites that do not depend on it.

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
user's own answer, and one that blocks the merge joins the exit's merge-blocking decisions, a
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
Pending: findings left for the first Phase B round — verified this round, or a frozen repair still unwritten at the handoff — each with its verification evidence (Phase A rounds only)
Exercised: source-reported reach and gaps (omit for a standing no-channel source)
Call: observed settings or diagnostics, when present
Goal: loop's goal reading and its findings, including none (omit if no declared goal)
Roots: Phase 3 shared-cause reading — each shared cause with the findings it explains, or none; any split consult with its question and answer
Relay: autonomously dispositioned findings → applied | dropped: basis | carried: reason
Gated: findings a gate put to the user → applied | dropped: basis | carried: reason
Decisions: findings recorded as decisions → consequence, blocks the merge or not, `answerer`; answered → who answered, applied | dropped: basis | carried: reason
Chains: chains a link was written to this round → links, delegated answer, spent or not
Apply: writer route (fork | brief | inline) → commits or new head, or tree state (omit if no pass ran)
Landing: repair destination (PR only)
Fit: the exit's fit pass where one ran — its sheet, snapshot before → after, clean or withheld and why
```

Each verified finding carries base provenance; an applied fix also carries its predicate
and sweep side effects. Carry the loop's check artifact, evidence, unexercised limits,
and unavailable-check reasons with that repair's Relay/Gated/Decisions entry; keep this loop-side
evidence distinct from the source-reported `Exercised` line. Assign exactly one
Relay/Gated/Decisions home: Gated where a gate asked the user; Decisions where `handling`
recorded one, a Phase 4 step 2 risk included. For PR scope, each round's trace is
also appended to the trace beside the state file. A pending finding's home is `Pending` until the first Phase B round handles it.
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

At every exit, the delegated answers go out listed apart from the user's own answers, each with
who gave it, its ground and its commits. For PR scope, the exit also hands the starting session
what the user reads in the PR's reading: the beyond-the-ask commits, each with the defect it
repairs, and those delegated answers. Finding dispositions, chain state, counts and the state
file's other contents stay out of the PR body, PR comments and the reviewer's intent bundle.
