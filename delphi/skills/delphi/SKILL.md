---
name: delphi
description: "User-invoked via /delphi. A Delphi-style consult on a draft decision: two advisors from other vendors answer one read-only brief, the facilitator verifies the premises their answers lean on and applies what verification settles, the user decides user-held values and open splits, and the same advisor sessions are resumed with only what changed until a round on the current brief brings no new grounded objection."
---

# Delphi

## Caller Signature

```
/delphi [decision?]

decision : what is about to be committed, and the current draft — read from the session when not given
panel    : two advisors, by default Codex (codex-plus) and Antigravity (agy-plus)
reviewer : where the host offers one, a model outside the panel the facilitator may consult at any point — on Claude Code, the `advisor` tool
```

Each advisor runs through its own plugin; that plugin and the delegation rule in force choose its model within the bound below, its effort and flags, keep its session resumable, and say how it reaches files outside its working directory; the procedure below, not the plugin, sets each seat's working directory and where its outputs are kept. Each seat is one session on one model from its own vendor — a Gemini model for Antigravity — resumed every round, where its plugin would otherwise run several models in parallel.

## Prerequisites

The two seats run through the `codex-plus` (3.2.8 or later) and `agy-plus` plugins, and the brief follows the `stint` plugin's `references/prompting.md`.

## Procedure

- **Brief.** One brief, identical for both seats, written as a consult per stint `references/prompting.md`: the reviewing role and that it changes no file, the decision, the settled constraints, the current draft, entry points to the evidence, and what would change the answer. Every path the brief names is a plain file each advisor can read without running a command; content reached only through a command, such as `git show`, is saved to a file first. The consult declares one evidence folder, outside any repository, where neither it nor any directory above it holds a file whose name a seat's runtime reads as its own instructions (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`), and the brief tells each seat to read only that folder and the files the brief names — a file outside the folder by its absolute path — and to run no context-gathering procedure of its own that reads elsewhere. Before every dispatch and before `stop` is read, the facilitator checks every copy in the evidence folder or named by the brief against its source as it now stands — matching the whole file or the section it claims to copy; a copy that changed after a brief that supplied it was dispatched, repaired or refreshed, is named in the next brief, which asks the seats to read it again. The first brief is number 1, and every brief sent after it, a delta brief included, takes the next number. Nothing a brief carries, a delta brief included, attributes a point, a verdict or a choice to a seat or the reviewer, or counts agreement — no "you both", no tally, no repeated verdict.
- **Dispatch.** Both seats run in parallel, each with the evidence folder as its working directory, passed again on every resume; the Codex seat runs in its read-only sandbox, and the Antigravity seat is held to reading by the brief's reviewing role. Record each seat's session id. Keep each run's full returned answer verbatim as its own raw file, one file per run (round and attempt): Codex's answer file, Antigravity's `response` field — never a summary of either — and beside it, where the seat's runtime emits one, the output that records that run's commands or tool calls as its own file, both outside the evidence folder. A working directory does not bound what a seat reads: after each run, read that kept output for reads beyond the files the brief allows. Every later round resumes the same session.
- **Read.** Read each answer whole, in its own words. An answer that evaluates the current brief is recorded as the seat's `Answer`.
- **Verify.** Check the factual premises each answer leans on — those of its objections and those of its endorsement — against their primary sources, one premise at a time: two answers agreeing are two claims, not a check.
- **Dispose.** Each objection's point, and each premise verification refutes, takes one route. Judge a point on its grounds, not on who raised it — a seat or the reviewer — or how many did; its sources are recorded beside it.
  - a point that turns only on a value the user holds goes to the user without verification;
  - a point resting on factual premises drops each premise verification refutes; what remains goes to the user where it turns on a value the user holds, and is applied where it holds and no such value is left;
  - a point raised and disposed of before, coming with no new evidence or failure condition, keeps its earlier disposition — an unanswered referral stays open, and this is not a refuted drop;
  - a refuted premise, whichever answers lean on it and however many, is routed by what it changes: where it changes only an assessment — an endorsement's reason is refuted while the draft is right — the assessment is corrected; where the draft is wrong and the fix is factual, the draft is repaired; where the fix turns on the user's choice, it goes to the user as a choice that blocks closing, and the round is not `roundClear`;
  - a premise that cannot be verified goes to the user with the choice it bears on, without blocking closing;
  - a split that survives verification — two grounded positions recommending opposite options — gives the user the alternatives and the trade-off; the facilitator picks neither.
- **Reviewer.** A point the reviewer raises before the first dispatch shapes the draft the first brief carries. After it, a point on a step the facilitator itself performed reopens that step in the current round, and the steps after it in that round run on the recheck's result; any other point is an objection whose source is the reviewer, and goes through Verify and Dispose as a seat's would. The reviewer reads the facilitator's context, so its agreement or silence is no check.
- **Hand over.** Present the revised draft, what was applied and on what ground, and each item routed to the user with its reason and what verification found of its premises — the items, not the seats' raw answers; and any read a seat made beyond the files the brief allows, with what it reached and the kept output file that shows it; where a seat's runtime keeps no record of its reads, say so once for that seat in each hand over; and where the copy check finds that a copy which matched its source at dispatch no longer does, though neither the source nor the facilitator changed it, say that a seat changed it; and the reviewer, named beside each point it raised — a mark the exit keeps on each item it hands over. Where an item is routed to the user, stop for their answer. The user's decisions become the next brief's `Decision`s.
- **Stop.** End where `stop` holds on the current brief, or where the user ends it, and hand over the `exit`. Each of these makes a new current brief at the moment it is decided, before `stop` is read, so the round that produced it does not stop on the old brief: an applied disposition that changes the draft's text, a factual repair, a copy changed after a brief that supplied it was dispatched, a user decision at Hand over, and new context bearing on the decision. The advisors then answer the draft as it now stands. Where the exit leaves items the user has not decided, it also gives each seat's raw-answer pointer — its raw files and its session id, or that it has none yet — for the user to open on demand.
- **Delta round.** Where `stop` does not hold, resume the same two sessions with a `DeltaBrief`.

The Lean block holds within one round; what spans rounds reaches it as parameters and judgments. Across rounds the prose holds, and each item's latest disposition governs: an item routed to the user is carried into every later hand over, into each `DeltaBrief`'s open points and into the `exit` until the user settles it, or a later verification, with any repair it calls for applied, leaves the user nothing to decide on it — a referral so settled is retired, not carried; a decided point goes to the seats as a `Decision`, not again as an open point.

What the Lean block proves of provenance is narrow: the judgments take a point, so they are independent of an objection's `sources` field, and the closing judgment reads a source-free `RoundView`. The judgments still read the session; judging a point on its grounds rather than on who raised it is the Dispose step's rule above.

## Lean

```lean
/-!
How to read this block. It is core Lean 4 and elaborates as written, and you are the model it is
written for: you read it, and by inference over the context you settle each element it leaves
open. Every `axiom` is one of those judgments — a black box to the contract, yours to make from
the material in front of you; its doc comment says what you judge there, and nothing in this
block decides it for you. Every `def`, `inductive`, and `structure` is fixed by the contract.
The block fixes what counts as an answer, what the closing judgments may read, what a delta
brief can carry, and when the consult stops. The routes an objection takes, the order of the
steps and where the run holds for the user are the procedure above.
-/

namespace Delphi

/-- The session as it stands: the decision, the briefs, every advisor answer, the reviewer's
    returns, the user's turns, and what verification found. -/
axiom Session : Type

/-- The two seats of the panel. A seat is who answered; it travels with an objection only in its
    `sources`. -/
inductive Seat
  | first
  | second

/-- Who raised an objection: a seat, or the reviewer outside the panel. -/
inductive Source
  | seat (s : Seat)
  | reviewer

/-- What an advisor returned for one run: the number of the brief it answered, and its text.
    An answer the Read step judges to evaluate the brief is recorded as `some`. -/
structure Answer where
  brief : Nat
  text  : String

/-- An answer counts on the current brief only when it answers that brief and carries a character
    other than the ASCII whitespace Lean's `Char.isWhitespace` tests — space, tab, carriage
    return, line feed. Other blank characters are the Read step's to screen. -/
def answered (current : Nat) : Option Answer → Bool
  | some a => a.brief == current && !a.text.all Char.isWhitespace
  | none   => false

/-- An objection's content, apart from who raised it. The judgments below take a point, never
    the sources an objection lists. -/
structure Point where
  text : String

/-- An objection as raised in a round, one per distinct point: its content and every source that
    raised it, at least one. -/
structure Objection where
  point      : Point
  sources    : List Source
  sources_ne : sources ≠ []

/-- Why an item goes to the user. `blocksClose`: a choice a refuted premise's fix turns on, which
    keeps the round from being clear. -/
inductive Reason
  | userValue
  | split
  | unverified
  | blocksClose

/-- Where an objection's point goes. `keepEarlier`: a repeat that keeps its earlier disposition,
    distinct from a refuted `drop`. -/
inductive Disposition
  | apply
  | drop
  | keepEarlier
  | toUser (r : Reason)

/-- A disposition that holds the current brief open: an applied change makes a new brief, and a
    choice that blocks closing waits on the user. -/
def Disposition.holdsOpen : Disposition → Bool
  | .apply                => true
  | .toUser .blocksClose  => true
  | _                     => false

/-- **Your judgment**: the route the Dispose step gives the point, after this round's
    verification. -/
axiom dispose : Session → Point → Disposition

/-- **Your judgment**: the point keeps the consult open — it is new (not raised and disposed of
    before, or now carrying new evidence or a failure condition), its grounds hold at their
    primary sources, and it bears on the draft or on a decision the user made — judged after
    this round's verification of objection and endorsement premises. -/
axiom keepsOpen : Session → Point → Bool

/-- One round on one brief: the brief's number, each seat's answer, and the objections raised
    while that brief is current, the reviewer's included. -/
structure Round where
  brief      : Nat
  answers    : Seat → Option Answer
  objections : List Objection

def Round.complete (r : Round) : Bool :=
  answered r.brief (r.answers .first) && answered r.brief (r.answers .second)

/-- What the closing judgments read of a round: its brief, whether both seats answered it, and
    its points — no seat and no `sources`. -/
structure RoundView where
  brief    : Nat
  complete : Bool
  points   : List Point

def Round.view (r : Round) : RoundView :=
  { brief := r.brief, complete := r.complete, points := r.objections.map (·.point) }

/-- **Your judgment**, made after Read and Verify: both answers evaluate the brief, every premise
    of the objections and endorsements has been checked, and no choice that blocks closing is
    pending — the user's choice that a refuted premise's fix turns on. A premise that could not
    be verified, handed to the user, does not block it. -/
axiom roundClear : Session → RoundView → Bool

/-- `current`: the number of the brief now standing. The consult stops on a complete round on
    that brief that is `roundClear`, whose points include none that keeps it open and none whose
    disposition holds the brief open. -/
noncomputable def stop (s : Session) (current : Nat) (r : Round) : Bool :=
  let v := r.view
  v.brief == current && v.complete && roundClear s v &&
    (v.points.filter (keepsOpen s)).isEmpty &&
    (v.points.filter (fun p => (dispose s p).holdsOpen)).isEmpty

/-- A user decision carried into the next brief: the choice, as a constraint. The facts it leans
    on are not part of it and stay open to objection. -/
structure Decision where
  choice : String

/-- What a resumed session receives. It has no field for a source, a count, or a verdict: points
    travel without their sources. `openPoints` are the open items as the prose carries them
    across rounds. What its free text may say is the Brief step's. -/
structure DeltaBrief where
  changedWording : String
  newEvidence    : List String
  openPoints     : List Point
  decisions      : List Decision

/-- An item the exit hands over: its point, why it goes to the user, and whether the reviewer
    raised it. The mark is for the user; it sits outside the `Point`, which is what reaches the
    seats. -/
structure ExitItem where
  point         : Point
  reason        : Reason
  reviewerNamed : Bool

/-- What the exit hands over: the items still open, each seat's raw-answer pointer where any item
    remains, and the claim. -/
structure Exit where
  toUser : List ExitItem
  raw    : List (Seat × String)
  claim  : String

/-- `openItems`: the items still open, as the prose carries them across rounds. `rawAt`: where
    each seat's raw answers are kept — its raw files and its session id, or that it has none yet.
    The panel's claim is
    made only where the consult stopped; an exit the user called earlier says so instead. -/
noncomputable def exit (s : Session) (current : Nat) (r : Round) (openItems : List ExitItem)
    (rawAt : Seat → String) : Exit :=
  { toUser := openItems,
    raw := if openItems.isEmpty then [] else [(.first, rawAt .first), (.second, rawAt .second)],
    claim := if stop s current r
      then "this panel raised no new grounded objection to the current brief in this material"
      else "the consult ended before a round on the current brief stopped it" }

end Delphi
```
