/-!
Promise unit: a model of the Linear management rule's three state machines — the promise
(one Linear project holding a list of issues), the issue pair (implementation issue + post-merge
verification sibling), and signal routing (what reaches choi). Core Lean 4 only.

What this file is. A model: every `def` below is a reading of `transitions.md` (rows cited as
P#, I#, S#, N#), and each theorem is true of these definitions. Linear team settings and the
conventions the rule replaces are `Config` parameters; judgments (servesPromise, blocksNextStep,
prodEffect, allCriteriaEvidenced, "no project serves the issue", choi's recorded word to cancel)
are inputs carried on events or on the M3 items observed (blocksNextStep sits on the `question`
item and `fileQuestion` as `blocksNamedStep`), opaque to the model. What the model assumes and
what it leaves to the session are the M1 rules of `transitions.md`: the kind-index assumption
(neither `firstIssue` nor `attachIssue` checks an index a kind carries), the single-blocker
abstraction (a verification names one blocker), the deploy-blocker rule, and P4's same-pass
timing (`closeCheck` may come later or not at all; S6 catches a missed one). P6 is outside this
single-project model. An issue's identity is its list index. What Linear and sessions actually do
is outside it.
-/
namespace PromiseUnit

/-! ## 0. Actors, parameters, judgments -/

inductive Actor | choi | session | git | aiward | morningBrief
  deriving DecidableEq, Repr

/-- Judgment: what a merge does to production. -/
inductive ProdEffect | none | prod | unknown
  deriving DecidableEq, Repr

/-- Linear settings and the conventions the rule replaces (N1–N4). -/
structure Config where
  chartOnBranch        : Bool  -- N1: the branch carries the chart issue's id
  promiseAsParentIssue : Bool  -- N2: a parent issue is the promise
  parentAutoClose      : Bool  -- team setting
  verifAsSubIssue      : Bool  -- N3: verification filed as a sub-issue
  subIssueAutoClose    : Bool  -- team setting
  emptyAllowed         : Bool  -- N4: a project may exist with no issue
  deriving DecidableEq, Repr

/-- The conventions the rule fixes. -/
def Config.compliant (c : Config) : Prop :=
  c.chartOnBranch = false ∧ (c.promiseAsParentIssue = true → c.parentAutoClose = false) ∧
    c.verifAsSubIssue = false ∧ c.emptyAllowed = false

/-! ## 1. M1 — Promise (one project, a list of issues) -/

/-- An issue's kind. `verif b`: a post-merge verification blocked by issue `b`. `deploy a`: the
    deploy ladder step for implementation issue `a`, where production runs apart from the merge
    (P8). `goAhead j`: choi's go-ahead for step `j`, the implementation or deploy issue that
    reaches production. `decision`: another act of choi a step waits on. Acts of choi are issues;
    a decision that blocks a step is filed as one (S2, `fileQuestion`). -/
inductive Kind
  | impl
  | verif (blockedBy : Nat)
  | deploy (after : Nat)
  | goAhead (forStep : Nat)
  | decision
  deriving DecidableEq, Repr

def Kind.isVerif : Kind → Bool
  | .verif _ => true
  | _ => false

def Kind.isDeploy : Kind → Bool
  | .deploy _ => true
  | _ => false

def Kind.isChoiAct : Kind → Bool
  | .goAhead _ | .decision => true
  | _ => false

/-- How a closed issue was closed: Linear's completed (Done) or canceled state type. choi closes
    a go-ahead Done for approval and Canceled for refusal. -/
inductive Resolution | done | canceled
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
  | firstIssue (k : Kind) (noServingProject : Bool)  -- P1 (session)
  | attachIssue (k : Kind) (serves : Bool)           -- P2, P5 (session)
  | mergeImpl (i : Nat) (eff : ProdEffect)           -- I1 / P3 (git), behind the P7 gate
  | closeOnEvidence (i : Nat) (allCriteria : Bool)   -- I5 / P3 (session)
  | choiCloses (i : Nat) (r : Resolution)            -- P7 (choi): closes his own act's issue
  | deployStep (i : Nat) (eff : ProdEffect)          -- P8 (session), behind the P7 gate
  | cancelGated (i : Nat) (choiWord : Bool)          -- P9 (session, on choi's recorded word)
  | closeCheck                                       -- P4 (session, same pass)
  | mergeCarryingChart                               -- N1 (git)
  | lastChildMerged                                  -- N2 (git)
  | createEmpty                                      -- N4 (session)
  deriving DecidableEq, Repr

def Ev.actor : Ev → Actor
  | .firstIssue _ _ | .attachIssue _ _ | .closeOnEvidence _ _ | .closeCheck | .createEmpty
  | .deployStep _ _ | .cancelGated _ _ => .session
  | .mergeImpl _ _ | .mergeCarryingChart | .lastChildMerged => .git
  | .choiCloses _ _ => .choi

/-- The index of the go-ahead that decides step `j` (the go-ahead gate, M1 rules): the highest
    list index holding a `.goAhead j`. -/
def latestGoAheadIdx (l : List Issue) (j : Nat) : Option Nat :=
  ((List.range l.length).filter (fun k => (l[k]?).any (fun y => y.kind == .goAhead j))).getLast?

/-- The go-ahead at `latestGoAheadIdx`. -/
def latestGoAhead (l : List Issue) (j : Nat) : Option Issue :=
  (latestGoAheadIdx l j).bind (l[·]?)

/-- The latest go-ahead for step `j` is closed by choi as Done (P7). -/
def goAheadDoneFor (l : List Issue) (j : Nat) : Bool :=
  match latestGoAhead l j with
  | some y => !y.isOpen && y.closedBy == some .choi && y.res == some .done
  | none => false

/-- The go-ahead gate of a step (M1 rules), for a merge (I1) and a deploy (P8) alike. -/
abbrev stepGate (l : List Issue) (i : Nat) (eff : ProdEffect) : Prop :=
  (latestGoAhead l i = none ∧ eff = .none) ∨ goAheadDoneFor l i = true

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

/-- Step `j`'s latest go-ahead is closed Canceled by choi — choi refused the step (P7). -/
def refused (l : List Issue) (j : Nat) : Bool :=
  match latestGoAhead l j with
  | some y => !y.isOpen && y.closedBy == some .choi && y.res == some .canceled
  | none => false

/-- The issue at index `b` is of a kind `ok` accepts and closed Canceled. -/
def canceledAt (l : List Issue) (b : Nat) (ok : Kind → Bool) : Bool :=
  match l[b]? with
  | some y => ok y.kind && !y.isOpen && y.res == some .canceled
  | none => false

/-- P9's guard: the issue at index `i`, of this kind, is withdrawn. -/
def withdrawn (l : List Issue) (i : Nat) : Kind → Bool
  | .impl => refused l i
  | .deploy a => refused l i || canceledAt l a (· == .impl)
  | .verif b => canceledAt l b (fun k => k == .impl || k.isDeploy)
  | _ => false

/-- One step of the table. `none`: the event cannot occur in this state. A merge (I1) or deploy
    (P8) of step `i` passes `stepGate` (P7). -/
def next (c : Config) (p : Proj) : Ev → Option Proj
  | .firstIssue k t =>
      if p.st = .absent ∧ t = true then some ⟨.active, [Issue.new k]⟩ else none
  | .createEmpty =>
      if c.emptyAllowed = true ∧ p.st = .absent then some ⟨.active, []⟩ else none
  | .attachIssue k s =>
      if s = true ∧ p.st ≠ .absent then some ⟨.active, p.issues ++ [Issue.new k]⟩ else none
  | .mergeImpl i eff =>
      match p.issues[i]? with
      | some x =>
          if p.st = .active ∧ x.kind = .impl ∧ x.isOpen = true ∧ stepGate p.issues i eff
          then some ⟨.active, p.issues.set i
                 { x with isOpen := false, closedBy := some .git, res := some .done }⟩
          else none
      | none => none
  | .deployStep i eff =>
      match p.issues[i]? with
      | some x =>
          if p.st = .active ∧ x.kind.isDeploy = true ∧ x.isOpen = true ∧
              deployReady p.issues x.kind = true ∧ stepGate p.issues i eff
          then some ⟨.active, p.issues.set i
                 { x with isOpen := false, closedBy := some .session, res := some .done }⟩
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
  | .choiCloses i r =>
      match p.issues[i]? with
      | some x =>
          if p.st = .active ∧ x.kind.isChoiAct = true ∧ x.isOpen = true
          then some ⟨.active, p.issues.set i
                 { x with isOpen := false, closedBy := some .choi, res := some r }⟩
          else none
      | none => none
  | .cancelGated i w =>
      match p.issues[i]? with
      | some x =>
          if p.st = .active ∧ x.isOpen = true ∧ withdrawn p.issues i x.kind = true ∧ w = true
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
  | .lastChildMerged =>
      if c.promiseAsParentIssue = true ∧ c.parentAutoClose = true ∧ p.st = .active ∧
          p.issues.any (fun y => y.kind == .impl) = true ∧
          p.issues.all (fun y => y.kind != .impl || (!y.isOpen && y.res == some .done)) = true
      then some ⟨.closed, p.issues⟩ else none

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

/-- A closed issue keeps its index when another (open) issue is written. -/
theorem closed_kept_by_set {l : List Issue} {i k : Nat} {x0 a y : Issue}
    (hi : l[i]? = some x0) (ho : x0.isOpen = true) (hk : l[k]? = some y)
    (hy : y.isOpen = false) : (l.set i a)[k]? = some y := by
  have hne : i ≠ k := by
    intro hik; subst hik; rw [hi] at hk; cases hk; rw [ho] at hy; cases hy
  rw [List.getElem?_set_ne hne]; exact hk

/-- An issue keeps its index when another is appended. -/
theorem kept_by_append {l : List Issue} {k : Nat} {a y : Issue} (hk : l[k]? = some y) :
    (l ++ [a])[k]? = some y := by
  have hlt : k < l.length := by
    rcases Nat.lt_or_ge k l.length with h | h
    · exact h
    · rw [List.getElem?_eq_none_iff.mpr h] at hk; cases hk
  rw [List.getElem?_append_left hlt]; exact hk

/-- The kind of the issue at index `j`. -/
def kindAt (l : List Issue) (j : Nat) : Option Kind := (l[j]?).map (·.kind)

/-- Kinds never change once an issue is attached: writing an issue of the same kind at `i` keeps
    every index's kind. -/
theorem kindAt_set {l : List Issue} {i : Nat} {x a : Issue} (hi : l[i]? = some x)
    (ha : a.kind = x.kind) : ∀ k K, kindAt l k = some K → kindAt (l.set i a) k = some K := by
  intro k K h
  unfold kindAt at *
  rw [List.getElem?_set]
  split
  · rename_i hik
    subst hik
    rw [hi] at h
    have hlt : i < l.length := by
      rcases Nat.lt_or_ge i l.length with hl | hl
      · exact hl
      · rw [List.getElem?_eq_none_iff.mpr hl] at hi; cases hi
    simp at h
    simp [hlt, ha, h]
  · exact h

/-- An append keeps every existing index's kind. -/
theorem kindAt_append {l : List Issue} {a : Issue} :
    ∀ k K, kindAt l k = some K → kindAt (l ++ [a]) k = some K := by
  intro k K h
  unfold kindAt at *
  cases hk : l[k]? with
  | none => rw [hk] at h; cases h
  | some y => rw [hk] at h; rw [kept_by_append hk]; exact h

/-- The steps an issue of kind `K` at index `j` is gated by (P9): an implementation by itself; a
    deploy by itself and the implementation it follows; a verification by its blocker and, where
    the blocker is a deploy, the implementation that deploy follows. -/
def chainOf (l : List Issue) (j : Nat) : Kind → Nat → Prop
  | .impl, s => s = j
  | .deploy a, s => s = j ∨ s = a
  | .verif b, s => s = b ∨ ∃ a, kindAt l b = some (.deploy a) ∧ s = a
  | _, _ => False

/-- The issue at index `j` is gated by step `s`. -/
def gatedBy (l : List Issue) (j s : Nat) : Prop := ∃ K, kindAt l j = some K ∧ chainOf l j K s

theorem gatedBy_mono {l l' : List Issue} {j s : Nat}
    (hk : ∀ k K, kindAt l k = some K → kindAt l' k = some K) (hg : gatedBy l j s) :
    gatedBy l' j s := by
  obtain ⟨K, hK, hc⟩ := hg
  refine ⟨K, hk _ _ hK, ?_⟩
  cases K with
  | verif b =>
    simp only [chainOf] at hc ⊢
    rcases hc with hc | ⟨a, ha, hs⟩
    · exact Or.inl hc
    · exact Or.inr ⟨a, hk _ _ ha, hs⟩
  | _ => exact hc

theorem latestGoAheadIdx_spec {l : List Issue} {j k : Nat} (h : latestGoAheadIdx l j = some k) :
    ∃ y, l[k]? = some y ∧ y.kind = .goAhead j := by
  have hm := List.mem_of_getLast? h
  rw [List.mem_filter] at hm
  obtain ⟨_, hp⟩ := hm
  cases hk : l[k]? with
  | none => rw [hk] at hp; simp at hp
  | some y => rw [hk] at hp; simp at hp; exact ⟨y, rfl, hp⟩

theorem latestGoAhead_spec {l : List Issue} {j : Nat} {x : Issue}
    (h : latestGoAhead l j = some x) :
    ∃ k, latestGoAheadIdx l j = some k ∧ l[k]? = some x ∧ x.kind = .goAhead j := by
  unfold latestGoAhead at h
  cases hk : latestGoAheadIdx l j with
  | none => rw [hk] at h; simp at h
  | some k =>
    rw [hk] at h
    simp only [Option.bind_some] at h
    obtain ⟨y, hy, hyk⟩ := latestGoAheadIdx_spec hk
    rw [hy] at h; cases h
    exact ⟨k, rfl, hy, hyk⟩

/-! ### Invariant 1 — a closed promise held at least one issue and holds none open -/

theorem closed_invariant (c : Config) (hc : c.compliant) :
    ∀ {p : Proj} {h : List Ev}, Reach c p h →
      (p.st = .active → p.issues ≠ []) ∧
      (p.st = .closed → p.issues ≠ [] ∧ ∀ x ∈ p.issues, x.isOpen = false) := by
  obtain ⟨h1, h2, _, h4⟩ := hc
  intro p h hr
  induction hr with
  | init => simp [Proj.init]
  | @step p p' h e hr hs ih =>
    obtain ⟨ia, ic⟩ := ih
    cases e <;> simp only [next] at hs <;> step_cases <;>
      simp_all [List.all_eq_true, List.set_eq_nil_iff]

/-- The step into `closed` is `closeCheck`, with ≥1 issue and none open. -/
theorem closing_step (c : Config) (hc : c.compliant) (p p' : Proj) (e : Ev)
    (hs : next c p e = some p') (hcl : p'.st = .closed) :
    e = .closeCheck ∧ p.issues ≠ [] ∧ ∀ x ∈ p.issues, x.isOpen = false := by
  obtain ⟨h1, h2, _, h4⟩ := hc
  cases e <;> simp only [next] at hs <;> step_cases <;> simp_all [List.all_eq_true]

/-- P1 makes P4's "held ≥1 issue" guard redundant: an active compliant project is never empty. -/
theorem active_nonempty (c : Config) (hc : c.compliant) {p : Proj} {h : List Ev}
    (hr : Reach c p h) (ha : p.st = .active) : p.issues ≠ [] :=
  (closed_invariant c hc hr).1 ha

/-! ### Invariant 2 — a closed promise reopens only when a serving issue attaches -/

theorem reopen_only_by_attach (c : Config) (p p' : Proj) (e : Ev)
    (hs : next c p e = some p') (hcl : p.st = .closed) (hact : p'.st = .active) :
    ∃ k, e = .attachIssue k true := by
  cases e <;> simp only [next] at hs <;> step_cases <;> simp_all

/-! ### Invariant 3 — a prod/unknown merge or deploy needs a go-ahead choi closed as Done -/

/-- An issue closed by choi is an act of choi, and its resolution is the one its own
    `choiCloses` event — the event naming its index — carried. -/
theorem choi_closed_needs_choi_event (c : Config) :
    ∀ {p : Proj} {h : List Ev}, Reach c p h →
      ∀ j x, p.issues[j]? = some x → x.closedBy = some .choi →
        x.kind.isChoiAct = true ∧ ∃ r, x.res = some r ∧ Ev.choiCloses j r ∈ h := by
  intro p h hr
  induction hr with
  | init => simp [Proj.init]
  | @step p p' h e hr hs ih =>
    have ih' : ∀ j x, p.issues[j]? = some x → x.closedBy = some .choi →
        x.kind.isChoiAct = true ∧ ∃ r, x.res = some r ∧ Ev.choiCloses j r ∈ h ++ [e] := by
      intro j x hx hcb
      obtain ⟨k1, r, hres, hj⟩ := ih j x hx hcb
      exact ⟨k1, r, hres, List.mem_append_left _ hj⟩
    cases e with
    | firstIssue k t =>
      simp only [next] at hs; step_cases
      intro j x hj hcb
      cases j with
      | zero => simp at hj; subst hj; simp [Issue.new] at hcb
      | succ n => simp at hj
    | createEmpty => simp only [next] at hs; step_cases; simp
    | attachIssue k s =>
      simp only [next] at hs; step_cases
      exact idx_append ih' (by simp [Issue.new])
    | mergeImpl i eff =>
      simp only [next] at hs; step_cases
      exact idx_set ih' (by simp)
    | deployStep i eff =>
      simp only [next] at hs; step_cases
      exact idx_set ih' (by simp)
    | closeOnEvidence i a =>
      simp only [next] at hs; step_cases
      exact idx_set ih' (by simp)
    | cancelGated i w =>
      simp only [next] at hs; step_cases
      exact idx_set ih' (by simp)
    | choiCloses i r =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      exact idx_set ih' (fun _ => ⟨g.2.1, r, rfl, by simp⟩)
    | closeCheck => simp only [next] at hs; step_cases; exact ih'
    | mergeCarryingChart => simp only [next] at hs; step_cases; exact ih'
    | lastChildMerged => simp only [next] at hs; step_cases; exact ih'

/-- A go-ahead `goAheadDoneFor` finds was approved by choi: the latest go-ahead for step `j`, at
    index `k = latestGoAheadIdx`, is closed by choi as Done, and its own `choiCloses k .done`
    event is in the history. -/
theorem go_ahead_done_traces_to_choi (c : Config) {p : Proj} {h : List Ev} {j : Nat}
    (hr : Reach c p h) (hg : goAheadDoneFor p.issues j = true) :
    ∃ k x, latestGoAheadIdx p.issues j = some k ∧ p.issues[k]? = some x ∧
      x.kind = .goAhead j ∧ x.isOpen = false ∧ x.closedBy = some .choi ∧ x.res = some .done ∧
      Ev.choiCloses k .done ∈ h ∧ latestGoAhead p.issues j = some x := by
  unfold goAheadDoneFor at hg
  cases hl : latestGoAhead p.issues j with
  | none => rw [hl] at hg; cases hg
  | some y =>
    rw [hl] at hg
    simp only [Bool.and_eq_true, beq_iff_eq, Bool.not_eq_true'] at hg
    obtain ⟨⟨ho, hcb⟩, hres⟩ := hg
    obtain ⟨k, hki, hyk, hk⟩ := latestGoAhead_spec hl
    obtain ⟨_, r, hr', hk'⟩ := choi_closed_needs_choi_event c hr k y hyk hcb
    rw [hres] at hr'
    cases hr'
    exact ⟨k, y, hki, hyk, hk, ho, hcb, hres, hk', rfl⟩

/-- A production or unknown-effect merge requires choi's go-ahead for that implementation issue:
    the latest one filed for it (index `latestGoAheadIdx`), closed as Done (approval) by its own
    `choiCloses` event (P7). -/
theorem prod_merge_needs_choi_go_ahead (c : Config) {p p' : Proj} {h : List Ev} {i : Nat}
    {eff : ProdEffect} (hr : Reach c p h) (hs : next c p (.mergeImpl i eff) = some p')
    (he : eff ≠ .none) :
    ∃ k x, latestGoAheadIdx p.issues i = some k ∧ p.issues[k]? = some x ∧
      x.kind = .goAhead i ∧ x.isOpen = false ∧ x.closedBy = some .choi ∧ x.res = some .done ∧
      Ev.choiCloses k .done ∈ h ∧ latestGoAhead p.issues i = some x := by
  simp only [next] at hs
  split at hs
  · split at hs
    · rename_i x _ g
      have hg : goAheadDoneFor p.issues i = true := by
        rcases g.2.2.2 with ⟨_, h0⟩ | h0
        · exact absurd h0 he
        · exact h0
      exact go_ahead_done_traces_to_choi c hr hg
    · cases hs
  · cases hs

/-- P8: a production or unknown-effect deploy requires choi's go-ahead for that deploy issue: the
    latest one filed for it (index `latestGoAheadIdx`), closed as Done by its own `choiCloses`
    event. That the implementation issue it follows is already closed is
    `deploy_after_impl_closed`. -/
theorem prod_deploy_needs_choi_go_ahead (c : Config) {p p' : Proj} {h : List Ev} {i : Nat}
    {eff : ProdEffect} (hr : Reach c p h) (hs : next c p (.deployStep i eff) = some p')
    (he : eff ≠ .none) :
    ∃ k x, latestGoAheadIdx p.issues i = some k ∧ p.issues[k]? = some x ∧
      x.kind = .goAhead i ∧ x.isOpen = false ∧ x.closedBy = some .choi ∧ x.res = some .done ∧
      Ev.choiCloses k .done ∈ h ∧ latestGoAhead p.issues i = some x := by
  simp only [next] at hs
  split at hs
  · split at hs
    · rename_i x _ g
      have hg : goAheadDoneFor p.issues i = true := by
        rcases g.2.2.2.2 with ⟨_, h0⟩ | h0
        · exact absurd h0 he
        · exact h0
      exact go_ahead_done_traces_to_choi c hr hg
    · cases hs
  · cases hs

/-- A refusal binds (the go-ahead gate, M1 rules): where the latest go-ahead for step `i` is not
    closed Done by choi, neither its merge nor its deploy occurs, whatever `eff` it carries. -/
theorem undone_latest_go_ahead_blocks (c : Config) (p : Proj) (i : Nat) (eff : ProdEffect)
    {y : Issue} (hl : latestGoAhead p.issues i = some y) (hg : goAheadDoneFor p.issues i = false) :
    next c p (.mergeImpl i eff) = none ∧ next c p (.deployStep i eff) = none := by
  constructor <;> simp only [next] <;> split <;> (try rfl) <;> split <;> (try rfl) <;>
    rename_i g <;> simp_all [stepGate]

/-- P7: a step with no go-ahead runs only where the event judges no production effect. -/
theorem no_go_ahead_needs_no_effect (c : Config) {p p' : Proj} {i : Nat} {eff : ProdEffect}
    (hl : latestGoAhead p.issues i = none)
    (hs : next c p (.mergeImpl i eff) = some p' ∨ next c p (.deployStep i eff) = some p') :
    eff = .none := by
  have hg : goAheadDoneFor p.issues i = false := by simp [goAheadDoneFor, hl]
  rcases hs with hs | hs <;> simp only [next] at hs <;> split at hs <;> (try cases hs) <;>
    split at hs <;> (try cases hs) <;> rename_i g <;> simp_all [stepGate]

/-- P8: a deploy step occurs only after the implementation issue it follows has closed Done. -/
theorem deploy_after_impl_closed (c : Config) {p p' : Proj} {i : Nat} {eff : ProdEffect}
    (hs : next c p (.deployStep i eff) = some p') :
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

/-- A deploy issue is closed by a session — neither a merge (git) nor choi closes it — either Done
    through its own `deployStep` event or Canceled through its own `cancelGated` event (P9), each
    the event naming its index. -/
theorem deploy_closed_by_step (c : Config) :
    ∀ {p : Proj} {h : List Ev}, Reach c p h →
      ∀ j x, p.issues[j]? = some x → x.kind.isDeploy = true → x.isOpen = false →
        x.closedBy = some .session ∧
          ((x.res = some .done ∧ ∃ eff, Ev.deployStep j eff ∈ h) ∨
           (x.res = some .canceled ∧ Ev.cancelGated j true ∈ h)) := by
  intro p h hr
  induction hr with
  | init => simp [Proj.init]
  | @step p p' h e hr hs ih =>
    have ih' : ∀ j x, p.issues[j]? = some x → x.kind.isDeploy = true → x.isOpen = false →
        x.closedBy = some .session ∧
          ((x.res = some .done ∧ ∃ eff, Ev.deployStep j eff ∈ h ++ [e]) ∨
           (x.res = some .canceled ∧ Ev.cancelGated j true ∈ h ++ [e])) := by
      intro j x hx hd ho
      obtain ⟨hcb, hor⟩ := ih j x hx hd ho
      refine ⟨hcb, ?_⟩
      rcases hor with ⟨hres, eff, hj⟩ | ⟨hres, hj⟩
      · exact Or.inl ⟨hres, eff, List.mem_append_left _ hj⟩
      · exact Or.inr ⟨hres, List.mem_append_left _ hj⟩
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
    | mergeImpl i eff =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      exact idx_set ih' (by simp [g.2.1, Kind.isDeploy])
    | deployStep i eff =>
      simp only [next] at hs; step_cases
      exact idx_set ih' (fun _ _ => ⟨rfl, Or.inl ⟨rfl, eff, by simp⟩⟩)
    | cancelGated i w =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      have hw : w = true := g.2.2.2
      subst hw
      exact idx_set ih' (fun _ _ => ⟨rfl, Or.inr ⟨rfl, by simp⟩⟩)
    | closeOnEvidence i a =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      refine idx_set ih' ?_
      intro hd
      have hv := g.2.1
      cases hk : x.kind <;> simp_all [Kind.isVerif, Kind.isDeploy]
    | choiCloses i r =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      refine idx_set ih' ?_
      intro hd
      have hca := g.2.1
      cases hk : x.kind <;> simp_all [Kind.isDeploy, Kind.isChoiAct]
    | closeCheck => simp only [next] at hs; step_cases; exact ih'
    | mergeCarryingChart => simp only [next] at hs; step_cases; exact ih'
    | lastChildMerged => simp only [next] at hs; step_cases; exact ih'

/-! ### Invariant 4 — a verification issue closes Done only on evidence -/

/-- A closed verification closed one of two ways, each through its own event (I5, P9): Done on
    its evidence, or Canceled as the step's withdrawal. -/
theorem verif_closed_done_on_evidence_or_withdrawn (c : Config) :
    ∀ {p : Proj} {h : List Ev}, Reach c p h →
      ∀ j x, p.issues[j]? = some x → x.kind.isVerif = true → x.isOpen = false →
        (x.res = some .done ∧ x.evidenced = true ∧ Ev.closeOnEvidence j true ∈ h) ∨
        (x.res = some .canceled ∧ Ev.cancelGated j true ∈ h) := by
  intro p h hr
  induction hr with
  | init => simp [Proj.init]
  | @step p p' h e hr hs ih =>
    have ih' : ∀ j x, p.issues[j]? = some x → x.kind.isVerif = true → x.isOpen = false →
        (x.res = some .done ∧ x.evidenced = true ∧ Ev.closeOnEvidence j true ∈ h ++ [e]) ∨
        (x.res = some .canceled ∧ Ev.cancelGated j true ∈ h ++ [e]) := by
      intro j x hx hv ho
      rcases ih j x hx hv ho with ⟨a, b, hj⟩ | ⟨a, hj⟩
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
    | mergeImpl i eff =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      exact idx_set ih' (by simp [g.2.1, Kind.isVerif])
    | deployStep i eff =>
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
      exact idx_set ih' (fun _ _ => Or.inl ⟨rfl, rfl, by simp⟩)
    | cancelGated i w =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      have hw : w = true := g.2.2.2
      subst hw
      exact idx_set ih' (fun _ _ => Or.inr ⟨rfl, by simp⟩)
    | choiCloses i r =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      refine idx_set ih' ?_
      intro hv
      have hca := g.2.1
      cases hk : x.kind <;> simp_all [Kind.isVerif, Kind.isChoiAct]
    | closeCheck => simp only [next] at hs; step_cases; exact ih'
    | mergeCarryingChart => simp only [next] at hs; step_cases; exact ih'
    | lastChildMerged => simp only [next] at hs; step_cases; exact ih'

/-! ### Invariant 5 — a gated issue closes Canceled only on choi's refusal of a step it is gated by -/

/-- A refused step's latest go-ahead (index `latestGoAheadIdx`) was closed Canceled by its own
    `choiCloses` event. -/
theorem refused_witness (c : Config) {p : Proj} {h : List Ev} {i : Nat} (hr : Reach c p h)
    (hw : refused p.issues i = true) :
    ∃ k y, latestGoAheadIdx p.issues i = some k ∧ p.issues[k]? = some y ∧
      y.kind = .goAhead i ∧ y.isOpen = false ∧ y.res = some .canceled ∧
      Ev.choiCloses k .canceled ∈ h := by
  unfold refused at hw
  cases hl : latestGoAhead p.issues i with
  | none => rw [hl] at hw; cases hw
  | some y =>
    rw [hl] at hw
    simp only [Bool.and_eq_true, beq_iff_eq, Bool.not_eq_true'] at hw
    obtain ⟨⟨ho, hcb⟩, hres⟩ := hw
    obtain ⟨k, hki, hyk, hk⟩ := latestGoAhead_spec hl
    obtain ⟨_, r, hr', hk'⟩ := choi_closed_needs_choi_event c hr k y hyk hcb
    rw [hres] at hr'
    cases hr'
    exact ⟨k, y, hki, hyk, hk, ho, hres, hk'⟩

/-- P9: an implementation, deploy or verification issue closed Canceled is gated by a step `s`
    (`gatedBy`: itself, the implementation a deploy follows, or a verification's blocker chain)
    whose go-ahead at index `k` choi closed Canceled by its own `choiCloses k .canceled` event. -/
theorem canceled_gated_traces_to_refusal (c : Config) :
    ∀ {p : Proj} {h : List Ev}, Reach c p h →
      ∀ (j : Nat) (x : Issue), p.issues[j]? = some x → x.kind.isChoiAct = false →
        x.res = some .canceled →
        ∃ s k y, gatedBy p.issues j s ∧ p.issues[k]? = some y ∧ y.kind = .goAhead s ∧
          y.isOpen = false ∧ y.res = some .canceled ∧ Ev.choiCloses k .canceled ∈ h := by
  intro p h hr
  induction hr with
  | init => simp [Proj.init]
  | @step p p' h e hr hs ih =>
    have lift : ∀ (l' : List Issue),
        (∀ k K, kindAt p.issues k = some K → kindAt l' k = some K) →
        (∀ (k : Nat) (y : Issue), p.issues[k]? = some y → y.isOpen = false → l'[k]? = some y) →
        ∀ (j : Nat) (x : Issue), p.issues[j]? = some x → x.kind.isChoiAct = false →
          x.res = some .canceled →
          ∃ s k y, gatedBy l' j s ∧ l'[k]? = some y ∧ y.kind = .goAhead s ∧ y.isOpen = false ∧
            y.res = some .canceled ∧ Ev.choiCloses k .canceled ∈ h ++ [e] := by
      intro l' hkl hl' j x hx hc hres
      obtain ⟨s, k, y, hg, hy, hys, hyo, hyr, hk⟩ := ih j x hx hc hres
      exact ⟨s, k, y, gatedBy_mono hkl hg, hl' k y hy hyo, hys, hyo, hyr,
        List.mem_append_left _ hk⟩
    have same : ∀ k K, kindAt p.issues k = some K → kindAt p.issues k = some K :=
      fun _ _ hK => hK
    cases e with
    | firstIssue k t =>
      simp only [next] at hs; step_cases
      intro j x hj _ hres
      cases j with
      | zero => simp at hj; subst hj; simp [Issue.new] at hres
      | succ n => simp at hj
    | createEmpty => simp only [next] at hs; step_cases; simp
    | attachIssue k s =>
      simp only [next] at hs; step_cases
      exact idx_append (lift _ kindAt_append (fun _ _ hy _ => kept_by_append hy))
        (by simp [Issue.new])
    | mergeImpl i eff =>
      simp only [next] at hs; step_cases
      rename_i x hx g
      exact idx_set (lift _ (kindAt_set hx rfl)
        (fun _ _ hy hyo => closed_kept_by_set hx g.2.2.1 hy hyo)) (by simp)
    | deployStep i eff =>
      simp only [next] at hs; step_cases
      rename_i x hx g
      exact idx_set (lift _ (kindAt_set hx rfl)
        (fun _ _ hy hyo => closed_kept_by_set hx g.2.2.1 hy hyo)) (by simp)
    | closeOnEvidence i a =>
      simp only [next] at hs; step_cases
      rename_i x hx g
      exact idx_set (lift _ (kindAt_set hx rfl)
        (fun _ _ hy hyo => closed_kept_by_set hx g.2.2.1 hy hyo)) (by simp)
    | choiCloses i r =>
      simp only [next] at hs; step_cases
      rename_i x hx g
      exact idx_set (lift _ (kindAt_set hx rfl)
        (fun _ _ hy hyo => closed_kept_by_set hx g.2.2 hy hyo)) (by simp [g.2.1])
    | cancelGated i w =>
      simp only [next] at hs; step_cases
      rename_i x hx g
      obtain ⟨_, ho, hw, _⟩ := g
      refine idx_set (lift _ (kindAt_set hx rfl)
        (fun _ _ hy hyo => closed_kept_by_set hx ho hy hyo)) ?_
      intro _ _
      have hkx : kindAt p.issues i = some x.kind := by simp [kindAt, hx]
      have key : ∃ s k y, gatedBy p.issues i s ∧ p.issues[k]? = some y ∧
          y.kind = .goAhead s ∧ y.isOpen = false ∧ y.res = some .canceled ∧
          Ev.choiCloses k .canceled ∈ h := by
        cases hk : x.kind with
        | impl =>
          rw [hk] at hw; simp only [withdrawn] at hw
          obtain ⟨k, y, _, hy, hyk, hyo, hyr, hk'⟩ := refused_witness c hr hw
          exact ⟨i, k, y, ⟨.impl, by rw [hkx, hk], rfl⟩, hy, hyk, hyo, hyr, hk'⟩
        | deploy a =>
          rw [hk] at hw; simp only [withdrawn, Bool.or_eq_true] at hw
          rcases hw with hw | hw
          · obtain ⟨k, y, _, hy, hyk, hyo, hyr, hk'⟩ := refused_witness c hr hw
            exact ⟨i, k, y, ⟨.deploy a, by rw [hkx, hk], Or.inl rfl⟩, hy, hyk, hyo, hyr, hk'⟩
          · simp only [canceledAt] at hw
            split at hw
            · rename_i y hy
              simp only [Bool.and_eq_true, beq_iff_eq, Bool.not_eq_true'] at hw
              obtain ⟨⟨hyk, _⟩, hres⟩ := hw
              obtain ⟨s, k, z, ⟨K, hK, hc⟩, hz, hzk, hzo, hzr, hk'⟩ :=
                ih a y hy (by simp [hyk, Kind.isChoiAct]) hres
              have hKe : K = .impl := by simp [kindAt, hy, hyk] at hK; simp [hK]
              subst hKe
              simp only [chainOf] at hc
              exact ⟨s, k, z, ⟨.deploy a, by rw [hkx, hk], Or.inr hc⟩, hz, hzk, hzo, hzr, hk'⟩
            · cases hw
        | verif b =>
          rw [hk] at hw; simp only [withdrawn, canceledAt] at hw
          split at hw
          · rename_i y hy
            simp only [Bool.and_eq_true, Bool.or_eq_true, beq_iff_eq, Bool.not_eq_true'] at hw
            obtain ⟨⟨hyk, _⟩, hres⟩ := hw
            have hc : y.kind.isChoiAct = false := by
              rcases hyk with hyk | hyk
              · simp [hyk, Kind.isChoiAct]
              · cases hyk' : y.kind <;> simp_all [Kind.isChoiAct, Kind.isDeploy]
            obtain ⟨s, k, z, ⟨K, hK, hcK⟩, hz, hzk, hzo, hzr, hk'⟩ := ih b y hy hc hres
            have hKy : K = y.kind := by simp [kindAt, hy] at hK; simp [hK]
            have hg : gatedBy p.issues i s := by
              refine ⟨.verif b, by rw [hkx, hk], ?_⟩
              simp only [chainOf]
              rcases hyk with hyk | hyk
              · rw [hKy, hyk] at hcK
                simp only [chainOf] at hcK
                exact Or.inl hcK
              · cases hyd : y.kind with
                | deploy a' =>
                  rw [hKy, hyd] at hcK
                  simp only [chainOf] at hcK
                  rcases hcK with hcK | hcK
                  · exact Or.inl hcK
                  · exact Or.inr ⟨a', by simp [kindAt, hy, hyd], hcK⟩
                | _ => rw [hyd] at hyk; simp [Kind.isDeploy] at hyk
            exact ⟨s, k, z, hg, hz, hzk, hzo, hzr, hk'⟩
          · cases hw
        | goAhead s => rw [hk] at hw; simp [withdrawn] at hw
        | decision => rw [hk] at hw; simp [withdrawn] at hw
      obtain ⟨s, k, y, hg, hy, hys, hyo, hyr, hk⟩ := key
      exact ⟨s, k, y, gatedBy_mono (kindAt_set hx rfl) hg, closed_kept_by_set hx ho hy hyo,
        hys, hyo, hyr, List.mem_append_left _ hk⟩
    | closeCheck =>
      simp only [next] at hs; step_cases; exact lift _ same (fun _ _ hy _ => hy)
    | mergeCarryingChart =>
      simp only [next] at hs; step_cases; exact lift _ same (fun _ _ hy _ => hy)
    | lastChildMerged =>
      simp only [next] at hs; step_cases; exact lift _ same (fun _ _ hy _ => hy)

/-! ## 2. M2 — Issue pair status

The single-blocker abstraction (M1 rules): `blockersDone` is the close Done of the verification's last
blocker — the implementation merge (I1, git), or the deploy step (P8, session) where the blocker
is a deploy issue. M1's `blockerDone` reads which issue that is. M2 models the close on evidence
only; a verification withdrawn by a refusal (P9) is M1's `cancelGated`. -/

inductive VState | blocked | unblocked | held | closed
  deriving DecidableEq, Repr

structure Pair where
  blockersDone : Bool
  v         : VState
  evidenced : Bool
  deriving DecidableEq, Repr

def Pair.init : Pair := ⟨false, .blocked, false⟩

inductive VEv
  | blockersDone                         -- I2: last blocker closes Done (I1 git, or P8 session)
  | take                                 -- I3 (session)
  | release                              -- I4 (session)
  | closeOnEvidence (allCriteria : Bool) -- I5 (session)
  | parentDone                           -- N3 (git): the parent of a sub-issue verification is Done
  deriving DecidableEq, Repr

def vnext (c : Config) (s : Pair) : VEv → Option Pair
  | .blockersDone =>
      if s.blockersDone = false ∧ s.v ≠ .closed then
        some { s with blockersDone := true, v := if s.v = .blocked then .unblocked else s.v }
      else none
  | .take => if s.v = .unblocked then some { s with v := .held } else none
  | .release => if s.v = .held then some { s with v := .unblocked } else none
  | .closeOnEvidence a =>
      if s.v = .held ∧ a = true then some { s with v := .closed, evidenced := true } else none
  | .parentDone =>
      if c.verifAsSubIssue = true ∧ c.subIssueAutoClose = true ∧ s.v ≠ .closed
      then some { s with v := .closed } else none

inductive VReach (c : Config) : Pair → List VEv → Prop
  | init : VReach c Pair.init []
  | step {s s' : Pair} {h : List VEv} {e : VEv} :
      VReach c s h → vnext c s e = some s' → VReach c s' (h ++ [e])

theorem verif_closes_on_evidence (c : Config) (hc : c.verifAsSubIssue = false) :
    ∀ {s : Pair} {h : List VEv}, VReach c s h →
      (s.v ≠ .blocked → s.blockersDone = true) ∧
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
        refine ⟨fun _ => rfl, fun hcl => ?_⟩
        by_cases hb : s.v = .blocked
        · simp [hb] at hcl
        · simp [hb] at hcl
          obtain ⟨e1, e2⟩ := ih2 hcl
          exact ⟨e1, List.mem_append_left _ e2⟩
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
    | parentDone =>
      simp only [vnext] at hs; split at hs
      · rename_i hh; simp [hc] at hh
      · simp at hs

/-! ## 3. M3 — Signal routing -/

inductive Route | push | morningBrief | silent
  deriving DecidableEq, Repr

/-- One observed item. `liveSessionWorking`: a live session actually works the verification —
    judged by live sessions, not by status (S3). -/
inductive Item
  | choiActIssue (isOpen namesWaitingStep stillPending : Bool)        -- S2
  | verification (v : VState) (blockersDone liveSessionWorking : Bool) -- S3
  | question (namesChoi settled blocksNamedStep : Bool)               -- S4
  | project (active heldAny anyOpen : Bool)                            -- S6
  | refusal (active withdrawnOpen : Bool)                              -- S7
  deriving DecidableEq, Repr

/-- Where one observation goes. `route` classifies a single observation; S2's "once per state
    change" is the consumer's contract (aiward holds what it already pushed), so the same pending
    act observed twice routes to `.push` twice. -/
def route : Item → Route
  | .choiActIssue o n s => if o = true ∧ n = true ∧ s = true then .push else .silent
  | .verification v b l => if v ≠ .closed ∧ b = true ∧ l = false then .morningBrief else .silent
  | .question c s b => if c = true ∧ s = false ∧ b = false then .morningBrief else .silent
  | .project a h o => if a = true ∧ h = true ∧ o = false then .morningBrief else .silent
  | .refusal a w => if a = true ∧ w = true then .morningBrief else .silent

theorem verification_never_pushes (v : VState) (b l : Bool) :
    route (.verification v b l) ≠ .push := by
  cases v <;> cases b <;> cases l <;> simp [route]

/-- S3 reads live sessions, not status: status `Held` or `Unblocked`, blockers done, no live
    session working it → morning brief. -/
theorem unworked_verification_to_brief (v : VState) (hv : v = .held ∨ v = .unblocked) :
    route (.verification v true false) = .morningBrief := by
  rcases hv with h | h <;> subst h <;> simp [route]

theorem push_only_for_s2 (i : Item) (hp : route i = .push) :
    i = .choiActIssue true true true := by
  cases i with
  | choiActIssue o n s =>
    simp only [route] at hp; split at hp
    · rename_i hh; obtain ⟨h1, h2, h3⟩ := hh; subst h1; subst h2; subst h3; rfl
    · simp at hp
  | verification v b l => exact absurd hp (verification_never_pushes v b l)
  | question c s b => simp only [route] at hp; split at hp <;> simp at hp
  | project a h o => simp only [route] at hp; split at hp <;> simp at hp
  | refusal a w => simp only [route] at hp; split at hp <;> simp at hp

/-- S2/S4 filing: a question naming choi that is unsettled and blocks a named step is filed as a
    decision issue — open, naming the step that waits on it, still pending; any other question
    stays a chart question. In M1 the filing is `attachIssue .decision`: `filed_decision_holds_open`
    proves the filed issue both holds the project open and routes to `.push` through
    `choiActItem`. -/
def fileQuestion (namesChoi settled blocksNamedStep : Bool) : Item :=
  if namesChoi = true ∧ settled = false ∧ blocksNamedStep = true then .choiActIssue true true true
  else .question namesChoi settled blocksNamedStep

/-- Once filed, a blocking decision of choi's pushes (S2); left unfiled it is silent
    (`finding_blocking_chart_question_silent`). -/
theorem filed_blocking_decision_pushes :
    route (fileQuestion true false true) = .push := by
  simp [fileQuestion, route]

/-- Once filed, no unsettled question naming choi is silent: a blocking one pushes (S2), a
    non-blocking one goes to the morning brief (S4). -/
theorem filed_choi_question_reaches_choi (b : Bool) :
    route (fileQuestion true false b) ≠ .silent := by
  cases b <;> simp [fileQuestion, route]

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

/-- Filing a blocking question in M1 (`attachIssue .decision`) holds the project open — the close
    check cannot fire while the decision is open — and the filed issue pushes (S2). -/
theorem filed_decision_holds_open (c : Config) {p p' : Proj}
    (hs : next c p (.attachIssue .decision true) = some p') :
    next c p' .closeCheck = none ∧ route (choiActItem p' p.issues.length true true) = .push := by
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
    · exact open_choi_act_issue_pushes (x := Issue.new .decision) _ _ (by simp) (by simp [Issue.new])
        (by simp [Issue.new, Kind.isChoiAct])
  · cases hs

/-- The S6 item a project yields. -/
def projectItem (p : Proj) : Item :=
  .project (p.st == .active) (!p.issues.isEmpty) (p.issues.any (·.isOpen))

/-- Linking M3 to M1: S6 flags only a project on which the session's `closeCheck` would fire —
    the off-session close, which S6 sends to the morning brief as a closable project. Together with `closable_flagged_by_s6`, under a compliant config, S6 flags
    exactly those projects. -/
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
    `closeCheck` would fire is flagged by S6. -/
theorem closable_flagged_by_s6 (c : Config) (hc : c.compliant) (p : Proj)
    (h : (next c p .closeCheck).isSome = true) : route (projectItem p) = .morningBrief := by
  obtain ⟨_, _, _, h4⟩ := hc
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

/-- Some open issue of the project is withdrawn by a refusal (P9 could cancel it now). -/
def withdrawnOpen (p : Proj) : Bool :=
  (List.range p.issues.length).any fun k =>
    match p.issues[k]? with
    | some y => y.isOpen && withdrawn p.issues k y.kind
    | none => false

/-- The S7 item a project yields. -/
def refusalItem (p : Proj) : Item := .refusal (p.st == .active) (withdrawnOpen p)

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

def ruleConfig : Config := ⟨false, false, false, false, false, false⟩

theorem rule_config_compliant : ruleConfig.compliant := by
  simp [Config.compliant, ruleConfig]

/-- A promise closes with no act of choi in its history (P4: closing needs no act of choi). -/
theorem v1_choi_close_no_longer_holds :
    ∃ p h, Reach ruleConfig p h ∧ p.st = .closed ∧ ∀ e ∈ h, e.actor ≠ .choi := by
  let h := [Ev.firstIssue .impl true, .mergeImpl 0 .none, .closeCheck]
  obtain ⟨p, hr, hp⟩ := exists_reach_of_run ruleConfig h Proj.st .closed (by decide)
  exact ⟨p, h, hr, hp, by decide⟩

/-- Happy path with a reopen: an implementation, its verification and choi's go-ahead; choi
    closes the go-ahead, the production merge lands, verification closes on evidence, the
    project closes on its own; a serving issue attaches and reopens it; it closes again. -/
def happy : List Ev :=
  [.firstIssue .impl true, .attachIssue (.verif 0) true, .attachIssue (.goAhead 0) true,
   .choiCloses 2 .done, .mergeImpl 0 .prod, .closeOnEvidence 1 true, .closeCheck,
   .attachIssue .impl true, .mergeImpl 3 .none, .closeCheck]

theorem rule_happy_path_with_reopen :
    ∃ p, Reach ruleConfig p happy ∧ p.st = .closed ∧ p.issues.length = 4 :=
  exists_reach_of_run ruleConfig happy (fun p => (p.st, p.issues.length)) (.closed, 4) (by decide)
    |>.elim fun p ⟨hr, hp⟩ => ⟨p, hr, by simp_all, by simp_all⟩

theorem happy_path_reopens :
    ∃ p, Reach ruleConfig p (happy.take 8) ∧ p.st = .active := by
  obtain ⟨p, hr, hp⟩ :=
    exists_reach_of_run ruleConfig (happy.take 8) Proj.st .active (by decide)
  exact ⟨p, hr, hp⟩

/-- Without choi's go-ahead the production merge cannot occur. -/
theorem prod_merge_blocked_without_go_ahead :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true, .mergeImpl 0 .prod]
      = none := by decide

/-- S6 is reachable: the state just before the session's `closeCheck` is flagged. -/
theorem s6_reachable :
    ∃ p, Reach ruleConfig p (happy.take 6) ∧ route (projectItem p) = .morningBrief :=
  exists_reach_of_run ruleConfig (happy.take 6) (fun p => route (projectItem p)) .morningBrief
    (by decide)

/-- P8 happy path: the merge reaches no production; a deploy ladder step, its go-ahead (choi
    closes it Done) and a verification blocked by the deploy follow; the project closes on its
    own once the verification closes on evidence. -/
def deployRun : List Ev :=
  [.firstIssue .impl true, .attachIssue (.deploy 0) true, .attachIssue (.verif 1) true,
   .attachIssue (.goAhead 1) true, .mergeImpl 0 .none, .choiCloses 3 .done, .deployStep 1 .prod,
   .closeOnEvidence 2 true, .closeCheck]

theorem rule_deploy_path :
    ∃ p, Reach ruleConfig p deployRun ∧ p.st = .closed ∧ p.issues.length = 4 :=
  exists_reach_of_run ruleConfig deployRun (fun p => (p.st, p.issues.length)) (.closed, 4)
    (by decide) |>.elim fun p ⟨hr, hp⟩ => ⟨p, hr, by simp_all, by simp_all⟩

/-- Without choi's go-ahead closed Done, the production deploy cannot occur. -/
theorem prod_deploy_blocked_without_go_ahead :
    run ruleConfig (deployRun.take 5 ++ [.deployStep 1 .prod]) = none := by decide

/-- The deploy step waits for the implementation merge, go-ahead or not. -/
theorem deploy_blocked_before_merge :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.deploy 0) true,
      .attachIssue (.goAhead 1) true, .choiCloses 2 .done, .deployStep 1 .prod] = none := by
  decide

/-- A decision choi closes Canceled is closed: it does not hold the project open. (A go-ahead
    closed Canceled is closed too, but the step it gated stays open: `refused_project_cannot_close`.) -/
theorem canceled_decision_lets_project_close :
    ∃ p, Reach ruleConfig p [.firstIssue .impl true, .attachIssue .decision true,
      .choiCloses 1 .canceled, .mergeImpl 0 .none, .closeCheck] ∧ p.st = .closed :=
  exists_reach_of_run ruleConfig _ Proj.st .closed (by decide)

/-- The ladder-ordering convention (M1 rules) is not enforced by a transition: where the session
    runs P4's `closeCheck` in the same pass, a ladder issue attached after the last implementation
    merge finds the project closed and reopens it (P5). -/
def lateLadder : List Ev :=
  [.firstIssue .impl true, .mergeImpl 0 .none, .closeCheck, .attachIssue (.verif 0) true]

theorem ladder_order_is_convention :
    (∃ p, Reach ruleConfig p (lateLadder.take 3) ∧ p.st = .closed) ∧
      ∃ q, Reach ruleConfig q lateLadder ∧ q.st = .active :=
  ⟨exists_reach_of_run ruleConfig _ Proj.st .closed (by decide),
   exists_reach_of_run ruleConfig _ Proj.st .active (by decide)⟩

/-- The deploy-blocker rule (M1 rules, I2) is not enforced by a transition: a verification that
    names the implementation instead of its deploy issue closes on "evidence" while the deploy is
    still open. -/
def deployBlockerSkipped : List Ev :=
  [.firstIssue .impl true, .attachIssue (.deploy 0) true, .attachIssue (.verif 0) true,
   .mergeImpl 0 .none, .closeOnEvidence 2 true]

theorem deploy_blocker_is_convention :
    ∃ p, Reach ruleConfig p deployBlockerSkipped ∧
      p.issues.any (fun y => y.kind.isDeploy && y.isOpen) = true ∧
      p.issues.any (fun y => y.kind.isVerif && !y.isOpen) = true :=
  exists_reach_of_run ruleConfig deployBlockerSkipped
    (fun p => (p.issues.any (fun y => y.kind.isDeploy && y.isOpen),
               p.issues.any (fun y => y.kind.isVerif && !y.isOpen))) (true, true) (by decide)
    |>.elim fun p ⟨hr, hp⟩ => ⟨p, hr, by simp_all, by simp_all⟩

/-- S7: choi refuses the implementation's go-ahead; the implementation and its verification stay
    open. -/
def refusedRun : List Ev :=
  [.firstIssue .impl true, .attachIssue (.verif 0) true, .attachIssue (.goAhead 0) true,
   .choiCloses 2 .canceled]

/-- S7 is reachable: the refused project goes to the morning brief. -/
theorem refused_project_to_brief :
    ∃ p, Reach ruleConfig p refusedRun ∧ route (refusalItem p) = .morningBrief :=
  exists_reach_of_run ruleConfig refusedRun (fun p => route (refusalItem p)) .morningBrief
    (by decide)

/-- The refused project cannot close while its gated issues are open. -/
theorem refused_project_cannot_close :
    run ruleConfig (refusedRun ++ [.closeCheck]) = none := by decide

/-- P9: cancelling the refused implementation withdraws its verification (the cascade); once both
    are cancelled S7 no longer flags the project while it is still Active, and the close check
    then closes it. -/
theorem cancelled_refused_project_closes :
    (∃ p, Reach ruleConfig p (refusedRun ++ [.cancelGated 0 true, .cancelGated 1 true]) ∧
      p.st = .active ∧ route (refusalItem p) = .silent) ∧
    ∃ q, Reach ruleConfig q
      (refusedRun ++ [.cancelGated 0 true, .cancelGated 1 true, .closeCheck]) ∧
      q.st = .closed :=
  ⟨exists_reach_of_run ruleConfig _ (fun p => (p.st, route (refusalItem p))) (.active, .silent)
      (by decide) |>.elim fun p ⟨hr, hp⟩ => ⟨p, hr, by simp_all, by simp_all⟩,
   exists_reach_of_run ruleConfig _ Proj.st .closed (by decide)⟩

/-- P9 cancels only a withdrawn issue: without a refusal, the implementation cannot be cancelled. -/
theorem cancel_needs_refusal :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true, .cancelGated 0 true]
      = none := by decide

/-- P9 cancels only on choi's recorded word: a refusal alone does not cancel the step. -/
theorem cancel_needs_choi_word :
    run ruleConfig (refusedRun ++ [.cancelGated 0 false]) = none := by decide

/-- P9 reads the issue's own step: a refusal of another implementation's step does not withdraw
    this one. -/
theorem unrelated_refusal_cannot_cancel :
    run ruleConfig [.firstIssue .impl true, .attachIssue .impl true,
      .attachIssue (.goAhead 0) true, .choiCloses 2 .canceled, .cancelGated 1 true] = none := by
  decide

/-- I2: a verification cannot close on evidence before its blocker is closed Done — neither while
    the blocker is open nor after the blocker was cancelled. -/
theorem verification_waits_for_done_blocker :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.verif 0) true,
      .closeOnEvidence 1 true] = none ∧
    run ruleConfig (refusedRun ++ [.cancelGated 0 true, .closeOnEvidence 1 true]) = none := by
  decide

/-! ## 5. Negative controls — the conventions the rule replaces break the invariants -/

def oldBranchNaming : Config := ⟨true, false, false, false, false, false⟩
def parentWithAutoClose : Config := ⟨false, true, true, false, false, false⟩
def verifSubIssueAutoClose : Config := ⟨false, false, false, true, true, false⟩
def emptyProjects : Config := ⟨false, false, false, false, false, true⟩

/-- N1 (witness ROO-315): the chart id on the branch closes the promise while an issue of it
    stays open. -/
theorem n1_old_branch_naming_closes_with_open_issue :
    ∃ p h, Reach oldBranchNaming p h ∧ p.st = .closed ∧ p.issues.any (·.isOpen) = true := by
  let h := [Ev.firstIssue .impl true, .attachIssue (.verif 0) true, .mergeCarryingChart]
  obtain ⟨p, hr, hp⟩ :=
    exists_reach_of_run oldBranchNaming h (fun p => (p.st, p.issues.any (·.isOpen)))
      (.closed, true) (by decide)
  exact ⟨p, h, hr, by simp_all, by simp_all⟩

/-- N2: a parent issue as the promise, Parent auto-close on — the last child (implementation)
    merges and the promise closes while the verification sibling, not a child, stays open. -/
theorem n2_parent_autoclose_closes_with_open_sibling :
    ∃ p h, Reach parentWithAutoClose p h ∧ p.st = .closed ∧
      ∃ x ∈ p.issues, x.kind.isVerif = true ∧ x.isOpen = true := by
  let h := [Ev.firstIssue .impl true, .attachIssue (.verif 0) true, .mergeImpl 0 .none,
            .lastChildMerged]
  obtain ⟨p, hr, hp⟩ :=
    exists_reach_of_run parentWithAutoClose h
      (fun p => (p.st, p.issues.any (fun x => x.kind.isVerif && x.isOpen))) (.closed, true)
      (by decide)
  refine ⟨p, h, hr, by simp_all, ?_⟩
  have : p.issues.any (fun x => x.kind.isVerif && x.isOpen) = true := by simp_all
  simp only [List.any_eq_true, Bool.and_eq_true] at this
  exact this

/-- N3 (cf. ROO-317, ROO-323, FD-2699): verification as a sub-issue, Sub-issue auto-close on —
    it closes without evidence, before its blockers were Done. -/
theorem n3_subissue_verif_closes_without_evidence :
    ∃ s h, VReach verifSubIssueAutoClose s h ∧ s.v = .closed ∧ s.evidenced = false ∧
      s.blockersDone = false := by
  refine ⟨⟨false, .closed, false⟩, [.parentDone], ?_, rfl, rfl, rfl⟩
  exact VReach.step (h := []) VReach.init (by decide)

/-- N4: a project allowed to exist with no issue closes vacuously. -/
theorem n4_empty_project_closes_vacuously :
    ∃ p h, Reach emptyProjects p h ∧ p.st = .closed ∧ p.issues = [] := by
  let h := [Ev.createEmpty, .closeCheck]
  obtain ⟨p, hr, hp⟩ :=
    exists_reach_of_run emptyProjects h (fun p => (p.st, p.issues)) (.closed, []) (by decide)
  exact ⟨p, h, hr, by simp_all, by simp_all⟩

/-! ## 6. The filing control and the runs that pin the go-ahead gate -/

/-- A chart question naming choi that *blocks* a named step, left unfiled, is routed nowhere: S2
    covers only open issues of choi's act, S4 only non-blocking questions. The rule files such a
    question as a decision issue (`fileQuestion`), which pushes (`filed_blocking_decision_pushes`). -/
theorem finding_blocking_chart_question_silent :
    route (.question true false true) = .silent := by
  simp [route]

/-- P7: a go-ahead choi closes Canceled (refusal) does not admit the production merge. -/
theorem canceled_go_ahead_blocks_prod_merge :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
      .choiCloses 1 .canceled, .mergeImpl 0 .prod] = none := by decide

/-- The same run with the go-ahead closed Done (approval) admits the merge. -/
theorem done_go_ahead_admits_prod_merge :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
      .choiCloses 1 .done, .mergeImpl 0 .prod] ≠ none := by decide

/-- P7: a refusal binds even where the merge is judged to have no production effect. -/
theorem refusal_binds_merge_with_no_effect :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
      .choiCloses 1 .canceled, .mergeImpl 0 .none] = none := by decide

/-- P7: the same for the deploy step. -/
theorem refusal_binds_deploy_with_no_effect :
    run ruleConfig (deployRun.take 5 ++ [.choiCloses 3 .canceled, .deployStep 1 .none]) = none := by
  decide

/-- P7: a later refusal overrides an earlier approval for the same step. -/
theorem later_refusal_overrides_approval :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
      .attachIssue (.goAhead 0) true, .choiCloses 1 .done, .choiCloses 2 .canceled,
      .mergeImpl 0 .prod] = none := by decide

/-- P7: an open go-ahead blocks its step even where the merge is judged to have no production
    effect. -/
theorem open_go_ahead_blocks_merge :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true, .mergeImpl 0 .none]
      = none := by decide

/-- P7: a re-ask after a refusal is a new go-ahead issue; closed Done, it admits the merge. -/
theorem reask_after_refusal_admits :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
      .choiCloses 1 .canceled, .attachIssue (.goAhead 0) true, .choiCloses 2 .done,
      .mergeImpl 0 .prod] ≠ none := by decide

end PromiseUnit
