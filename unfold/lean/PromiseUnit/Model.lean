/-!
Promise unit: a model of the Linear management rule's three state machines — the promise
(one Linear project holding a list of issues), the issue pair (implementation issue + post-merge
verification sibling), and signal routing (what reaches choi). Core Lean 4 only.

What this file is. A model: the transition and routing defs below read `transitions.md` (rows
cited as P#, I#, S#, N#), and each theorem is true of these definitions. Linear team settings and the
conventions the rule replaces are `Config` parameters; the judgments `transitions.md` lists are
inputs carried on events or on the M3 items observed, opaque to the model: a model declares no
axiom, so an input is where a judgment the rule leaves to a session or the morning brief enters.
What the model assumes, and what it leaves to the session or leaves open, is listed once, in the
rules and notes under each table of `transitions.md`; row P6 of that table says what this
single-project model leaves out. An issue's identity is its list index. What Linear and sessions
actually do is outside it.
-/
namespace PromiseUnit

/-! ## 0. Actors, parameters, judgments -/

inductive Actor | choi | session | git | aiward | morningBrief
  deriving DecidableEq, Repr

/-- Judgment: what a merge or deploy step does to production. -/
inductive ProdEffect | none | prod | unknown
  deriving DecidableEq, Repr

/-- Linear settings and the conventions the rule replaces (N1–N5). -/
structure Config where
  chartOnBranch        : Bool  -- N1: the branch carries the chart issue's id
  promiseAsParentIssue : Bool  -- N2: a parent issue is the promise
  parentAutoClose      : Bool  -- team setting
  verifAsSubIssue      : Bool  -- N3: verification filed as a sub-issue
  subIssueAutoClose    : Bool  -- team setting
  emptyAllowed         : Bool  -- N4: a project may exist with no issue
  actAsSubIssue        : Bool  -- N5: an act issue (go-ahead, decision) filed as a sub-issue
  deriving DecidableEq, Repr

/-- The configuration the invariants need: no chart issue id on the branch, a parent issue as the
    promise only with parent auto-close off, no verification filed as a sub-issue, no empty
    project, and no act issue filed as a sub-issue — the act issues of a parent-issue promise are
    its sub-issues, so a promise whose steps wait on an act of choi's takes a project (decision 791afc15): under
    a parent-issue promise an act of choi's enters, first or attached, only in N5's convention
    (`Config.admits`); another decider's decision enters any promise.
    Which promise shape a workspace uses is the Scope line of `transitions.md`; `ruleConfig` is
    the rule's. -/
def Config.compliant (c : Config) : Prop :=
  c.chartOnBranch = false ∧ (c.promiseAsParentIssue = true → c.parentAutoClose = false) ∧
    c.verifAsSubIssue = false ∧ c.emptyAllowed = false ∧ c.actAsSubIssue = false

/-! ## 1. M1 — Promise (one project, a list of issues) -/

/-- An issue's kind. `verif b`: a post-merge verification blocked by issue `b`. `deploy a`: the
    deploy ladder step for implementation issue `a`, where production runs apart from the merge
    (P8). `goAhead j`: choi's go-ahead for step `j`, the implementation or deploy issue that
    reaches production. `decision byChoi`: a decision a step, the close included, waits on, naming
    its decider — choi where `byChoi`; it carries no step index, so only a go-ahead gates a step in
    the model (M1 rules). -/
inductive Kind
  | impl
  | verif (blockedBy : Nat)
  | deploy (after : Nat)
  | goAhead (forStep : Nat)
  | decision (byChoi : Bool)
  deriving DecidableEq, Repr

def Kind.isVerif : Kind → Bool
  | .verif _ => true
  | _ => false

def Kind.isDeploy : Kind → Bool
  | .deploy _ => true
  | _ => false

def Kind.isDecision : Kind → Bool
  | .decision _ => true
  | _ => false

/-- An act issue: a go-ahead or a decision, whoever decides it. -/
def Kind.isAct : Kind → Bool
  | .goAhead _ | .decision _ => true
  | _ => false

/-- An act of choi: a go-ahead, or a decision whose decider is choi (S2). -/
def Kind.isChoiAct : Kind → Bool
  | .goAhead _ => true
  | .decision b => b
  | _ => false

/-- Decision 791afc15 at the entry of an issue (P1, P2, P5): an act of choi's enters a
    parent-issue promise only in N5's convention. -/
def Config.admits (c : Config) (k : Kind) : Prop :=
  k.isChoiAct = true → c.promiseAsParentIssue = false ∨ c.actAsSubIssue = true

instance (c : Config) (k : Kind) : Decidable (c.admits k) := by
  unfold Config.admits; infer_instance

/-- How a closed issue was closed: Linear's completed (Done), canceled or duplicate state type. A
    session records the decider's answer on an act issue: a go-ahead Done for approval and
    Canceled for refusal, a decision Done (P7). -/
inductive Resolution | done | canceled | duplicate
  deriving DecidableEq, Repr

structure Issue where
  kind      : Kind
  isOpen    : Bool
  closedBy  : Option Actor
  evidenced : Bool
  res       : Option Resolution
  deriving DecidableEq, Repr

def Issue.new (k : Kind) : Issue := ⟨k, true, none, false, none⟩

inductive PState | absent | active | closed
  deriving DecidableEq, Repr

structure Proj where
  st     : PState
  issues : List Issue
  deriving DecidableEq, Repr

def Proj.init : Proj := ⟨.absent, []⟩

inductive Ev
  | firstIssue (k : Kind) (noServingProject : Bool)      -- P1 (session)
  | attachIssue (k : Kind) (serves : Bool)               -- P2, P5 (session)
  | mergeImpl (i : Nat) (eff : ProdEffect) (contract : Bool) -- I1 (git), behind the P7 gate
  | closeOnEvidence (i : Nat) (allCriteria : Bool)       -- I5 (session)
  | recordAnswer (i : Nat) (r : Resolution)              -- P7 (session, the decider's answer)
  | markDuplicate (i orig : Nat)                         -- P10 (session; `orig` it duplicates)
  /-- P8 (session): the gate (P7) is read before the rollout, and the deploy issue closes Done
      once every criterion has its evidence (`allCriteria`); the rollout and the close are one
      event here, reading the gate and the evidence together. -/
  | deployStep (i : Nat) (eff : ProdEffect) (contract allCriteria : Bool)
  | cancelGated (i : Nat) (choiWord : Bool)              -- P9 (session, on choi's recorded word)
  | cancelStep (i : Nat) (dropped : Bool)                -- P11, I6 (session)
  | closeCheck                                           -- P4 (session, same pass)
  | mergeCarryingChart                                   -- N1 (git)
  | createEmpty                                          -- N4 (session)
  | parentClosesActs                                     -- N5 (git)
  deriving DecidableEq, Repr

def Ev.actor : Ev → Actor
  | .firstIssue _ _ | .attachIssue _ _ | .closeOnEvidence _ _ | .closeCheck | .createEmpty
  | .deployStep _ _ _ _ | .cancelGated _ _ | .recordAnswer _ _ | .markDuplicate _ _
  | .cancelStep _ _ => .session
  | .mergeImpl _ _ _ | .mergeCarryingChart | .parentClosesActs => .git

/-- An event that carries a decider's recorded word: a recorded answer (P7; choi's for a go-ahead
    and for his decisions, another decider's for theirs), or a cancel on choi's recorded word
    (P9). A history none of whose events carries one carries no word of choi's. -/
def Ev.carriesDecidersWord : Ev → Bool
  | .recordAnswer _ _ => true
  | .cancelGated _ w => w
  | _ => false

/-- The index of the go-ahead that decides step `j` (the go-ahead gate, M1 rules): the highest
    list index holding a `.goAhead j` not closed as a duplicate. -/
def latestGoAheadIdx (l : List Issue) (j : Nat) : Option Nat :=
  ((List.range l.length).filter (fun k =>
    (l[k]?).any (fun y => y.kind == .goAhead j && y.res != some .duplicate))).getLast?

/-- The go-ahead at `latestGoAheadIdx`. -/
def latestGoAhead (l : List Issue) (j : Nat) : Option Issue :=
  (latestGoAheadIdx l j).bind (l[·]?)

/-- The latest go-ahead for step `j` is closed Done (P7). The gate reads the status. -/
def goAheadDoneFor (l : List Issue) (j : Nat) : Bool :=
  match latestGoAhead l j with
  | some y => !y.isOpen && y.res == some .done
  | none => false

/-- The go-ahead gate of a step (M1 rules), for a merge (I1) and a deploy (P8) alike: with no
    go-ahead filed, the step's judged production effect is none or a contract lets it proceed;
    with one filed, the latest decides it, whatever effect or contract. -/
abbrev stepGate (l : List Issue) (i : Nat) (eff : ProdEffect) (contract : Bool) : Prop :=
  (latestGoAhead l i = none ∧ (eff = .none ∨ contract = true)) ∨ goAheadDoneFor l i = true

/-- The blocker of a verification issue is an implementation or deploy issue closed Done (I2). -/
def blockerDone (l : List Issue) : Kind → Bool
  | .verif b =>
      match l[b]? with
      | some y => (y.kind == .impl || y.kind.isDeploy) && !y.isOpen && y.res == some .done
      | none => false
  | _ => false

/-- The implementation issue a deploy step follows is closed Done (P8). -/
def deployReady (l : List Issue) : Kind → Bool
  | .deploy a =>
      match l[a]? with
      | some y => y.kind == .impl && !y.isOpen && y.res == some .done
      | none => false
  | _ => false

/-- Step `j`'s latest go-ahead is closed Canceled — choi refused the step (P7). -/
def refused (l : List Issue) (j : Nat) : Bool :=
  match latestGoAhead l j with
  | some y => !y.isOpen && y.res == some .canceled
  | none => false

/-- The issue at index `b` is of a kind `ok` accepts and closed Canceled. -/
def canceledAt (l : List Issue) (b : Nat) (ok : Kind → Bool) : Bool :=
  match l[b]? with
  | some y => ok y.kind && !y.isOpen && y.res == some .canceled
  | none => false

/-- P9's guard: the issue at index `i`, of this kind, is withdrawn — its step refused, or the step
    it follows or is blocked by closed Canceled. -/
def withdrawn (l : List Issue) (i : Nat) : Kind → Bool
  | .impl => refused l i
  | .deploy a => refused l i || canceledAt l a (· == .impl)
  | .verif b => canceledAt l b (fun k => k == .impl || k.isDeploy)
  | _ => false

/-- A go-ahead was ever filed for step `j`: any go-ahead issue naming it, whatever its status, a
    duplicate included. -/
def goAheadFiled (l : List Issue) (j : Nat) : Bool :=
  l.any (fun y => y.kind == .goAhead j)

/-- P11's guard: the step at index `i` was asked of choi — a go-ahead was ever filed for it
    or, for a deploy, for the implementation it follows. A step once asked of choi is never
    dropped by the session (P11): it closes Canceled only on choi's word (P9), and Done by its
    own completion (I1, P8). -/
def askedOfChoi (l : List Issue) (i : Nat) : Kind → Bool
  | .deploy a => goAheadFiled l i || goAheadFiled l a
  | _ => goAheadFiled l i

/-- N2: under a parent issue as the promise with Parent auto-close on, the merge that leaves every
    implementation child closed Done also closes the promise. -/
def parentAutoCloses (c : Config) (l : List Issue) : Bool :=
  c.promiseAsParentIssue && c.parentAutoClose &&
    l.all (fun y => y.kind != .impl || (!y.isOpen && y.res == some .done))

/-- N5: the parent of an act sub-issue is Done and Sub-issue auto-close closes the act Done. The
    model keeps the promise Active and its steps live after the parent's close: a merge or deploy
    runs outside Linear whatever the parent shows, so the auto-closed go-ahead reaches the gate. -/
def closeAct (y : Issue) : Issue :=
  if y.isOpen && y.kind.isAct then
    { y with isOpen := false, closedBy := some .git, res := some .done }
  else y

/-- One step of the table. `none`: the event cannot occur in this state. A merge (I1) or deploy
    (P8) of step `i` passes `stepGate` (P7). -/
def next (c : Config) (p : Proj) : Ev → Option Proj
  | .firstIssue k t =>
      if p.st = .absent ∧ t = true ∧ c.admits k then some ⟨.active, [Issue.new k]⟩ else none
  | .createEmpty =>
      if c.emptyAllowed = true ∧ p.st = .absent then some ⟨.active, []⟩ else none
  | .attachIssue k s =>
      if s = true ∧ p.st ≠ .absent ∧ c.admits k
      then some ⟨.active, p.issues ++ [Issue.new k]⟩ else none
  | .mergeImpl i eff ct =>
      match p.issues[i]? with
      | some x =>
          if p.st = .active ∧ x.kind = .impl ∧ x.isOpen = true ∧ stepGate p.issues i eff ct
          then
            let l := p.issues.set i
              { x with isOpen := false, closedBy := some .git, res := some .done }
            some ⟨if parentAutoCloses c l = true then .closed else .active, l⟩
          else none
      | none => none
  | .deployStep i eff ct a =>
      match p.issues[i]? with
      | some x =>
          if p.st = .active ∧ x.kind.isDeploy = true ∧ x.isOpen = true ∧
              deployReady p.issues x.kind = true ∧ a = true ∧ stepGate p.issues i eff ct
          then some ⟨.active, p.issues.set i
                 { x with isOpen := false, closedBy := some .session, evidenced := true,
                          res := some .done }⟩
          else none
      | none => none
  | .closeOnEvidence i a =>
      match p.issues[i]? with
      | some x =>
          if p.st = .active ∧ x.kind.isVerif = true ∧ x.isOpen = true ∧ a = true ∧
              blockerDone p.issues x.kind = true
          then some ⟨.active, p.issues.set i
                 { x with isOpen := false, closedBy := some .session, evidenced := true,
                          res := some .done }⟩
          else none
      | none => none
  | .recordAnswer i r =>
      match p.issues[i]? with
      | some x =>
          if p.st = .active ∧ x.kind.isAct = true ∧ x.isOpen = true ∧ r ≠ .duplicate ∧
              (x.kind.isDecision = true → r = .done)
          then some ⟨.active, p.issues.set i
                 { x with isOpen := false, closedBy := some .session, res := some r }⟩
          else none
      | none => none
  | .markDuplicate i o =>
      match p.issues[i]?, p.issues[o]? with
      | some x, some y =>
          if p.st = .active ∧ x.kind.isAct = true ∧ x.isOpen = true ∧ o ≠ i ∧
              y.kind = x.kind ∧ y.res ≠ some .duplicate
          then some ⟨.active, p.issues.set i
                 { x with isOpen := false, closedBy := some .session, res := some .duplicate }⟩
          else none
      | _, _ => none
  | .cancelGated i w =>
      match p.issues[i]? with
      | some x =>
          if p.st = .active ∧ x.isOpen = true ∧ withdrawn p.issues i x.kind = true ∧ w = true
          then some ⟨.active, p.issues.set i
                 { x with isOpen := false, closedBy := some .session, res := some .canceled }⟩
          else none
      | none => none
  | .cancelStep i d =>
      match p.issues[i]? with
      | some x =>
          if p.st = .active ∧ (x.kind = .impl ∨ x.kind.isDeploy = true) ∧ x.isOpen = true ∧
              askedOfChoi p.issues i x.kind = false ∧ withdrawn p.issues i x.kind = false ∧
              d = true
          then some ⟨.active, p.issues.set i
                 { x with isOpen := false, closedBy := some .session, res := some .canceled }⟩
          else none
      | none => none
  | .closeCheck =>
      if p.st = .active ∧ (c.emptyAllowed = true ∨ p.issues ≠ []) ∧
          p.issues.all (fun y => !y.isOpen) = true
      then some ⟨.closed, p.issues⟩ else none
  | .mergeCarryingChart =>
      if c.chartOnBranch = true ∧ p.st = .active then some ⟨.closed, p.issues⟩ else none
  | .parentClosesActs =>
      if c.promiseAsParentIssue = true ∧ c.actAsSubIssue = true ∧ c.subIssueAutoClose = true ∧
          p.st = .active
      then some ⟨.active, p.issues.map closeAct⟩ else none

/-- A closed project's terminal state (P4): Canceled where no implementation, deploy or
    verification issue of it landed (closed Done), else Completed. Issues never reopen, so the
    terminal read in any closed state is the one its close selected. -/
inductive Terminal | completed | canceled
  deriving DecidableEq, Repr

def Issue.landed (y : Issue) : Bool :=
  (y.kind == .impl || y.kind.isDeploy || y.kind.isVerif) && y.res == some .done

def terminal (p : Proj) : Option Terminal :=
  if p.st = .closed then some (if p.issues.any (·.landed) then .completed else .canceled)
  else none

/-- Reachable project states, with the event history that reached them. -/
inductive Reach (c : Config) : Proj → List Ev → Prop
  | init : Reach c Proj.init []
  | step {p p' : Proj} {h : List Ev} {e : Ev} :
      Reach c p h → next c p e = some p' → Reach c p' (h ++ [e])

set_option hygiene false in
/-- Unfold one table step held in `hs : next … = some p'` and substitute the result. -/
macro "step_cases" : tactic =>
  `(tactic| (split at hs <;> (try split at hs) <;> cases hs))

/-- What holds of every issue at its index still holds after `set`, given it holds of the issue
    written at `i`. -/
theorem idx_set {l : List Issue} {i : Nat} {a : Issue} {P : Nat → Issue → Prop}
    (hl : ∀ j x, l[j]? = some x → P j x) (ha : P i a) :
    ∀ j x, (l.set i a)[j]? = some x → P j x := by
  intro j x hj
  rw [List.getElem?_set] at hj
  split at hj
  · rename_i hij
    subst hij
    split at hj
    · cases hj; exact ha
    · cases hj
  · exact hl j x hj

/-- The same over an append: the appended issue sits at index `l.length`. -/
theorem idx_append {l : List Issue} {a : Issue} {P : Nat → Issue → Prop}
    (hl : ∀ j x, l[j]? = some x → P j x) (ha : P l.length a) :
    ∀ j x, (l ++ [a])[j]? = some x → P j x := by
  intro j x hj
  rw [List.getElem?_append] at hj
  split at hj
  · exact hl j x hj
  · rename_i hlt
    have hge : l.length ≤ j := Nat.le_of_not_lt hlt
    cases hk : j - l.length with
    | zero =>
      rw [hk] at hj
      simp at hj
      have : j = l.length := by omega
      subst this; subst hj; exact ha
    | succ n =>
      rw [hk] at hj
      simp at hj

/-- The same over a map: it holds of each mapped issue at its index. -/
theorem idx_map {l : List Issue} {f : Issue → Issue} {P : Nat → Issue → Prop}
    (hf : ∀ j x, l[j]? = some x → P j (f x)) :
    ∀ j x, (l.map f)[j]? = some x → P j x := by
  intro j x hj
  rw [List.getElem?_map] at hj
  cases hy : l[j]? with
  | none => rw [hy] at hj; simp at hj
  | some y => rw [hy] at hj; simp at hj; subst hj; exact hf j y hy

/-- `closeAct` leaves every issue that is not an act issue as it was. -/
theorem closeAct_of_not_act {y : Issue} (hy : y.kind.isAct = false) : closeAct y = y := by
  simp [closeAct, hy]

theorem closeAct_kind (y : Issue) : (closeAct y).kind = y.kind := by
  unfold closeAct; split <;> rfl

theorem latestGoAheadIdx_spec {l : List Issue} {j k : Nat} (h : latestGoAheadIdx l j = some k) :
    ∃ y, l[k]? = some y ∧ y.kind = .goAhead j ∧ y.res ≠ some .duplicate := by
  have hm := List.mem_of_getLast? h
  rw [List.mem_filter] at hm
  obtain ⟨_, hp⟩ := hm
  cases hk : l[k]? with
  | none => rw [hk] at hp; simp at hp
  | some y =>
    rw [hk] at hp
    simp only [Option.any_some, Bool.and_eq_true, beq_iff_eq, bne_iff_ne, ne_eq] at hp
    exact ⟨y, rfl, hp.1, hp.2⟩

theorem latestGoAhead_spec {l : List Issue} {j : Nat} {x : Issue}
    (h : latestGoAhead l j = some x) :
    ∃ k, latestGoAheadIdx l j = some k ∧ l[k]? = some x ∧ x.kind = .goAhead j := by
  unfold latestGoAhead at h
  cases hk : latestGoAheadIdx l j with
  | none => rw [hk] at h; simp at h
  | some k =>
    rw [hk] at h
    simp only [Option.bind_some] at h
    obtain ⟨y, hy, hyk, _⟩ := latestGoAheadIdx_spec hk
    rw [hy] at h; cases h
    exact ⟨k, rfl, hy, hyk⟩

/-- A go-ahead for step `j` not closed as a duplicate, at any index, leaves `latestGoAhead`
    filled. -/
theorem latestGoAhead_ne_none {l : List Issue} {j k : Nat} {y : Issue} (hk : l[k]? = some y)
    (hy : y.kind = .goAhead j) (hd : y.res ≠ some .duplicate) : latestGoAhead l j ≠ none := by
  have hlt : k < l.length := (List.getElem?_eq_some_iff.mp hk).1
  have hmem : k ∈ (List.range l.length).filter (fun k =>
      (l[k]?).any (fun y => y.kind == .goAhead j && y.res != some .duplicate)) := by
    rw [List.mem_filter]
    refine ⟨List.mem_range.mpr hlt, ?_⟩
    rw [hk]; simp [hy, hd]
  unfold latestGoAhead
  cases hl : latestGoAheadIdx l j with
  | none =>
    unfold latestGoAheadIdx at hl
    rw [List.getLast?_eq_none_iff] at hl
    rw [hl] at hmem; simp at hmem
  | some m =>
    obtain ⟨z, hz, _⟩ := latestGoAheadIdx_spec hl
    simp [hz]

/-- Under a compliant configuration N2's auto-close never fires. -/
theorem parentAutoCloses_compliant {c : Config} (hc : c.compliant) (l : List Issue) :
    parentAutoCloses c l = false := by
  obtain ⟨_, h2, _, _, _⟩ := hc
  unfold parentAutoCloses
  cases hp : c.promiseAsParentIssue
  · simp
  · simp [h2 hp]

/-! ### Invariant 1 — a closed promise held at least one issue and holds none open -/

theorem closed_invariant (c : Config) (hc : c.compliant) :
    ∀ {p : Proj} {h : List Ev}, Reach c p h →
      (p.st = .active → p.issues ≠ []) ∧
      (p.st = .closed → p.issues ≠ [] ∧ ∀ x ∈ p.issues, x.isOpen = false) := by
  have hpa := parentAutoCloses_compliant hc
  obtain ⟨h1, h2, _, h4, h5⟩ := hc
  intro p h hr
  induction hr with
  | init => simp [Proj.init]
  | @step p p' h e hr hs ih =>
    obtain ⟨ia, ic⟩ := ih
    cases e <;> simp only [next] at hs <;> step_cases <;>
      simp_all [List.all_eq_true, List.set_eq_nil_iff]

/-- Under a compliant config, a step that yields a closed project is `closeCheck`, taken with
    ≥1 issue and none open. -/
theorem closing_step (c : Config) (hc : c.compliant) (p p' : Proj) (e : Ev)
    (hs : next c p e = some p') (hcl : p'.st = .closed) :
    e = .closeCheck ∧ p.issues ≠ [] ∧ ∀ x ∈ p.issues, x.isOpen = false := by
  have hpa := parentAutoCloses_compliant hc
  obtain ⟨h1, h2, _, h4, _⟩ := hc
  cases e <;> simp only [next] at hs <;> step_cases <;> simp_all [List.all_eq_true]

/-- An active compliant project is never empty (P1; the P1/P4 overlap is in the M1 rules). -/
theorem active_nonempty (c : Config) (hc : c.compliant) {p : Proj} {h : List Ev}
    (hr : Reach c p h) (ha : p.st = .active) : p.issues ≠ [] :=
  (closed_invariant c hc hr).1 ha

/-! ### Invariant 2 — a closed promise reopens only when a serving issue attaches -/

theorem reopen_only_by_attach (c : Config) (p p' : Proj) (e : Ev)
    (hs : next c p e = some p') (hcl : p.st = .closed) (hact : p'.st = .active) :
    ∃ k, e = .attachIssue k true := by
  cases e <;> simp only [next] at hs <;> step_cases <;> simp_all

/-! ### Invariant 3 — a prod/unknown merge or deploy needs choi's recorded approval or a contract -/

/-- With no act issue filed as a sub-issue, a closed act issue was closed by a session, through
    its own event: the recorded answer it carries (P7), or a duplicate mark (P10). -/
theorem act_closed_traces_to_answer (c : Config) (hc : c.actAsSubIssue = false) :
    ∀ {p : Proj} {h : List Ev}, Reach c p h →
      ∀ j x, p.issues[j]? = some x → x.kind.isAct = true → x.isOpen = false →
        x.closedBy = some .session ∧
          ((∃ r, x.res = some r ∧ r ≠ .duplicate ∧ Ev.recordAnswer j r ∈ h) ∨
           (x.res = some .duplicate ∧ ∃ o, Ev.markDuplicate j o ∈ h)) := by
  intro p h hr
  induction hr with
  | init => simp [Proj.init]
  | @step p p' h e hr hs ih =>
    have ih' : ∀ j x, p.issues[j]? = some x → x.kind.isAct = true → x.isOpen = false →
        x.closedBy = some .session ∧
          ((∃ r, x.res = some r ∧ r ≠ .duplicate ∧ Ev.recordAnswer j r ∈ h ++ [e]) ∨
           (x.res = some .duplicate ∧ ∃ o, Ev.markDuplicate j o ∈ h ++ [e])) := by
      intro j x hx hk ho
      obtain ⟨hcb, hor⟩ := ih j x hx hk ho
      refine ⟨hcb, ?_⟩
      rcases hor with ⟨r, hres, hd, hj⟩ | ⟨hres, o, hj⟩
      · exact Or.inl ⟨r, hres, hd, List.mem_append_left _ hj⟩
      · exact Or.inr ⟨hres, o, List.mem_append_left _ hj⟩
    cases e with
    | firstIssue k t =>
      simp only [next] at hs; step_cases
      intro j x hj _ ho
      cases j with
      | zero => simp at hj; subst hj; simp [Issue.new] at ho
      | succ n => simp at hj
    | createEmpty => simp only [next] at hs; step_cases; simp
    | attachIssue k s =>
      simp only [next] at hs; step_cases
      exact idx_append ih' (by simp [Issue.new])
    | mergeImpl i eff ct =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      exact idx_set ih' (by simp [g.2.1, Kind.isAct])
    | deployStep i eff ct a =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      refine idx_set ih' ?_
      intro hk
      have hd := g.2.1
      cases hk' : x.kind <;> simp_all [Kind.isDeploy, Kind.isAct]
    | closeOnEvidence i a =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      refine idx_set ih' ?_
      intro hk
      have hv := g.2.1
      cases hk' : x.kind <;> simp_all [Kind.isVerif, Kind.isAct]
    | recordAnswer i r =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      exact idx_set ih' (fun _ _ => ⟨rfl, Or.inl ⟨r, rfl, g.2.2.2.1, by simp⟩⟩)
    | markDuplicate i o =>
      simp only [next] at hs; step_cases
      exact idx_set ih' (fun _ _ => ⟨rfl, Or.inr ⟨rfl, o, by simp⟩⟩)
    | cancelGated i w =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      refine idx_set ih' ?_
      intro hk
      have hw := g.2.2.1
      cases hk' : x.kind <;> simp_all [withdrawn, Kind.isAct]
    | cancelStep i d =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      refine idx_set ih' ?_
      intro hk
      have hs' := g.2.1
      cases hk' : x.kind <;> simp_all [Kind.isDeploy, Kind.isAct]
    | closeCheck => simp only [next] at hs; step_cases; exact ih'
    | mergeCarryingChart => simp only [next] at hs; step_cases; exact ih'
    | parentClosesActs =>
      simp only [next] at hs; step_cases
      rename_i g
      simp [hc] at g

/-- choi approved step `j`: the latest go-ahead for it, at index `k = latestGoAheadIdx`, is closed
    Done by a session, and the `recordAnswer k .done` event that recorded choi's approval is in
    the history. -/
abbrev approvedLatest (l : List Issue) (h : List Ev) (j : Nat) : Prop :=
  ∃ k x, latestGoAheadIdx l j = some k ∧ l[k]? = some x ∧
    x.isOpen = false ∧ x.closedBy = some .session ∧ x.res = some .done ∧
    Ev.recordAnswer k .done ∈ h

/-- The witness `approvedLatest` names is a go-ahead for step `j`, and it is `latestGoAhead`. -/
theorem approvedLatest_derives {l : List Issue} {j k : Nat} {x : Issue}
    (hk : latestGoAheadIdx l j = some k) (hx : l[k]? = some x) :
    x.kind = .goAhead j ∧ latestGoAhead l j = some x := by
  obtain ⟨y, hy, hyk, _⟩ := latestGoAheadIdx_spec hk
  rw [hx] at hy; cases hy
  refine ⟨hyk, ?_⟩
  simp [latestGoAhead, hk, hx]

/-- With no act issue filed as a sub-issue, a go-ahead `goAheadDoneFor` finds carries choi's
    recorded approval (`approvedLatest`). -/
theorem go_ahead_done_traces_to_choi (c : Config) (hc : c.actAsSubIssue = false) {p : Proj}
    {h : List Ev} {j : Nat} (hr : Reach c p h) (hg : goAheadDoneFor p.issues j = true) :
    approvedLatest p.issues h j := by
  unfold goAheadDoneFor at hg
  cases hl : latestGoAhead p.issues j with
  | none => rw [hl] at hg; cases hg
  | some y =>
    rw [hl] at hg
    simp only [Bool.and_eq_true, beq_iff_eq, Bool.not_eq_true'] at hg
    obtain ⟨ho, hres⟩ := hg
    obtain ⟨k, hki, hyk, hk⟩ := latestGoAhead_spec hl
    have hact : y.kind.isAct = true := by simp [hk, Kind.isAct]
    obtain ⟨hcb, hor⟩ := act_closed_traces_to_answer c hc hr k y hyk hact ho
    rcases hor with ⟨r, hr', _, hk'⟩ | ⟨hr', _⟩
    · rw [hres] at hr'
      cases hr'
      exact ⟨k, y, hki, hyk, ho, hcb, hres, hk'⟩
    · rw [hres] at hr'; cases hr'

/-- A duplicate mark (P10) of a go-ahead for step `j` leaves a go-ahead for `j` filed: the
    original the mark names is a go-ahead for `j` not closed as a duplicate, so the gate still
    reads a filed go-ahead and neither a contract nor a no-effect judgment admits the step on the
    mark alone. -/
theorem duplicate_keeps_go_ahead_filed (c : Config) {p p' : Proj} {i o j : Nat} {x : Issue}
    (hs : next c p (.markDuplicate i o) = some p') (hx : p.issues[i]? = some x)
    (hk : x.kind = .goAhead j) : latestGoAhead p'.issues j ≠ none := by
  simp only [next] at hs
  split at hs
  · rename_i x' y hx' hy
    split at hs
    · rename_i g
      cases hs
      rw [hx] at hx'; cases hx'
      obtain ⟨_, _, _, hoi, hyk, hyd⟩ := g
      refine latestGoAhead_ne_none (k := o) (y := y) ?_ (by rw [hyk, hk]) hyd
      rw [List.getElem?_set]
      simp [Ne.symm hoi, hy]
    · cases hs
  · cases hs

/-- A production or unknown-effect merge requires choi's recorded approval of that
    implementation issue (`approvedLatest`, P7), or, with no go-ahead filed for it, a contract
    that lets it proceed. -/
theorem prod_merge_needs_choi_go_ahead (c : Config) (hc : c.actAsSubIssue = false)
    {p p' : Proj} {h : List Ev} {i : Nat} {eff : ProdEffect} {ct : Bool} (hr : Reach c p h)
    (hs : next c p (.mergeImpl i eff ct) = some p') (he : eff ≠ .none) :
    approvedLatest p.issues h i ∨ (latestGoAhead p.issues i = none ∧ ct = true) := by
  simp only [next] at hs
  split at hs
  · split at hs
    · rename_i x _ g
      rcases g.2.2.2 with ⟨hn, h0 | h0⟩ | h0
      · exact absurd h0 he
      · exact Or.inr ⟨hn, h0⟩
      · exact Or.inl (go_ahead_done_traces_to_choi c hc hr h0)
    · cases hs
  · cases hs

/-- P8: a production or unknown-effect deploy requires choi's recorded approval of that deploy
    issue (`approvedLatest`), or, with no go-ahead filed for it, a contract that lets it proceed.
    That the implementation issue it follows is already closed is `deploy_after_impl_closed`. -/
theorem prod_deploy_needs_choi_go_ahead (c : Config) (hc : c.actAsSubIssue = false)
    {p p' : Proj} {h : List Ev} {i : Nat} {eff : ProdEffect} {ct a : Bool} (hr : Reach c p h)
    (hs : next c p (.deployStep i eff ct a) = some p') (he : eff ≠ .none) :
    approvedLatest p.issues h i ∨ (latestGoAhead p.issues i = none ∧ ct = true) := by
  simp only [next] at hs
  split at hs
  · split at hs
    · rename_i x _ g
      rcases g.2.2.2.2.2 with ⟨hn, h0 | h0⟩ | h0
      · exact absurd h0 he
      · exact Or.inr ⟨hn, h0⟩
      · exact Or.inl (go_ahead_done_traces_to_choi c hc hr h0)
    · cases hs
  · cases hs

/-- A filed go-ahead decides (the go-ahead gate, M1 rules): where the latest go-ahead for step
    `i` is not closed Done, neither its merge nor its deploy occurs, whatever `eff` and contract
    it carries. -/
theorem undone_latest_go_ahead_blocks (c : Config) (p : Proj) (i : Nat) (eff : ProdEffect)
    (ct a : Bool) {y : Issue} (hl : latestGoAhead p.issues i = some y)
    (hg : goAheadDoneFor p.issues i = false) :
    next c p (.mergeImpl i eff ct) = none ∧ next c p (.deployStep i eff ct a) = none := by
  constructor <;> simp only [next] <;> split <;> (try rfl) <;> split <;> (try rfl) <;>
    rename_i g <;> simp_all [stepGate]

/-- P7: a step with no go-ahead filed runs only where the event judges no production effect or a
    contract lets it proceed. -/
theorem no_go_ahead_needs_no_effect (c : Config) {p p' : Proj} {i : Nat} {eff : ProdEffect}
    {ct a : Bool} (hl : latestGoAhead p.issues i = none)
    (hs : next c p (.mergeImpl i eff ct) = some p' ∨ next c p (.deployStep i eff ct a) = some p') :
    eff = .none ∨ ct = true := by
  have hg : goAheadDoneFor p.issues i = false := by simp [goAheadDoneFor, hl]
  rcases hs with hs | hs <;> simp only [next] at hs <;> split at hs <;> (try cases hs) <;>
    split at hs <;> (try cases hs) <;> rename_i g <;> simp_all [stepGate]

/-- P8: a deploy step occurs only after the implementation issue it follows has closed Done. -/
theorem deploy_after_impl_closed (c : Config) {p p' : Proj} {i : Nat} {eff : ProdEffect}
    {ct ac : Bool} (hs : next c p (.deployStep i eff ct ac) = some p') :
    ∃ x a y, p.issues[i]? = some x ∧ x.kind = .deploy a ∧ p.issues[a]? = some y ∧
      y.kind = .impl ∧ y.isOpen = false ∧ y.res = some .done := by
  simp only [next] at hs
  split at hs
  · rename_i x hx
    split at hs
    · rename_i g
      obtain ⟨_, hd, _, hready, _⟩ := g
      cases hk : x.kind with
      | deploy a =>
        rw [hk] at hready
        simp only [deployReady] at hready
        split at hready
        · rename_i y hy
          simp only [Bool.and_eq_true, beq_iff_eq, Bool.not_eq_true'] at hready
          exact ⟨x, a, y, hx, hk, hy, hready.1.1, hready.1.2, hready.2⟩
        · cases hready
      | _ => rw [hk] at hd; simp [Kind.isDeploy] at hd
    · cases hs
  · cases hs

/-- P9's guard: a cancel occurs only on choi's recorded word and only for an open issue that
    `withdrawn` reads as withdrawn by its kind (P9). -/
theorem cancel_step_guard (c : Config) {p p' : Proj} {i : Nat} {w : Bool}
    (hs : next c p (.cancelGated i w) = some p') :
    w = true ∧ ∃ x, p.issues[i]? = some x ∧ x.isOpen = true ∧
      withdrawn p.issues i x.kind = true := by
  simp only [next] at hs
  split at hs
  · rename_i x hx
    split at hs
    · rename_i g
      exact ⟨g.2.2.2, x, hx, g.2.1, g.2.2.1⟩
    · cases hs
  · cases hs

/-- P11's guard: a step closes Canceled outside the gate only where its work is judged
    dropped, and only an open implementation or deploy issue never asked of choi
    (`askedOfChoi`: a step once asked of choi closes Canceled only on his word, P9, and Done by
    its own completion, I1 or P8) and not withdrawn (P9: a deploy whose implementation closed Canceled). -/
theorem dropped_step_guard (c : Config) {p p' : Proj} {i : Nat} {d : Bool}
    (hs : next c p (.cancelStep i d) = some p') :
    d = true ∧ ∃ x, p.issues[i]? = some x ∧ x.isOpen = true ∧
      (x.kind = .impl ∨ x.kind.isDeploy = true) ∧ askedOfChoi p.issues i x.kind = false ∧
      withdrawn p.issues i x.kind = false := by
  simp only [next] at hs
  split at hs
  · rename_i x hx
    split at hs
    · rename_i g
      exact ⟨g.2.2.2.2.2, x, hx, g.2.2.1, g.2.1, g.2.2.2.1, g.2.2.2.2.1⟩
    · cases hs
  · cases hs

/-- A deploy issue is closed by a session — neither a merge (git) nor an answer closes it — either
    Done through its own `deployStep` event, or Canceled through its own `cancelGated` event (P9)
    or `cancelStep` event (P11), each the event naming its index. -/
theorem deploy_closed_by_own_event (c : Config) :
    ∀ {p : Proj} {h : List Ev}, Reach c p h →
      ∀ j x, p.issues[j]? = some x → x.kind.isDeploy = true → x.isOpen = false →
        x.closedBy = some .session ∧
          ((x.res = some .done ∧ ∃ eff ct, Ev.deployStep j eff ct true ∈ h) ∨
           (x.res = some .canceled ∧
             (Ev.cancelGated j true ∈ h ∨ Ev.cancelStep j true ∈ h))) := by
  intro p h hr
  induction hr with
  | init => simp [Proj.init]
  | @step p p' h e hr hs ih =>
    have ih' : ∀ j x, p.issues[j]? = some x → x.kind.isDeploy = true → x.isOpen = false →
        x.closedBy = some .session ∧
          ((x.res = some .done ∧ ∃ eff ct, Ev.deployStep j eff ct true ∈ h ++ [e]) ∨
           (x.res = some .canceled ∧
             (Ev.cancelGated j true ∈ h ++ [e] ∨ Ev.cancelStep j true ∈ h ++ [e]))) := by
      intro j x hx hd ho
      obtain ⟨hcb, hor⟩ := ih j x hx hd ho
      refine ⟨hcb, ?_⟩
      rcases hor with ⟨hres, eff, ct, hj⟩ | ⟨hres, hj | hj⟩
      · exact Or.inl ⟨hres, eff, ct, List.mem_append_left _ hj⟩
      · exact Or.inr ⟨hres, Or.inl (List.mem_append_left _ hj)⟩
      · exact Or.inr ⟨hres, Or.inr (List.mem_append_left _ hj)⟩
    cases e with
    | firstIssue k t =>
      simp only [next] at hs; step_cases
      intro j x hj hd ho
      cases j with
      | zero => simp at hj; subst hj; simp [Issue.new] at ho
      | succ n => simp at hj
    | createEmpty => simp only [next] at hs; step_cases; simp
    | attachIssue k s =>
      simp only [next] at hs; step_cases
      exact idx_append ih' (by simp [Issue.new])
    | mergeImpl i eff ct =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      exact idx_set ih' (by simp [g.2.1, Kind.isDeploy])
    | deployStep i eff ct a =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      have ha : a = true := g.2.2.2.2.1
      subst ha
      exact idx_set ih' (fun _ _ => ⟨rfl, Or.inl ⟨rfl, eff, ct, by simp⟩⟩)
    | cancelGated i w =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      have hw : w = true := g.2.2.2
      subst hw
      exact idx_set ih' (fun _ _ => ⟨rfl, Or.inr ⟨rfl, Or.inl (by simp)⟩⟩)
    | cancelStep i d =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      have hd : d = true := g.2.2.2.2.2
      subst hd
      exact idx_set ih' (fun _ _ => ⟨rfl, Or.inr ⟨rfl, Or.inr (by simp)⟩⟩)
    | closeOnEvidence i a =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      refine idx_set ih' ?_
      intro hd
      have hv := g.2.1
      cases hk : x.kind <;> simp_all [Kind.isVerif, Kind.isDeploy]
    | recordAnswer i r =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      refine idx_set ih' ?_
      intro hd
      have hca := g.2.1
      cases hk : x.kind <;> simp_all [Kind.isDeploy, Kind.isAct]
    | markDuplicate i o =>
      simp only [next] at hs; step_cases
      rename_i x _ _ _ g
      refine idx_set ih' ?_
      intro hd
      have hca := g.2.1
      cases hk : x.kind <;> simp_all [Kind.isDeploy, Kind.isAct]
    | closeCheck => simp only [next] at hs; step_cases; exact ih'
    | mergeCarryingChart => simp only [next] at hs; step_cases; exact ih'
    | parentClosesActs =>
      simp only [next] at hs; step_cases
      refine idx_map ?_
      intro j y hy hd
      have hna : y.kind.isAct = false := by
        rw [closeAct_kind] at hd
        cases hk : y.kind <;> simp_all [Kind.isDeploy, Kind.isAct]
      rw [closeAct_of_not_act hna] at hd ⊢
      exact ih' j y hy hd

/-- An implementation issue closes Done by git through its own `mergeImpl` event (I1), or
    Canceled by a session through its own `cancelGated` event on choi's recorded word (P9) or
    `cancelStep` event (P11, I6). -/
theorem impl_closed_by (c : Config) :
    ∀ {p : Proj} {h : List Ev}, Reach c p h →
      ∀ j x, p.issues[j]? = some x → x.kind = .impl → x.isOpen = false →
        (x.closedBy = some .git ∧ x.res = some .done ∧ ∃ eff ct, Ev.mergeImpl j eff ct ∈ h) ∨
        (x.closedBy = some .session ∧ x.res = some .canceled ∧
          (Ev.cancelGated j true ∈ h ∨ Ev.cancelStep j true ∈ h)) := by
  intro p h hr
  induction hr with
  | init => simp [Proj.init]
  | @step p p' h e hr hs ih =>
    have ih' : ∀ j x, p.issues[j]? = some x → x.kind = .impl → x.isOpen = false →
        (x.closedBy = some .git ∧ x.res = some .done ∧
          ∃ eff ct, Ev.mergeImpl j eff ct ∈ h ++ [e]) ∨
        (x.closedBy = some .session ∧ x.res = some .canceled ∧
          (Ev.cancelGated j true ∈ h ++ [e] ∨ Ev.cancelStep j true ∈ h ++ [e])) := by
      intro j x hx hk ho
      rcases ih j x hx hk ho with ⟨a, b, eff, ct, hj⟩ | ⟨a, b, hj | hj⟩
      · exact Or.inl ⟨a, b, eff, ct, List.mem_append_left _ hj⟩
      · exact Or.inr ⟨a, b, Or.inl (List.mem_append_left _ hj)⟩
      · exact Or.inr ⟨a, b, Or.inr (List.mem_append_left _ hj)⟩
    cases e with
    | firstIssue k t =>
      simp only [next] at hs; step_cases
      intro j x hj hk ho
      cases j with
      | zero => simp at hj; subst hj; simp [Issue.new] at ho
      | succ n => simp at hj
    | createEmpty => simp only [next] at hs; step_cases; simp
    | attachIssue k s =>
      simp only [next] at hs; step_cases
      exact idx_append ih' (by simp [Issue.new])
    | mergeImpl i eff ct =>
      simp only [next] at hs; step_cases
      exact idx_set ih' (fun _ _ => Or.inl ⟨rfl, rfl, eff, ct, by simp⟩)
    | deployStep i eff ct a =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      refine idx_set ih' ?_
      intro hk
      have hd := g.2.1
      cases hk' : x.kind <;> simp_all [Kind.isDeploy]
    | cancelGated i w =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      have hw : w = true := g.2.2.2
      subst hw
      exact idx_set ih' (fun _ _ => Or.inr ⟨rfl, rfl, Or.inl (by simp)⟩)
    | cancelStep i d =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      have hd : d = true := g.2.2.2.2.2
      subst hd
      exact idx_set ih' (fun _ _ => Or.inr ⟨rfl, rfl, Or.inr (by simp)⟩)
    | closeOnEvidence i a =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      refine idx_set ih' ?_
      intro hk
      have hv := g.2.1
      cases hk' : x.kind <;> simp_all [Kind.isVerif]
    | recordAnswer i r =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      refine idx_set ih' ?_
      intro hk
      have hca := g.2.1
      cases hk' : x.kind <;> simp_all [Kind.isAct]
    | markDuplicate i o =>
      simp only [next] at hs; step_cases
      rename_i x _ _ _ g
      refine idx_set ih' ?_
      intro hk
      have hca := g.2.1
      cases hk' : x.kind <;> simp_all [Kind.isAct]
    | closeCheck => simp only [next] at hs; step_cases; exact ih'
    | mergeCarryingChart => simp only [next] at hs; step_cases; exact ih'
    | parentClosesActs =>
      simp only [next] at hs; step_cases
      refine idx_map ?_
      intro j y hy hk
      have hna : y.kind.isAct = false := by
        rw [closeAct_kind] at hk
        simp [hk, Kind.isAct]
      rw [closeAct_of_not_act hna] at hk ⊢
      exact ih' j y hy hk

/-! ### Invariant 4 — a verification issue closes Done only on evidence -/

/-- A closed verification was closed by a session one of two ways, each through its own event
    (I5, P9): Done on its evidence, or Canceled through P9 (M1 rules). -/
theorem verif_closed_done_on_evidence_or_canceled (c : Config) :
    ∀ {p : Proj} {h : List Ev}, Reach c p h →
      ∀ j x, p.issues[j]? = some x → x.kind.isVerif = true → x.isOpen = false →
        x.closedBy = some .session ∧
          ((x.res = some .done ∧ x.evidenced = true ∧ Ev.closeOnEvidence j true ∈ h) ∨
           (x.res = some .canceled ∧ Ev.cancelGated j true ∈ h)) := by
  intro p h hr
  induction hr with
  | init => simp [Proj.init]
  | @step p p' h e hr hs ih =>
    have ih' : ∀ j x, p.issues[j]? = some x → x.kind.isVerif = true → x.isOpen = false →
        x.closedBy = some .session ∧
          ((x.res = some .done ∧ x.evidenced = true ∧ Ev.closeOnEvidence j true ∈ h ++ [e]) ∨
           (x.res = some .canceled ∧ Ev.cancelGated j true ∈ h ++ [e])) := by
      intro j x hx hv ho
      obtain ⟨hcb, hor⟩ := ih j x hx hv ho
      refine ⟨hcb, ?_⟩
      rcases hor with ⟨a, b, hj⟩ | ⟨a, hj⟩
      · exact Or.inl ⟨a, b, List.mem_append_left _ hj⟩
      · exact Or.inr ⟨a, List.mem_append_left _ hj⟩
    cases e with
    | firstIssue k t =>
      simp only [next] at hs; step_cases
      intro j x hj hv ho
      cases j with
      | zero => simp at hj; subst hj; simp [Issue.new] at ho
      | succ n => simp at hj
    | createEmpty => simp only [next] at hs; step_cases; simp
    | attachIssue k s =>
      simp only [next] at hs; step_cases
      exact idx_append ih' (by simp [Issue.new])
    | mergeImpl i eff ct =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      exact idx_set ih' (by simp [g.2.1, Kind.isVerif])
    | deployStep i eff ct a =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      refine idx_set ih' ?_
      intro hv
      have hd := g.2.1
      cases hk : x.kind <;> simp_all [Kind.isVerif, Kind.isDeploy]
    | closeOnEvidence i a =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      have ha : a = true := g.2.2.2.1
      subst ha
      exact idx_set ih' (fun _ _ => ⟨rfl, Or.inl ⟨rfl, rfl, by simp⟩⟩)
    | cancelGated i w =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      have hw : w = true := g.2.2.2
      subst hw
      exact idx_set ih' (fun _ _ => ⟨rfl, Or.inr ⟨rfl, by simp⟩⟩)
    | cancelStep i d =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      refine idx_set ih' ?_
      intro hv
      have hs' := g.2.1
      cases hk : x.kind <;> simp_all [Kind.isVerif, Kind.isDeploy]
    | recordAnswer i r =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      refine idx_set ih' ?_
      intro hv
      have hca := g.2.1
      cases hk : x.kind <;> simp_all [Kind.isVerif, Kind.isAct]
    | markDuplicate i o =>
      simp only [next] at hs; step_cases
      rename_i x _ _ _ g
      refine idx_set ih' ?_
      intro hv
      have hca := g.2.1
      cases hk : x.kind <;> simp_all [Kind.isVerif, Kind.isAct]
    | closeCheck => simp only [next] at hs; step_cases; exact ih'
    | mergeCarryingChart => simp only [next] at hs; step_cases; exact ih'
    | parentClosesActs =>
      simp only [next] at hs; step_cases
      refine idx_map ?_
      intro j y hy hv
      have hna : y.kind.isAct = false := by
        rw [closeAct_kind] at hv
        cases hk : y.kind <;> simp_all [Kind.isVerif, Kind.isAct]
      rw [closeAct_of_not_act hna] at hv ⊢
      exact ih' j y hy hv

/-! ## 2. M2 — Issue pair status

What `blockersDone` and `blockerCanceled` observe, and what M2 models beside M1, are the notes
under M2's table in `transitions.md`. M1's `blockerDone` reads which issue the named blocker is; a
verification withdrawn by a refusal or a canceled step (P9) is M1's `cancelGated`. -/

inductive VState | blocked | unblocked | held | closed | withdrawn | canceled
  deriving DecidableEq, Repr

structure Pair where
  blockersDone    : Bool
  blockerCanceled : Bool
  v               : VState
  evidenced       : Bool
  deriving DecidableEq, Repr

def Pair.init : Pair := ⟨false, false, .blocked, false⟩

inductive VEv
  | blockersDone                         -- I2: named blocker observed Done (I1 git or P8 session)
  | blockerCanceled                      -- I7: named blocker observed Canceled (P9 or P11)
  | take                                 -- I3 (session)
  | release                              -- I4 (session)
  | closeOnEvidence (allCriteria : Bool) -- I5 (session)
  | cancelOnWord (choiWord : Bool)       -- I8 (session, P9)
  | parentDone                           -- N3 (git): the parent of a sub-issue verification is Done
  deriving DecidableEq, Repr

def vnext (c : Config) (s : Pair) : VEv → Option Pair
  | .blockersDone =>
      if s.blockersDone = false ∧ s.blockerCanceled = false ∧ s.v = .blocked then
        some { s with blockersDone := true, v := .unblocked }
      else none
  | .blockerCanceled =>
      if s.blockersDone = false ∧ s.blockerCanceled = false ∧ s.v = .blocked then
        some { s with blockerCanceled := true, v := .withdrawn }
      else none
  | .take => if s.v = .unblocked then some { s with v := .held } else none
  | .release => if s.v = .held then some { s with v := .unblocked } else none
  | .closeOnEvidence a =>
      if s.v = .held ∧ a = true then some { s with v := .closed, evidenced := true } else none
  | .cancelOnWord w =>
      if s.v = .withdrawn ∧ w = true then some { s with v := .canceled } else none
  | .parentDone =>
      if c.verifAsSubIssue = true ∧ c.subIssueAutoClose = true ∧ s.v ≠ .closed ∧
          s.v ≠ .canceled
      then some { s with v := .closed } else none

inductive VReach (c : Config) : Pair → List VEv → Prop
  | init : VReach c Pair.init []
  | step {s s' : Pair} {h : List VEv} {e : VEv} :
      VReach c s h → vnext c s e = some s' → VReach c s' (h ++ [e])

/-- With no verification filed as a sub-issue, a verification past Blocked on the Done path saw
    its blocker Done, and a Closed one closed on evidence. -/
theorem verif_closes_on_evidence (c : Config) (hc : c.verifAsSubIssue = false) :
    ∀ {s : Pair} {h : List VEv}, VReach c s h →
      (s.v = .unblocked ∨ s.v = .held ∨ s.v = .closed → s.blockersDone = true) ∧
      (s.v = .closed → s.evidenced = true ∧ VEv.closeOnEvidence true ∈ h) := by
  intro s h hr
  induction hr with
  | init => simp [Pair.init]
  | @step s s' h e hr hs ih =>
    obtain ⟨ih1, ih2⟩ := ih
    cases e with
    | blockersDone =>
      simp only [vnext] at hs; split at hs
      · cases hs
        exact ⟨fun _ => rfl, fun hcl => by simp at hcl⟩
      · simp at hs
    | blockerCanceled =>
      simp only [vnext] at hs; split at hs
      · cases hs
        exact ⟨fun hv => by simp at hv, fun hcl => by simp at hcl⟩
      · simp at hs
    | take =>
      simp only [vnext] at hs; split at hs
      · rename_i hh; cases hs
        exact ⟨fun _ => ih1 (by simp [hh]), fun hcl => by simp at hcl⟩
      · simp at hs
    | release =>
      simp only [vnext] at hs; split at hs
      · rename_i hh; cases hs
        exact ⟨fun _ => ih1 (by simp [hh]), fun hcl => by simp at hcl⟩
      · simp at hs
    | closeOnEvidence a =>
      simp only [vnext] at hs; split at hs
      · rename_i hh; obtain ⟨hv, ha⟩ := hh; subst ha; cases hs
        exact ⟨fun _ => ih1 (by simp [hv]), fun _ => ⟨rfl, by simp⟩⟩
      · simp at hs
    | cancelOnWord w =>
      simp only [vnext] at hs; split at hs
      · cases hs
        exact ⟨fun hv => by simp at hv, fun hcl => by simp at hcl⟩
      · simp at hs
    | parentDone =>
      simp only [vnext] at hs; split at hs
      · rename_i hh; simp [hc] at hh
      · simp at hs

/-- A Withdrawn or Canceled verification saw its blocker Canceled (I7), and a Canceled one was
    cancelled on choi's recorded word (I8, P9). -/
theorem verif_canceled_on_word (c : Config) :
    ∀ {s : Pair} {h : List VEv}, VReach c s h →
      (s.v = .withdrawn ∨ s.v = .canceled → s.blockerCanceled = true) ∧
      (s.v = .canceled → VEv.cancelOnWord true ∈ h) := by
  intro s h hr
  induction hr with
  | init => simp [Pair.init]
  | @step s s' h e hr hs ih =>
    obtain ⟨ih1, ih2⟩ := ih
    cases e with
    | blockerCanceled =>
      simp only [vnext] at hs; split at hs
      · cases hs
        exact ⟨fun _ => rfl, fun hcl => by simp at hcl⟩
      · simp at hs
    | cancelOnWord w =>
      simp only [vnext] at hs; split at hs
      · rename_i hh; obtain ⟨hv, hw⟩ := hh; subst hw; cases hs
        exact ⟨fun _ => ih1 (Or.inl hv), fun _ => by simp⟩
      · simp at hs
    | blockersDone | take | release | parentDone =>
      simp only [vnext] at hs; split at hs
      · cases hs
        exact ⟨fun hv => by simp at hv, fun hcl => by simp at hcl⟩
      · simp at hs
    | closeOnEvidence a =>
      simp only [vnext] at hs; split at hs
      · cases hs
        exact ⟨fun hv => by simp at hv, fun hcl => by simp at hcl⟩
      · simp at hs

/-! ## 3. M3 — Signal routing -/

inductive Route | push | morningBrief | silent
  deriving DecidableEq, Repr

/-- One observed item. S2's `openChoiAct` is a fact (the issue is open and an act of choi);
    S2's `namesWaitingStep` and `stillPending`, and S3's `owesNow` and
    `liveSessionMoving`, are judgments opaque to the model: push forward is the morning brief's
    judgment, item by item (S3). S3's `aiwardPushes` is S2's route for the same issue
    (`owedItem`, where S3's exclusion lives). -/
inductive Item
  | choiActIssue (openChoiAct namesWaitingStep stillPending : Bool) -- S2
  | owed (owesNow liveSessionMoving aiwardPushes : Bool)           -- S3
  | project (active heldAny anyOpen : Bool)                         -- S6 (a)
  | closedHolding (closed anyOpen : Bool)                           -- S6 (b)
  deriving DecidableEq, Repr

/-- Where one observation goes. `route` classifies a single observation; S2's "once per state
    change" is the consumer's contract (aiward holds what it already pushed), so the same pending
    act observed twice routes to `.push` twice. -/
def route : Item → Route
  | .choiActIssue o n s => if o = true ∧ n = true ∧ s = true then .push else .silent
  | .owed o m a => if o = true ∧ m = false ∧ a = false then .morningBrief else .silent
  | .project a h o => if a = true ∧ h = true ∧ o = false then .morningBrief else .silent
  | .closedHolding c o => if c = true ∧ o = true then .morningBrief else .silent

/-- Push forward never pushes, whatever the brief judges. -/
theorem owed_never_pushes (o m a : Bool) : route (.owed o m a) ≠ .push := by
  cases o <;> cases m <;> cases a <;> simp [route]

theorem push_only_for_s2 (i : Item) (hp : route i = .push) :
    i = .choiActIssue true true true := by
  cases i with
  | choiActIssue o n s =>
    simp only [route] at hp; split at hp
    · rename_i hh; obtain ⟨h1, h2, h3⟩ := hh; subst h1; subst h2; subst h3; rfl
    · simp at hp
  | owed o m a => exact absurd hp (owed_never_pushes o m a)
  | project a h o => simp only [route] at hp; split at hp <;> simp at hp
  | closedHolding c o => simp only [route] at hp; split at hp <;> simp at hp

/-- The S3 item for something a promise owes, observed beside the S2 item `a` for the same
    issue: `aiwardPushes` is whether `a` pushes. -/
def owedItem (owesNow moving : Bool) (a : Item) : Item := .owed owesNow moving (route a == .push)

/-- An act issue aiward pushes (S2) is never also on push forward, whatever the brief judges. -/
theorem pushed_act_not_on_push_forward (o m : Bool) (a : Item) (hp : route a = .push) :
    route (owedItem o m a) = .silent := by
  unfold owedItem; rw [hp]; simp [route]

/-- The S2 observation of a chart question: one the session may not settle (`settled` false) that
    a named step (the close included) waits on is filed as a decision issue naming its decider,
    whoever decides it, and observed as that open issue, an act of choi only where choi decides
    (`choiDecides`). Any other question — one the session settles, or one no named step waits on
    — is no act issue; the decision comment that settles a question is outside the model.
    `stillPending` is S2's own judgment, an input apart from `settled`. In M1 the filing is
    `attachIssue (.decision choiDecides)`: `filed_decision_holds_open` proves that in the state
    just after the attach the close check fails. -/
def questionItem (choiDecides settled blocksNamedStep stillPending : Bool) : Item :=
  if settled = false ∧ blocksNamedStep = true then .choiActIssue choiDecides true stillPending
  else .choiActIssue false false false

/-- Where a chart question goes: its S2 item where that pushes, else the S3 item over it, whose
    `owesNow` and `moving` the morning brief judges. S3's exclusion of what aiward pushes lives
    in `owedItem` alone. -/
def fileQuestion (choiDecides settled blocksNamedStep stillPending owesNow moving : Bool) : Item :=
  let a := questionItem choiDecides settled blocksNamedStep stillPending
  if route a = .push then a else owedItem owesNow moving a

/-- Once filed and still pending under S2's judgment, a blocking decision of choi's pushes (S2). -/
theorem filed_blocking_decision_pushes (o m : Bool) :
    route (fileQuestion true false true true o m) = .push := by
  simp [fileQuestion, questionItem, route]

/-- A filed decision S2 judges no longer pending (the PR or the holding session records the
    answer) does not push; it stays under the push-forward judgment (S3). -/
theorem filed_answered_decision_to_push_forward (o m : Bool) :
    fileQuestion true false true false o m = .owed o m false := by
  simp [fileQuestion, questionItem, owedItem, route]

/-- An unsettled question naming choi that blocks no named step stays a chart question: what
    reaches choi from it is the push-forward judgment (S3). -/
theorem nonblocking_choi_question_to_push_forward (p o m : Bool) :
    fileQuestion true false false p o m = .owed o m false := by
  simp [fileQuestion, questionItem, owedItem, route]

/-- A blocking question another decider holds is filed as a decision issue, which holds the close
    (`filed_decision_holds_open`) and does not push (S2 is choi's); it stays under the
    push-forward judgment (S3). -/
theorem filed_other_decider_to_push_forward (p o m : Bool) :
    fileQuestion false false true p o m = .owed o m false := by
  simp [fileQuestion, questionItem, owedItem, route]

/-- The S2 item the issue at index `i` yields: open and an act of choi, with the two judgments S2
    reads (a step names it as what it waits on; it is still pending). -/
def choiActItem (p : Proj) (i : Nat) (namesWaitingStep stillPending : Bool) : Item :=
  match p.issues[i]? with
  | some x => .choiActIssue (x.isOpen && x.kind.isChoiAct) namesWaitingStep stillPending
  | none => .choiActIssue false namesWaitingStep stillPending

/-- Linking S2 to M1: an open act of choi in the project that a step waits on and that is still
    pending pushes. -/
theorem open_choi_act_issue_pushes (p : Proj) (i : Nat) {x : Issue} (hx : p.issues[i]? = some x)
    (ho : x.isOpen = true) (hk : x.kind.isChoiAct = true) :
    route (choiActItem p i true true) = .push := by
  simp [choiActItem, hx, ho, hk, route]

/-- The S2 item an open decision issue yields, under the judgment that a step waits on it, is the
    S2 item of a blocking question of the same decider, for either pending judgment: the filing
    and the observation of the filed issue route alike. -/
theorem filed_question_is_choi_act_item (p : Proj) (i : Nat) (b pending : Bool) {x : Issue}
    (hx : p.issues[i]? = some x) (hk : x.kind = .decision b) (ho : x.isOpen = true) :
    choiActItem p i true pending = questionItem b false true pending := by
  simp [choiActItem, questionItem, hx, hk, ho, Kind.isChoiAct]

/-- Filing a blocking question in M1 (`attachIssue (.decision b)`): in the state just after the
    decision attaches, the close check cannot fire, whoever decides it; and where choi decides it,
    under S2's judgments that a step waits on it and that it is still pending, the filed issue
    pushes (S2). That it pushes only under those judgments is `push_only_for_s2`;
    `open_choi_act_issue_pushes` is the push for any open act of choi. -/
theorem filed_decision_holds_open (c : Config) {p p' : Proj} {b : Bool}
    (hs : next c p (.attachIssue (.decision b) true) = some p') :
    next c p' .closeCheck = none ∧
      (b = true → route (choiActItem p' p.issues.length true true) = .push) := by
  simp only [next] at hs
  split at hs
  · cases hs
    constructor
    · simp only [next]
      split
      · rename_i g
        have hall := g.2.2
        simp [Issue.new] at hall
      · rfl
    · intro hb; subst hb
      exact open_choi_act_issue_pushes (x := Issue.new (.decision true)) _ _ (by simp)
        (by simp [Issue.new]) (by simp [Issue.new, Kind.isChoiAct])
  · cases hs

/-- The S6 (a) item a project yields. -/
def projectItem (p : Proj) : Item :=
  .project (p.st == .active) (!p.issues.isEmpty) (p.issues.any (·.isOpen))

/-- Linking M3 to M1: S6 (a) flags only a project on which the session's `closeCheck` would fire
    — the off-session close, which S6 sends to the morning brief as a closable project. Together
    with `closable_flagged_by_s6`, under a compliant config, S6 (a) flags exactly those
    projects. -/
theorem s6_flags_closable (c : Config) (p : Proj) (hp : route (projectItem p) = .morningBrief) :
    (next c p .closeCheck).isSome = true := by
  simp only [projectItem, route] at hp
  split at hp
  · rename_i hh
    obtain ⟨ha, hn, ho⟩ := hh
    simp only [next]
    have ha' : p.st = .active := by simpa using ha
    have hn' : p.issues ≠ [] := by simpa [List.isEmpty_iff] using hn
    have ho' : p.issues.all (fun y => !y.isOpen) = true := by
      simp only [List.all_eq_true]; intro x hx
      have : ¬ (p.issues.any (·.isOpen) = true) := by simp [ho]
      simp only [List.any_eq_true, not_exists, not_and] at this
      simpa using this x hx
    simp [ha', hn', ho']
  · simp at hp

/-- The converse of `s6_flags_closable` under a compliant config: every project on which
    `closeCheck` would fire is flagged by S6 (a). -/
theorem closable_flagged_by_s6 (c : Config) (hc : c.compliant) (p : Proj)
    (h : (next c p .closeCheck).isSome = true) : route (projectItem p) = .morningBrief := by
  obtain ⟨_, _, _, h4, _⟩ := hc
  simp only [next] at h
  split at h
  · rename_i g
    obtain ⟨ha, hn, hall⟩ := g
    have hn' : p.issues ≠ [] := by simpa [h4] using hn
    have hany : p.issues.any (·.isOpen) = false := by
      simp only [List.all_eq_true] at hall
      cases hq : p.issues.any (·.isOpen) with
      | false => rfl
      | true =>
        simp only [List.any_eq_true] at hq
        obtain ⟨x, hx, ho⟩ := hq
        have := hall x hx
        simp [ho] at this
    simp [projectItem, route, ha, hany, hn']
  · simp at h

/-- The S6 (b) item a project yields: closed and holding an open issue. -/
def closedHoldingItem (p : Proj) : Item :=
  .closedHolding (p.st == .closed) (p.issues.any (·.isOpen))

/-- Under a compliant config S6 (b) never fires on a reachable project: a session's close holds no
    open issue (`closed_invariant`), and an attach reopens (P5). -/
theorem closed_holding_silent_under_compliant (c : Config) (hc : c.compliant) {p : Proj}
    {h : List Ev} (hr : Reach c p h) : route (closedHoldingItem p) = .silent := by
  have hcl := (closed_invariant c hc hr).2
  by_cases hs : p.st = .closed
  · obtain ⟨_, hall⟩ := hcl hs
    have hany : p.issues.any (·.isOpen) = false := by
      cases hq : p.issues.any (·.isOpen) with
      | false => rfl
      | true =>
        simp only [List.any_eq_true] at hq
        obtain ⟨x, hx, ho⟩ := hq
        simp [hall x hx] at ho
    simp [closedHoldingItem, route, hany]
  · simp [closedHoldingItem, route, hs]

/-! ## 4. Runs and non-vacuity -/

def run (c : Config) (h : List Ev) : Option Proj :=
  h.foldl (fun o e => o.bind (fun p => next c p e)) (some Proj.init)

theorem reach_of_fold (c : Config) :
    ∀ (h h0 : List Ev) (o : Option Proj), (∀ q, o = some q → Reach c q h0) →
      ∀ p, h.foldl (fun o e => o.bind (fun p => next c p e)) o = some p → Reach c p (h0 ++ h) := by
  intro h
  induction h with
  | nil => intro h0 o ho p hp; simpa using ho p hp
  | cons e t ih =>
    intro h0 o ho p hp
    simp only [List.foldl_cons] at hp
    have := ih (h0 ++ [e]) (o.bind (fun p => next c p e)) (by
      intro q hq
      cases o with
      | none => simp at hq
      | some r => simp at hq; exact Reach.step (ho r rfl) hq) p hp
    simpa using this

theorem reach_of_run (c : Config) (h : List Ev) (p : Proj) (hp : run c h = some p) :
    Reach c p h := by
  have := reach_of_fold c h [] (some Proj.init) (by intro q hq; cases hq; exact Reach.init) p hp
  simpa using this

theorem exists_reach_of_run {α : Type} (c : Config) (h : List Ev) (f : Proj → α) (a : α)
    (hr : (run c h).map f = some a) : ∃ p, Reach c p h ∧ f p = a := by
  cases hq : run c h with
  | none => rw [hq] at hr; simp at hr
  | some p => rw [hq] at hr; simp at hr; exact ⟨p, reach_of_run c h p hq, hr⟩

def ruleConfig : Config := ⟨false, false, false, false, false, false, false⟩

theorem rule_config_compliant : ruleConfig.compliant := by
  simp [Config.compliant, ruleConfig]

/-- Some history closes a promise with no event carrying a decider's word in it, choi's included
    (P4: closing needs no act of choi). -/
theorem close_needs_no_choi_act :
    ∃ p h, Reach ruleConfig p h ∧ p.st = .closed ∧ ∀ e ∈ h, e.carriesDecidersWord = false := by
  let h := [Ev.firstIssue .impl true, .mergeImpl 0 .none false, .closeCheck]
  obtain ⟨p, hr, hp⟩ := exists_reach_of_run ruleConfig h Proj.st .closed (by decide)
  exact ⟨p, h, hr, hp, by decide⟩

/-- Happy path with a reopen: an implementation, its verification and choi's go-ahead; a session
    records choi's approval, the production merge lands, verification closes on evidence, the
    project closes on its own; a serving issue attaches and reopens it; it closes again. -/
def happy : List Ev :=
  [.firstIssue .impl true, .attachIssue (.verif 0) true, .attachIssue (.goAhead 0) true,
   .recordAnswer 2 .done, .mergeImpl 0 .prod false, .closeOnEvidence 1 true, .closeCheck,
   .attachIssue .impl true, .mergeImpl 3 .none false, .closeCheck]

theorem rule_happy_path_with_reopen :
    ∃ p, Reach ruleConfig p happy ∧ p.st = .closed ∧ p.issues.length = 4 :=
  exists_reach_of_run ruleConfig happy (fun p => (p.st, p.issues.length)) (.closed, 4) (by decide)
    |>.elim fun p ⟨hr, hp⟩ => ⟨p, hr, by simp_all, by simp_all⟩

theorem happy_path_reopens :
    ∃ p, Reach ruleConfig p (happy.take 8) ∧ p.st = .active := by
  obtain ⟨p, hr, hp⟩ :=
    exists_reach_of_run ruleConfig (happy.take 8) Proj.st .active (by decide)
  exact ⟨p, hr, hp⟩

/-- P4: the happy path closes Completed, both times. -/
theorem happy_path_closes_completed :
    (∃ p, Reach ruleConfig p (happy.take 7) ∧ terminal p = some .completed) ∧
    ∃ p, Reach ruleConfig p happy ∧ terminal p = some .completed :=
  ⟨exists_reach_of_run ruleConfig _ terminal (some .completed) (by decide),
   exists_reach_of_run ruleConfig _ terminal (some .completed) (by decide)⟩

/-- With the step's go-ahead filed and still open, the production merge cannot occur. -/
theorem prod_merge_blocked_by_open_go_ahead :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
      .mergeImpl 0 .prod false] = none := by decide

/-- With no go-ahead filed for the step and no contract, the production merge cannot occur. -/
theorem prod_merge_blocked_with_no_go_ahead :
    run ruleConfig [.firstIssue .impl true, .mergeImpl 0 .prod false] = none := by decide

/-- P7: with no go-ahead filed, a contract that lets the step proceed admits the production
    merge. -/
theorem contract_admits_unfiled_prod_merge :
    run ruleConfig [.firstIssue .impl true, .mergeImpl 0 .prod true] ≠ none := by decide

/-- P7: a filed go-ahead decides whatever contract covers the step: open, or Canceled, it blocks
    the merge. -/
theorem contract_does_not_override_filed_go_ahead :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
      .mergeImpl 0 .prod true] = none ∧
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
      .recordAnswer 1 .canceled, .mergeImpl 0 .none true] = none := by decide

/-- S6 (a) is reachable: the state just before the session's `closeCheck` is flagged. -/
theorem s6_reachable :
    ∃ p, Reach ruleConfig p (happy.take 6) ∧ route (projectItem p) = .morningBrief :=
  exists_reach_of_run ruleConfig (happy.take 6) (fun p => route (projectItem p)) .morningBrief
    (by decide)

/-- P8 happy path: the merge reaches no production; a deploy ladder step, its go-ahead (a session
    records choi's approval) and a verification blocked by the deploy follow; the project closes
    on its own once the verification closes on evidence. -/
def deployRun : List Ev :=
  [.firstIssue .impl true, .attachIssue (.deploy 0) true, .attachIssue (.verif 1) true,
   .attachIssue (.goAhead 1) true, .mergeImpl 0 .none false, .recordAnswer 3 .done,
   .deployStep 1 .prod false true, .closeOnEvidence 2 true, .closeCheck]

theorem rule_deploy_path :
    ∃ p, Reach ruleConfig p deployRun ∧ p.st = .closed ∧ p.issues.length = 4 :=
  exists_reach_of_run ruleConfig deployRun (fun p => (p.st, p.issues.length)) (.closed, 4)
    (by decide) |>.elim fun p ⟨hr, hp⟩ => ⟨p, hr, by simp_all, by simp_all⟩

/-- With the deploy step's go-ahead filed and still open, the production deploy cannot occur. -/
theorem prod_deploy_blocked_by_open_go_ahead :
    run ruleConfig (deployRun.take 5 ++ [.deployStep 1 .prod false true]) = none := by decide

/-- With its go-ahead closed Done, the deploy step still waits for the implementation merge;
    `deploy_after_impl_closed` states this for every deploy step. -/
theorem deploy_blocked_before_merge :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.deploy 0) true,
      .attachIssue (.goAhead 1) true, .recordAnswer 2 .done, .deployStep 1 .prod false true]
      = none := by
  decide

/-- P7: a decision closes Done on its recorded answer, and the project then closes once the
    implementation merges. -/
theorem answered_decision_lets_project_close :
    ∃ p, Reach ruleConfig p [.firstIssue .impl true, .attachIssue (.decision true) true,
      .recordAnswer 1 .done, .mergeImpl 0 .none false, .closeCheck] ∧ p.st = .closed :=
  exists_reach_of_run ruleConfig _ Proj.st .closed (by decide)

/-- P7: a decision's answer is recorded Done; it does not close Canceled. -/
theorem decision_answer_is_done :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.decision true) true,
      .recordAnswer 1 .canceled] = none := by decide

/-- The ladder-ordering convention (M1 rules) is not enforced by a transition: where the last
    implementation merged was the project's last open issue and the session runs P4's
    `closeCheck` in the same pass, a ladder issue attached after that merge finds the project
    closed and reopens it (P5). -/
def lateLadder : List Ev :=
  [.firstIssue .impl true, .mergeImpl 0 .none false, .closeCheck, .attachIssue (.verif 0) true]

theorem ladder_order_is_convention :
    (∃ p, Reach ruleConfig p (lateLadder.take 3) ∧ p.st = .closed) ∧
      ∃ q, Reach ruleConfig q lateLadder ∧ q.st = .active :=
  ⟨exists_reach_of_run ruleConfig _ Proj.st .closed (by decide),
   exists_reach_of_run ruleConfig _ Proj.st .active (by decide)⟩

/-- The deploy-blocker rule (M1 rules, I2) is a rule no transition enforces: a verification that
    names the implementation instead of its deploy issue closes on "evidence" while the deploy is
    still open. -/
def deployBlockerSkipped : List Ev :=
  [.firstIssue .impl true, .attachIssue (.deploy 0) true, .attachIssue (.verif 0) true,
   .mergeImpl 0 .none false, .closeOnEvidence 2 true]

theorem deploy_blocker_is_convention :
    ∃ p, Reach ruleConfig p deployBlockerSkipped ∧
      p.issues.any (fun y => y.kind.isDeploy && y.isOpen) = true ∧
      p.issues.any (fun y => y.kind.isVerif && !y.isOpen) = true :=
  exists_reach_of_run ruleConfig deployBlockerSkipped
    (fun p => (p.issues.any (fun y => y.kind.isDeploy && y.isOpen),
               p.issues.any (fun y => y.kind.isVerif && !y.isOpen))) (true, true) (by decide)
    |>.elim fun p ⟨hr, hp⟩ => ⟨p, hr, by simp_all, by simp_all⟩

/-- choi refuses the implementation's go-ahead; the implementation and its verification stay
    open. -/
def refusedRun : List Ev :=
  [.firstIssue .impl true, .attachIssue (.verif 0) true, .attachIssue (.goAhead 0) true,
   .recordAnswer 2 .canceled]

/-- P9 admits cancelling a deploy whose own go-ahead choi refused, on choi's word. -/
theorem refused_deploy_cancellable :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.deploy 0) true,
      .attachIssue (.goAhead 1) true, .mergeImpl 0 .none false, .recordAnswer 2 .canceled,
      .cancelGated 1 true] ≠ none := by decide

/-- In `refusedRun`'s state, with its gated issues open, the close check fails. -/
theorem refused_project_cannot_close :
    run ruleConfig (refusedRun ++ [.closeCheck]) = none := by decide

/-- P9: cancelling the refused implementation makes its verification cancellable; once both
    are cancelled the close check closes the project, Canceled: nothing of it landed (P4). -/
theorem cancelled_refused_project_closes_canceled :
    ∃ q, Reach ruleConfig q
      (refusedRun ++ [.cancelGated 0 true, .cancelGated 1 true, .closeCheck]) ∧
      terminal q = some .canceled :=
  exists_reach_of_run ruleConfig _ terminal (some .canceled) (by decide)

/-- P5 from a Canceled close: a serving implementation attaches and reopens the project, merges,
    and the project closes again, Completed. -/
theorem canceled_close_reopens_and_completes :
    ∃ q, Reach ruleConfig q
      (refusedRun ++ [.cancelGated 0 true, .cancelGated 1 true, .closeCheck,
        .attachIssue .impl true, .mergeImpl 3 .none false, .closeCheck]) ∧
      terminal q = some .completed :=
  exists_reach_of_run ruleConfig _ terminal (some .completed) (by decide)

/-- With the refused implementation cancelled, its verification stays open for choi's next word,
    and the close check fails. -/
theorem refused_dependent_stays_open :
    ∃ p, Reach ruleConfig p (refusedRun ++ [.cancelGated 0 true]) ∧
      p.issues.map (·.isOpen) = [false, true, false] ∧ next ruleConfig p .closeCheck = none :=
  exists_reach_of_run ruleConfig _ (fun p => (p.issues.map (·.isOpen), next ruleConfig p .closeCheck))
    ([false, true, false], none) (by decide)
    |>.elim fun p ⟨hr, hp⟩ => ⟨p, hr, by simp_all, by simp_all⟩

/-- choi refuses the implementation's go-ahead and the implementation is cancelled; the deploy
    after it stays open for choi's next word. -/
theorem deploy_alone_stays_open :
    ∃ p, Reach ruleConfig p [.firstIssue .impl true, .attachIssue (.deploy 0) true,
      .attachIssue (.goAhead 0) true, .recordAnswer 2 .canceled, .cancelGated 0 true] ∧
      p.issues.map (·.isOpen) = [false, true, false] ∧ next ruleConfig p .closeCheck = none :=
  exists_reach_of_run ruleConfig _ (fun p => (p.issues.map (·.isOpen), next ruleConfig p .closeCheck))
    ([false, true, false], none) (by decide)
    |>.elim fun p ⟨hr, hp⟩ => ⟨p, hr, by simp_all, by simp_all⟩

/-- P9's cascade on a deploy: once the refused implementation is cancelled, the deploy after it
    can be cancelled on choi's word. -/
theorem deploy_after_cancelled_impl_cancellable :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.deploy 0) true,
      .attachIssue (.goAhead 0) true, .recordAnswer 2 .canceled, .cancelGated 0 true,
      .cancelGated 1 true] ≠ none := by decide

/-- choi refuses the implementation's go-ahead, the implementation and the deploy after it are
    cancelled, and the verification blocked by the deploy is the only open gated issue. -/
def verificationAlone : List Ev :=
  [.firstIssue .impl true, .attachIssue (.deploy 0) true, .attachIssue (.verif 1) true,
   .attachIssue (.goAhead 0) true, .recordAnswer 3 .canceled, .cancelGated 0 true,
   .cancelGated 1 true]

/-- That verification stays open for choi's next word, and the close check fails. -/
theorem verification_alone_stays_open :
    ∃ p, Reach ruleConfig p verificationAlone ∧
      p.issues.map (·.isOpen) = [false, false, true, false] ∧
      next ruleConfig p .closeCheck = none :=
  exists_reach_of_run ruleConfig verificationAlone
    (fun p => (p.issues.map (·.isOpen), next ruleConfig p .closeCheck))
    ([false, false, true, false], none) (by decide)
    |>.elim fun p ⟨hr, hp⟩ => ⟨p, hr, by simp_all, by simp_all⟩

/-- P9 cancels that verification once its deploy blocker is Canceled, and the project then
    closes. -/
theorem deploy_withdrawn_verification_cancels :
    ∃ p, Reach ruleConfig p (verificationAlone ++ [.cancelGated 2 true, .closeCheck]) ∧
      p.st = .closed :=
  exists_reach_of_run ruleConfig _ Proj.st .closed (by decide)

/-- P9 on an implementation: with its go-ahead open (no refusal), it cannot be cancelled on
    choi's word. P9's guard is `cancel_step_guard`; a drop (P11) passes `dropped_step_guard`. -/
theorem cancel_needs_refusal :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true, .cancelGated 0 true]
      = none := by decide

/-- P9 on the refused implementation of `refusedRun`: without choi's recorded word it cannot be
    cancelled. P9's guard is `cancel_step_guard`; a drop (P11) cannot reach it either
    (`asked_or_withdrawn_step_not_dropped`). -/
theorem cancel_needs_choi_word :
    run ruleConfig (refusedRun ++ [.cancelGated 0 false]) = none := by decide

/-- P9 reads the issue's own step: in this run a refusal of another implementation's step does
    not withdraw this one. -/
theorem unrelated_refusal_cannot_cancel :
    run ruleConfig [.firstIssue .impl true, .attachIssue .impl true,
      .attachIssue (.goAhead 0) true, .recordAnswer 2 .canceled, .cancelGated 1 true] = none := by
  decide

/-- P9 on a deploy: with no refusal of its step and its implementation merged, a deploy cannot be
    cancelled, even on choi's word. -/
theorem deploy_cancel_needs_refusal :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.deploy 0) true,
      .mergeImpl 0 .none false, .cancelGated 1 true] = none := by decide

/-- P9 on a verification: with its blocker open, and with its blocker merged, the verification
    cannot be cancelled, even on choi's word. -/
theorem verif_cancel_needs_canceled_blocker :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.verif 0) true,
      .cancelGated 1 true] = none ∧
    run ruleConfig [.firstIssue .impl true, .attachIssue (.verif 0) true,
      .mergeImpl 0 .none false, .cancelGated 1 true] = none := by decide

/-- I2: with its blocker open, and with its blocker cancelled, a verification cannot close on
    evidence. -/
theorem verification_waits_for_done_blocker :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.verif 0) true,
      .closeOnEvidence 1 true] = none ∧
    run ruleConfig (refusedRun ++ [.cancelGated 0 true, .closeOnEvidence 1 true]) = none := by
  decide

/-- P11, I6: an implementation whose work is dropped closes Canceled outside the gate; the deploy
    after it and the verification blocked by the deploy stay open for choi's next word. -/
def droppedImpl : List Ev :=
  [.firstIssue .impl true, .attachIssue (.deploy 0) true, .attachIssue (.verif 1) true,
   .cancelStep 0 true]

theorem dropped_step_holds_gated_open :
    ∃ p, Reach ruleConfig p droppedImpl ∧ p.issues.map (·.isOpen) = [false, true, true] ∧
      next ruleConfig p .closeCheck = none :=
  exists_reach_of_run ruleConfig _ (fun p => (p.issues.map (·.isOpen), next ruleConfig p .closeCheck))
    ([false, true, true], none) (by decide)
    |>.elim fun p ⟨hr, hp⟩ => ⟨p, hr, by simp_all, by simp_all⟩

/-- P9 after P11: without choi's word the gated deploy is not cancelled; on his word the deploy
    and then the verification are cancelled, and the project closes Canceled. -/
theorem dropped_step_gated_cancel_on_word :
    run ruleConfig (droppedImpl ++ [.cancelGated 1 false]) = none ∧
    ∃ p, Reach ruleConfig p
      (droppedImpl ++ [.cancelGated 1 true, .cancelGated 2 true, .closeCheck]) ∧
      terminal p = some .canceled :=
  ⟨by decide, exists_reach_of_run ruleConfig _ terminal (some .canceled) (by decide)⟩

/-- P11: a step is not dropped without the judgment that its work is dropped. -/
theorem drop_needs_dropped :
    run ruleConfig [.firstIssue .impl true, .cancelStep 0 false] = none := by decide

/-- P11 does not reach a step asked of choi or withdrawn: neither the refused
    implementation of `refusedRun`, nor the deploy `droppedImpl`'s dropped implementation
    withdrew, nor a deploy whose implementation's go-ahead choi refused, nor an implementation
    whose go-ahead is pending, nor a refused implementation re-asked. -/
theorem asked_or_withdrawn_step_not_dropped :
    run ruleConfig (refusedRun ++ [.cancelStep 0 true]) = none ∧
      run ruleConfig (droppedImpl ++ [.cancelStep 1 true]) = none ∧
      run ruleConfig [.firstIssue .impl true, .attachIssue (.deploy 0) true,
        .attachIssue (.goAhead 0) true, .recordAnswer 2 .canceled, .cancelStep 1 true] = none ∧
      run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
        .cancelStep 0 true] = none ∧
      run ruleConfig (refusedRun ++ [.attachIssue (.goAhead 0) true, .cancelStep 0 true])
        = none := by
  decide

/-- M2 under the rule (I2–I5): from `Pair.init`, the named blocker is observed Done, a session
    takes the verification, and it closes on evidence. -/
theorem verif_pair_closes_under_rule :
    VReach ruleConfig ⟨true, false, .closed, true⟩
      [.blockersDone, .take, .closeOnEvidence true] := by
  have h1 : VReach ruleConfig ⟨true, false, .unblocked, false⟩ [.blockersDone] :=
    VReach.step (h := []) VReach.init (by decide)
  have h2 : VReach ruleConfig ⟨true, false, .held, false⟩ [.blockersDone, .take] :=
    VReach.step (h := [.blockersDone]) h1 (by decide)
  exact VReach.step (h := [.blockersDone, .take]) h2 (by decide)

/-- I4: a released verification returns to Unblocked, so the next session can take it again. -/
theorem release_returns_to_unblocked :
    VReach ruleConfig ⟨true, false, .held, false⟩ [.blockersDone, .take, .release, .take] := by
  have h1 : VReach ruleConfig ⟨true, false, .unblocked, false⟩ [.blockersDone] :=
    VReach.step (h := []) VReach.init (by decide)
  have h2 : VReach ruleConfig ⟨true, false, .held, false⟩ [.blockersDone, .take] :=
    VReach.step (h := [.blockersDone]) h1 (by decide)
  have h3 : VReach ruleConfig ⟨true, false, .unblocked, false⟩ [.blockersDone, .take, .release] :=
    VReach.step (h := [.blockersDone, .take]) h2 (by decide)
  exact VReach.step (h := [.blockersDone, .take, .release]) h3 (by decide)

/-- I7, I8: the named blocker is observed Canceled, the verification is Withdrawn, and on choi's
    recorded word it is Canceled. -/
theorem verif_pair_withdrawn_then_canceled :
    VReach ruleConfig ⟨false, true, .canceled, false⟩ [.blockerCanceled, .cancelOnWord true] := by
  have h1 : VReach ruleConfig ⟨false, true, .withdrawn, false⟩ [.blockerCanceled] :=
    VReach.step (h := []) VReach.init (by decide)
  exact VReach.step (h := [.blockerCanceled]) h1 (by decide)

/-- Pins the model's current reading of an open case (transitions.md, Open): after a refused step
    is cancelled and choi re-asks, P9 can still cancel the leftover verification withdrawn by the
    cancelled blocker. -/
theorem reask_after_partial_cancel_still_cancels :
    run ruleConfig
      (refusedRun ++ [.cancelGated 0 true, .attachIssue (.goAhead 0) true, .cancelGated 1 true])
      ≠ none := by decide

/-- A trace for an open case (transitions.md, Open). -/
def lateRefusalDeploy : List Ev :=
  [.firstIssue .impl true, .attachIssue (.deploy 0) true, .attachIssue (.verif 1) true,
   .attachIssue (.goAhead 1) true, .mergeImpl 0 .none false, .attachIssue (.goAhead 0) true,
   .recordAnswer 4 .canceled, .recordAnswer 3 .done]

/-- Pins the model's current reading of an open case (transitions.md, Open). -/
theorem late_refusal_deploy_still_deploys :
    run ruleConfig (lateRefusalDeploy ++ [.cancelGated 1 true]) = none ∧
    run ruleConfig (lateRefusalDeploy ++ [.deployStep 1 .prod false true]) ≠ none := by
  decide

/-- A trace for an open case (transitions.md, Open). -/
def refusedDeployBeforeMerge : List Ev :=
  [.firstIssue .impl true, .attachIssue (.deploy 0) true, .attachIssue (.verif 1) true,
   .attachIssue (.goAhead 1) true, .recordAnswer 3 .canceled, .cancelGated 1 true,
   .cancelGated 2 true]

/-- Pins the model's current reading of an open case (transitions.md, Open). -/
theorem refused_deploy_leaves_impl :
    ∃ p, Reach ruleConfig p refusedDeployBeforeMerge ∧ p.st = .active ∧
      (p.issues[0]?).map (·.isOpen) = some true ∧
      next ruleConfig p (.cancelGated 0 true) = none ∧
      next ruleConfig p (.cancelStep 0 true) ≠ none ∧
      next ruleConfig p .closeCheck = none ∧
      route (projectItem p) = .silent := by
  obtain ⟨p, hr, hp⟩ := exists_reach_of_run ruleConfig refusedDeployBeforeMerge
    (fun p => (p.st, (p.issues[0]?).map (·.isOpen), (next ruleConfig p (.cancelGated 0 true)).isNone,
      (next ruleConfig p (.cancelStep 0 true)).isSome,
      (next ruleConfig p .closeCheck).isNone, route (projectItem p)))
    (.active, some true, true, true, true, .silent) (by decide)
  simp only [Prod.mk.injEq] at hp
  obtain ⟨hst, h0, hcg, hcs, hcc, hpj⟩ := hp
  exact ⟨p, hr, hst, h0, Option.isNone_iff_eq_none.mp hcg, Option.isSome_iff_ne_none.mp hcs,
    Option.isNone_iff_eq_none.mp hcc, hpj⟩

/-- Traces for an open case (transitions.md, Open). -/
def supersededGoAhead : List Ev :=
  [.firstIssue .impl true, .attachIssue (.goAhead 0) true, .attachIssue (.goAhead 0) true,
   .recordAnswer 2 .done, .mergeImpl 0 .prod false]

def lateGoAhead : List Ev :=
  [.firstIssue .impl true, .mergeImpl 0 .none false, .attachIssue (.goAhead 0) true]

def orphanDecision : List Ev :=
  [.firstIssue .impl true, .attachIssue (.decision true) true, .mergeImpl 0 .none false]

/-- S2 under the judgment that no step waits on an act of choi is silent, for either pending
    judgment. -/
theorem unwaited_choi_act_silent (p : Proj) (i : Nat) (b : Bool) :
    route (choiActItem p i false b) = .silent := by
  unfold choiActItem
  split <;> simp [route]

/-- Pins the model's current reading of an open case (transitions.md, Open). The orphan act at
    index 1 is an open act of choi, and with no step waiting on it S2 is silent for either pending
    judgment; S6 is silent; what reaches choi is the push-forward judgment. -/
theorem orphan_decision_holds_project_silently :
    ∃ p, Reach ruleConfig p orphanDecision ∧ p.st = .active ∧
      (next ruleConfig p .closeCheck).isNone = true ∧
      route (projectItem p) = .silent ∧
      ∀ b, choiActItem p 1 false b = .choiActIssue true false b ∧
        route (choiActItem p 1 false b) = .silent := by
  obtain ⟨p, hr, hp⟩ := exists_reach_of_run ruleConfig orphanDecision
    (fun p => (p.st, (next ruleConfig p .closeCheck).isNone, route (projectItem p),
      choiActItem p 1 false true, choiActItem p 1 false false))
    (.active, true, .silent, .choiActIssue true false true,
      .choiActIssue true false false) (by decide)
  simp only [Prod.mk.injEq] at hp
  refine ⟨p, hr, hp.1, hp.2.1, hp.2.2.1, fun b => ⟨?_, unwaited_choi_act_silent p 1 b⟩⟩
  cases b
  · exact hp.2.2.2.2
  · exact hp.2.2.2.1

/-- A trace for an open case (transitions.md, Open): the implementation merges with no
    production effect, and its verification is no longer needed. -/
def unneededVerification : List Ev :=
  [.firstIssue .impl true, .attachIssue (.verif 0) true, .mergeImpl 0 .none false]

/-- Pins the model's current reading of an open case (transitions.md, Open). With its blocker
    closed Done, the verification closes only on evidence (I5): P9 needs a Canceled blocker and
    P11 takes no verification, so the project stays Active and S6 is silent; what reaches choi
    is the push-forward judgment. -/
theorem unneeded_verification_holds_project :
    ∃ p, Reach ruleConfig p unneededVerification ∧ p.st = .active ∧
      next ruleConfig p (.closeOnEvidence 1 false) = none ∧
      next ruleConfig p (.cancelGated 1 true) = none ∧
      next ruleConfig p (.cancelStep 1 true) = none ∧
      next ruleConfig p .closeCheck = none ∧
      route (projectItem p) = .silent := by
  obtain ⟨p, hr, hp⟩ := exists_reach_of_run ruleConfig unneededVerification
    (fun p => (p.st, (next ruleConfig p (.closeOnEvidence 1 false)).isNone,
      (next ruleConfig p (.cancelGated 1 true)).isNone,
      (next ruleConfig p (.cancelStep 1 true)).isNone,
      (next ruleConfig p .closeCheck).isNone, route (projectItem p)))
    (.active, true, true, true, true, .silent) (by decide)
  simp only [Prod.mk.injEq] at hp
  obtain ⟨hst, he, hcg, hcs, hcc, hpj⟩ := hp
  exact ⟨p, hr, hst, Option.isNone_iff_eq_none.mp he, Option.isNone_iff_eq_none.mp hcg,
    Option.isNone_iff_eq_none.mp hcs, Option.isNone_iff_eq_none.mp hcc, hpj⟩

/-- Pins the model's current reading of an open case (transitions.md, Open). The orphan go-ahead
    at index 1 is an open act of choi, and with no step waiting on it S2 is silent for either
    pending judgment; S6 is silent; what reaches choi is the push-forward judgment. -/
theorem orphan_go_ahead_holds_project_silently :
    (∃ p, Reach ruleConfig p supersededGoAhead ∧ p.st = .active ∧
      (next ruleConfig p .closeCheck).isNone = true ∧
      route (projectItem p) = .silent ∧
      ∀ b, choiActItem p 1 false b = .choiActIssue true false b ∧
        route (choiActItem p 1 false b) = .silent) ∧
    (∃ p, Reach ruleConfig p lateGoAhead ∧ p.st = .active ∧
      (next ruleConfig p .closeCheck).isNone = true ∧
      route (projectItem p) = .silent ∧
      ∀ b, choiActItem p 1 false b = .choiActIssue true false b ∧
        route (choiActItem p 1 false b) = .silent) := by
  refine ⟨?_, ?_⟩
  · obtain ⟨p, hr, hp⟩ := exists_reach_of_run ruleConfig supersededGoAhead
      (fun p => (p.st, (next ruleConfig p .closeCheck).isNone, route (projectItem p),
        choiActItem p 1 false true, choiActItem p 1 false false))
      (.active, true, .silent, .choiActIssue true false true,
        .choiActIssue true false false) (by decide)
    simp only [Prod.mk.injEq] at hp
    refine ⟨p, hr, hp.1, hp.2.1, hp.2.2.1, fun b => ⟨?_, unwaited_choi_act_silent p 1 b⟩⟩
    cases b
    · exact hp.2.2.2.2
    · exact hp.2.2.2.1
  · obtain ⟨p, hr, hp⟩ := exists_reach_of_run ruleConfig lateGoAhead
      (fun p => (p.st, (next ruleConfig p .closeCheck).isNone, route (projectItem p),
        choiActItem p 1 false true, choiActItem p 1 false false))
      (.active, true, .silent, .choiActIssue true false true,
        .choiActIssue true false false) (by decide)
    simp only [Prod.mk.injEq] at hp
    refine ⟨p, hr, hp.1, hp.2.1, hp.2.2.1, fun b => ⟨?_, unwaited_choi_act_silent p 1 b⟩⟩
    cases b
    · exact hp.2.2.2.2
    · exact hp.2.2.2.1

/-- Open (M1 rules): the model's reading, not a rule — a pending go-ahead marked a duplicate of
    an earlier approved one lets the approval decide the step, and the merge lands. -/
theorem duplicate_reask_restores_approval :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
      .attachIssue (.goAhead 0) true, .recordAnswer 1 .done, .markDuplicate 2 1,
      .mergeImpl 0 .prod false] ≠ none := by decide

/-- Open (M1 rules), the decision variant: a pending decision marked a duplicate of an earlier
    answered one lets that answer stand, and the project closes. -/
theorem duplicate_decision_lets_close :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.decision true) true,
      .recordAnswer 1 .done, .attachIssue (.decision true) true, .markDuplicate 2 1,
      .mergeImpl 0 .none false, .closeCheck] ≠ none := by decide

/-- After the merge and choi's recorded approval of the deploy, the project is Active and cannot
    close, and S2 for the deploy's go-ahead (it is closed) and S6 (a) are silent — what reaches
    choi is the push-forward judgment (S3), which takes in deploy issues; whether a live session
    works the deploy is S3's input, which this theorem does not state. -/
theorem unworked_approved_deploy_left_to_push_forward :
    ∃ p, Reach ruleConfig p (deployRun.take 6) ∧ p.st = .active ∧
      (next ruleConfig p .closeCheck).isNone = true ∧
      (∀ n s, route (choiActItem p 3 n s) = .silent) ∧
      route (projectItem p) = .silent := by
  obtain ⟨p, hr, hp⟩ := exists_reach_of_run ruleConfig (deployRun.take 6)
    (fun p => (p.st, (next ruleConfig p .closeCheck).isNone,
      (p.issues[3]?).map (fun x => x.isOpen && x.kind.isChoiAct), route (projectItem p)))
    (.active, true, some false, .silent) (by decide)
  simp only [Prod.mk.injEq] at hp
  obtain ⟨hst, hcc, hact, hpj⟩ := hp
  refine ⟨p, hr, hst, hcc, ?_, hpj⟩
  intro n s
  simp only [choiActItem]
  cases hx : p.issues[3]? with
  | none => simp [hx] at hact
  | some x =>
    rw [hx] at hact
    have h' : (x.isOpen && x.kind.isChoiAct) = false := Option.some.inj hact
    simp only [route, h']
    simp

/-! ## 5. Negative controls — the conventions the rule replaces break the invariants -/

def oldBranchNaming : Config := ⟨true, false, false, false, false, false, false⟩
def parentWithAutoClose : Config := ⟨false, true, true, false, false, false, false⟩
def verifSubIssueAutoClose : Config := ⟨false, false, false, true, true, false, false⟩
def emptyProjects : Config := ⟨false, false, false, false, false, true, false⟩
def actSubIssueAutoClose : Config := ⟨false, true, false, false, true, false, true⟩

/-- N1 (witness ROO-315): the chart id on the branch closes the promise while an issue of it
    stays open. -/
theorem n1_old_branch_naming_closes_with_open_issue :
    ∃ p h, Reach oldBranchNaming p h ∧ p.st = .closed ∧ p.issues.any (·.isOpen) = true := by
  let h := [Ev.firstIssue .impl true, .attachIssue (.verif 0) true, .mergeCarryingChart]
  obtain ⟨p, hr, hp⟩ :=
    exists_reach_of_run oldBranchNaming h (fun p => (p.st, p.issues.any (·.isOpen)))
      (.closed, true) (by decide)
  exact ⟨p, h, hr, by simp_all, by simp_all⟩

/-- S6 (b) is reachable outside the rule: N1's closed project holding an open issue goes to the
    morning brief. -/
theorem n1_closed_holding_flagged :
    ∃ p h, Reach oldBranchNaming p h ∧ route (closedHoldingItem p) = .morningBrief := by
  let h := [Ev.firstIssue .impl true, .attachIssue (.verif 0) true, .mergeCarryingChart]
  obtain ⟨p, hr, hp⟩ :=
    exists_reach_of_run oldBranchNaming h (fun p => route (closedHoldingItem p)) .morningBrief
      (by decide)
  exact ⟨p, h, hr, hp⟩

/-- N2: a parent issue as the promise, Parent auto-close on — the last child (implementation)
    merges and the promise closes while the verification sibling, not a child, stays open. -/
theorem n2_parent_autoclose_closes_with_open_sibling :
    ∃ p h, Reach parentWithAutoClose p h ∧ p.st = .closed ∧
      ∃ x ∈ p.issues, x.kind.isVerif = true ∧ x.isOpen = true := by
  let h := [Ev.firstIssue .impl true, .attachIssue (.verif 0) true, .mergeImpl 0 .none false]
  obtain ⟨p, hr, hp⟩ :=
    exists_reach_of_run parentWithAutoClose h
      (fun p => (p.st, p.issues.any (fun x => x.kind.isVerif && x.isOpen))) (.closed, true)
      (by decide)
  refine ⟨p, h, hr, by simp_all, ?_⟩
  have : p.issues.any (fun x => x.kind.isVerif && x.isOpen) = true := by simp_all
  simp only [List.any_eq_true, Bool.and_eq_true] at this
  exact this

/-- N2's auto-close fires on the merge that completes the last child, not on a lasting Done
    state: the merge closes the promise; once a serving issue reopens it, the auto-close does not
    fire again without another merge — no implementation is left to merge, and in that state the
    close check fails on the open verification. The reopened promise may still close through P4
    once its issues close. -/
theorem parent_autoclose_needs_a_last_merge :
    (∃ q, Reach parentWithAutoClose q [.firstIssue .impl true, .mergeImpl 0 .none false] ∧
      q.st = .closed) ∧
    ∃ p, Reach parentWithAutoClose p
      [.firstIssue .impl true, .mergeImpl 0 .none false, .attachIssue (.verif 0) true] ∧
      p.st = .active ∧ (∀ i eff ct, next parentWithAutoClose p (.mergeImpl i eff ct) = none) ∧
      next parentWithAutoClose p .closeCheck = none := by
  refine ⟨exists_reach_of_run parentWithAutoClose _ Proj.st .closed (by decide), ?_⟩
  obtain ⟨p, hr, hp⟩ := exists_reach_of_run parentWithAutoClose
    [.firstIssue .impl true, .mergeImpl 0 .none false, .attachIssue (.verif 0) true]
    (fun p => (p.st, p.issues, (next parentWithAutoClose p .closeCheck).isNone))
    (.active, [⟨.impl, false, some .git, false, some .done⟩, Issue.new (.verif 0)], true)
    (by decide)
  simp only [Prod.mk.injEq] at hp
  obtain ⟨hst, hl, hcc⟩ := hp
  refine ⟨p, hr, hst, ?_, Option.isNone_iff_eq_none.mp hcc⟩
  intro i eff ct
  simp only [next, hl]
  match i with
  | 0 => simp
  | 1 => simp [Issue.new]
  | n + 2 => simp

/-- N3 (cf. ROO-317, ROO-323): verification as a sub-issue, Sub-issue auto-close on —
    it closes without evidence, before M2 observed its blocker Done. -/
theorem n3_subissue_verif_closes_without_evidence :
    ∃ s h, VReach verifSubIssueAutoClose s h ∧ s.v = .closed ∧ s.evidenced = false ∧
      s.blockersDone = false := by
  refine ⟨⟨false, false, .closed, false⟩, [.parentDone], ?_, rfl, rfl, rfl⟩
  exact VReach.step (h := []) VReach.init (by decide)

/-- N4: a project allowed to exist with no issue closes vacuously. -/
theorem n4_empty_project_closes_vacuously :
    ∃ p h, Reach emptyProjects p h ∧ p.st = .closed ∧ p.issues = [] := by
  let h := [Ev.createEmpty, .closeCheck]
  obtain ⟨p, hr, hp⟩ :=
    exists_reach_of_run emptyProjects h (fun p => (p.st, p.issues)) (.closed, []) (by decide)
  exact ⟨p, h, hr, by simp_all, by simp_all⟩

/-- N5 (decision 791afc15): a go-ahead filed as a sub-issue, Sub-issue auto-close on — its parent closes it
    Done, the gate reads Done as approval, and a production merge lands with no event carrying
    a decider's word, choi's included, in the history. -/
theorem n5_act_sub_issue_admits_unanswered_prod_merge :
    ∃ p h, Reach actSubIssueAutoClose p h ∧ Ev.mergeImpl 0 .prod false ∈ h ∧
      ∀ e ∈ h, e.carriesDecidersWord = false := by
  let h := [Ev.firstIssue .impl true, .attachIssue (.goAhead 0) true, .parentClosesActs,
    .mergeImpl 0 .prod false]
  obtain ⟨p, hr, _⟩ := exists_reach_of_run actSubIssueAutoClose h (fun _ => ()) () (by decide)
  exact ⟨p, h, hr, by decide, by decide⟩

/-- Decision 791afc15 (M1 rules), beside N5: under a compliant parent-issue promise no act of
    choi's enters, first or attached — a promise whose steps wait on an act of choi's takes a
    project; another decider's decision enters. -/
theorem parent_issue_promise_files_no_act :
    run { ruleConfig with promiseAsParentIssue := true }
      [.firstIssue .impl true, .attachIssue (.goAhead 0) true] = none ∧
    run { ruleConfig with promiseAsParentIssue := true }
      [.firstIssue .impl true, .attachIssue (.decision true) true] = none ∧
    run { ruleConfig with promiseAsParentIssue := true } [.firstIssue (.decision true) true] = none ∧
    run { ruleConfig with promiseAsParentIssue := true }
      [.firstIssue .impl true, .attachIssue (.decision false) true] ≠ none := by decide

/-! ## 6. The runs that pin the go-ahead gate

The blocked runs below (and `prod_merge_blocked_by_open_go_ahead`,
`prod_merge_blocked_with_no_go_ahead`, `prod_deploy_blocked_by_open_go_ahead` above) are examples
of `undone_latest_go_ahead_blocks` and `no_go_ahead_needs_no_effect`: each pins one settled answer
of the go-ahead gate (P7) on a concrete history. -/

/-- P7: a go-ahead closed Canceled (refusal) does not admit the production merge. -/
theorem canceled_go_ahead_blocks_prod_merge :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
      .recordAnswer 1 .canceled, .mergeImpl 0 .prod false] = none := by decide

/-- The same run with the go-ahead closed Done (approval) admits the merge. -/
theorem done_go_ahead_admits_prod_merge :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
      .recordAnswer 1 .done, .mergeImpl 0 .prod false] ≠ none := by decide

/-- P7: a refusal binds even where the merge is judged to have no production effect. -/
theorem refusal_binds_merge_with_no_effect :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
      .recordAnswer 1 .canceled, .mergeImpl 0 .none false] = none := by decide

/-- P7: the same for the deploy step. -/
theorem refusal_binds_deploy_with_no_effect :
    run ruleConfig (deployRun.take 5 ++ [.recordAnswer 3 .canceled, .deployStep 1 .none false true])
      = none := by
  decide

/-- P7: after an earlier go-ahead is approved, the later-filed go-ahead, refused, blocks the
    merge. Here the later-filed go-ahead is also the later-closed one; the run that separates
    filing order from closing order is `earlier_approval_under_open_reask_blocks` (the latest filed
    decides). -/
theorem later_filed_refusal_overrides_approval :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
      .attachIssue (.goAhead 0) true, .recordAnswer 1 .done, .recordAnswer 2 .canceled,
      .mergeImpl 0 .prod false] = none := by decide

/-- P7: two go-aheads filed for one step, the earlier one approved and the newer one still open —
    the newer, the latest filed, decides the step, and the production merge stays blocked: the
    approval is admitted, and the merge fails in the state it reaches. -/
theorem earlier_approval_under_open_reask_blocks :
    ∃ p, Reach ruleConfig p [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
        .attachIssue (.goAhead 0) true, .recordAnswer 1 .done] ∧
      p.issues.map (fun y => (y.isOpen, y.res)) =
        [(true, none), (false, some .done), (true, none)] ∧
      next ruleConfig p (.mergeImpl 0 .prod false) = none :=
  exists_reach_of_run ruleConfig _
    (fun p => (p.issues.map (fun y => (y.isOpen, y.res)),
      next ruleConfig p (.mergeImpl 0 .prod false)))
    ([(true, none), (false, some .done), (true, none)], none) (by decide)
    |>.elim fun p ⟨hr, hp⟩ => ⟨p, hr, by simp_all, by simp_all⟩

/-- P7: with refusal, approval and refusal filed in that order for one step, the latest go-ahead
    (Canceled) decides it and the production merge cannot occur. -/
theorem refusal_approval_refusal_blocks :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
      .attachIssue (.goAhead 0) true, .attachIssue (.goAhead 0) true, .recordAnswer 1 .canceled,
      .recordAnswer 2 .done, .recordAnswer 3 .canceled, .mergeImpl 0 .prod false] = none := by
  decide

/-- P7: an open go-ahead blocks its step even where the merge is judged to have no production
    effect. -/
theorem open_go_ahead_blocks_merge :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
      .mergeImpl 0 .none false] = none := by decide

/-- P7: a re-ask after a refusal is a new go-ahead issue; closed Done, it admits the merge. -/
theorem reask_after_refusal_admits :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
      .recordAnswer 1 .canceled, .attachIssue (.goAhead 0) true, .recordAnswer 2 .done,
      .mergeImpl 0 .prod false] ≠ none := by decide

end PromiseUnit
