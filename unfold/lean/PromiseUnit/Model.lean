/-!
Promise unit: a model of the Linear management rule's three state machines — the promise
(one Linear project holding a list of issues), the issue pair (implementation issue + post-merge
verification sibling), and signal routing (what reaches choi). Core Lean 4 only.

What this file is. A model: the transition and routing defs below read `transitions.md` (rows
cited as P#, I#, S#, N#), and each theorem is true of these definitions. Linear team settings and the
conventions the rule replaces are `Config` parameters; the judgments `transitions.md` lists are
inputs carried on events or on the M3 items observed, opaque to the model. What the model assumes, and what
it leaves to the session or leaves open, is listed once, in the rules and notes under each table
of `transitions.md`;
row P6 of that table says what this single-project model leaves out. An issue's identity is its
list index. What Linear and sessions actually do is outside it.
-/
namespace PromiseUnit

/-! ## 0. Actors, parameters, judgments -/

inductive Actor | choi | session | git | aiward | morningBrief
  deriving DecidableEq, Repr

/-- Judgment: what a merge or deploy step does to production. -/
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

/-- The configuration the invariants need: no chart issue id on the branch, a parent issue as the
    promise only with parent auto-close off, no verification filed as a sub-issue, no empty
    project. Which promise shape each workspace uses is the Scope line of `transitions.md`;
    `ruleConfig` is the personal rule's. -/
def Config.compliant (c : Config) : Prop :=
  c.chartOnBranch = false ∧ (c.promiseAsParentIssue = true → c.parentAutoClose = false) ∧
    c.verifAsSubIssue = false ∧ c.emptyAllowed = false

/-! ## 1. M1 — Promise (one project, a list of issues) -/

/-- An issue's kind. `verif b`: a post-merge verification blocked by issue `b`. `deploy a`: the
    deploy ladder step for implementation issue `a`, where production runs apart from the merge
    (P8). `goAhead j`: choi's go-ahead for step `j`, the implementation or deploy issue that
    reaches production. `decision`: another act of choi a step waits on. Which acts of choi are
    issues, and the filing of a blocking question, are the M1 rules (`fileQuestion`). -/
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
  | mergeImpl (i : Nat) (eff : ProdEffect)           -- I1 (git), behind the P7 gate; P3 or P4's closing half
  | closeOnEvidence (i : Nat) (allCriteria : Bool)   -- I5 (session); P3 or P4's closing half
  | choiCloses (i : Nat) (r : Resolution)            -- P7 (choi): closes his own act's issue
  | deployStep (i : Nat) (eff : ProdEffect)          -- P8 (session), behind the P7 gate
  | cancelGated (i : Nat) (choiWord : Bool)          -- P9 (session, on choi's recorded word)
  | closeCheck                                       -- P4 (session, same pass)
  | mergeCarryingChart                               -- N1 (git)
  | createEmpty                                      -- N4 (session)
  deriving DecidableEq, Repr

def Ev.actor : Ev → Actor
  | .firstIssue _ _ | .attachIssue _ _ | .closeOnEvidence _ _ | .closeCheck | .createEmpty
  | .deployStep _ _ | .cancelGated _ _ => .session
  | .mergeImpl _ _ | .mergeCarryingChart => .git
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

/-- N2: under a parent issue as the promise with Parent auto-close on, the merge that leaves every
    implementation child closed Done also closes the promise. -/
def parentAutoCloses (c : Config) (l : List Issue) : Bool :=
  c.promiseAsParentIssue && c.parentAutoClose &&
    l.all (fun y => y.kind != .impl || (!y.isOpen && y.res == some .done))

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
          then
            let l := p.issues.set i
              { x with isOpen := false, closedBy := some .git, res := some .done }
            some ⟨if parentAutoCloses c l = true then .closed else .active, l⟩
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

/-- Reachable project states, with the event history that reached them. -/
inductive Reach (c : Config) : Proj → List Ev → Prop
  | init : Reach c Proj.init []
  | step {p p' : Proj} {h : List Ev} {e : Ev} :
      Reach c p h → next c p e = some p' → Reach c p' (h ++ [e])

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

/-- Under a compliant configuration N2's auto-close never fires. -/
theorem parentAutoCloses_compliant {c : Config} (hc : c.compliant) (l : List Issue) :
    parentAutoCloses c l = false := by
  obtain ⟨_, h2, _, _⟩ := hc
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
  obtain ⟨h1, h2, _, h4⟩ := hc
  intro p h hr
  induction hr with
  | init => simp [Proj.init]
  | @step p p' h e hr hs ih =>
    obtain ⟨ia, ic⟩ := ih
    cases e <;> simp only [next] at hs <;> (split at hs <;> (try split at hs) <;> cases hs) <;>
      simp_all [List.all_eq_true, List.set_eq_nil_iff]

/-- Under a compliant config, a step that yields a closed project is `closeCheck`, taken with
    ≥1 issue and none open. -/
theorem closing_step (c : Config) (hc : c.compliant) (p p' : Proj) (e : Ev)
    (hs : next c p e = some p') (hcl : p'.st = .closed) :
    e = .closeCheck ∧ p.issues ≠ [] ∧ ∀ x ∈ p.issues, x.isOpen = false := by
  have hpa := parentAutoCloses_compliant hc
  obtain ⟨h1, h2, _, h4⟩ := hc
  cases e <;> simp only [next] at hs <;> (split at hs <;> (try split at hs) <;> cases hs) <;> simp_all [List.all_eq_true]

/-- An active compliant project is never empty (P1; the P1/P4 overlap is in the M1 rules). -/
theorem active_nonempty (c : Config) (hc : c.compliant) {p : Proj} {h : List Ev}
    (hr : Reach c p h) (ha : p.st = .active) : p.issues ≠ [] :=
  (closed_invariant c hc hr).1 ha

/-! ### Invariant 2 — a closed promise reopens only when a serving issue attaches -/

theorem reopen_only_by_attach (c : Config) (p p' : Proj) (e : Ev)
    (hs : next c p e = some p') (hcl : p.st = .closed) (hact : p'.st = .active) :
    ∃ k, e = .attachIssue k true := by
  cases e <;> simp only [next] at hs <;> (split at hs <;> (try split at hs) <;> cases hs) <;> simp_all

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
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      intro j x hj hcb
      cases j with
      | zero => simp at hj; subst hj; simp [Issue.new] at hcb
      | succ n => simp at hj
    | createEmpty => simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs); simp
    | attachIssue k s =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      exact idx_append ih' (by simp [Issue.new])
    | mergeImpl i eff =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      exact idx_set ih' (by simp)
    | deployStep i eff =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      exact idx_set ih' (by simp)
    | closeOnEvidence i a =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      exact idx_set ih' (by simp)
    | cancelGated i w =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      exact idx_set ih' (by simp)
    | choiCloses i r =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      rename_i x _ g
      exact idx_set ih' (fun _ => ⟨g.2.1, r, rfl, by simp⟩)
    | closeCheck => simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs); exact ih'
    | mergeCarryingChart => simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs); exact ih'

/-- choi approved step `j`: the latest go-ahead for it, at index `k = latestGoAheadIdx`, is closed
    by choi as Done, and its own `choiCloses k .done` event is in the history. -/
abbrev approvedLatest (l : List Issue) (h : List Ev) (j : Nat) : Prop :=
  ∃ k x, latestGoAheadIdx l j = some k ∧ l[k]? = some x ∧
    x.isOpen = false ∧ x.closedBy = some .choi ∧ x.res = some .done ∧
    Ev.choiCloses k .done ∈ h

/-- The witness `approvedLatest` names is a go-ahead for step `j`, and it is `latestGoAhead`. -/
theorem approvedLatest_derives {l : List Issue} {j k : Nat} {x : Issue}
    (hk : latestGoAheadIdx l j = some k) (hx : l[k]? = some x) :
    x.kind = .goAhead j ∧ latestGoAhead l j = some x := by
  obtain ⟨y, hy, hyk⟩ := latestGoAheadIdx_spec hk
  rw [hx] at hy; cases hy
  refine ⟨hyk, ?_⟩
  simp [latestGoAhead, hk, hx]

/-- A go-ahead `goAheadDoneFor` finds was approved by choi (`approvedLatest`). -/
theorem go_ahead_done_traces_to_choi (c : Config) {p : Proj} {h : List Ev} {j : Nat}
    (hr : Reach c p h) (hg : goAheadDoneFor p.issues j = true) :
    approvedLatest p.issues h j := by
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
    exact ⟨k, y, hki, hyk, ho, hcb, hres, hk'⟩

/-- A production or unknown-effect merge requires choi's approval of that implementation issue
    (`approvedLatest`, P7). -/
theorem prod_merge_needs_choi_go_ahead (c : Config) {p p' : Proj} {h : List Ev} {i : Nat}
    {eff : ProdEffect} (hr : Reach c p h) (hs : next c p (.mergeImpl i eff) = some p')
    (he : eff ≠ .none) :
    approvedLatest p.issues h i := by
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

/-- P8: a production or unknown-effect deploy requires choi's approval of that deploy issue
    (`approvedLatest`). That the implementation issue it follows is already closed is
    `deploy_after_impl_closed`. -/
theorem prod_deploy_needs_choi_go_ahead (c : Config) {p p' : Proj} {h : List Ev} {i : Nat}
    {eff : ProdEffect} (hr : Reach c p h) (hs : next c p (.deployStep i eff) = some p')
    (he : eff ≠ .none) :
    approvedLatest p.issues h i := by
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

/-- A deploy issue is closed by a session — neither a merge (git) nor choi closes it — either
    Done through its own `deployStep` event or Canceled through its own `cancelGated` event (P9),
    each the event naming its index. -/
theorem deploy_closed_by_own_event (c : Config) :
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
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      intro j x hj hd ho
      cases j with
      | zero => simp at hj; subst hj; simp [Issue.new] at ho
      | succ n => simp at hj
    | createEmpty => simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs); simp
    | attachIssue k s =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      exact idx_append ih' (by simp [Issue.new])
    | mergeImpl i eff =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      rename_i x _ g
      exact idx_set ih' (by simp [g.2.1, Kind.isDeploy])
    | deployStep i eff =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      exact idx_set ih' (fun _ _ => ⟨rfl, Or.inl ⟨rfl, eff, by simp⟩⟩)
    | cancelGated i w =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      rename_i x _ g
      have hw : w = true := g.2.2.2
      subst hw
      exact idx_set ih' (fun _ _ => ⟨rfl, Or.inr ⟨rfl, by simp⟩⟩)
    | closeOnEvidence i a =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      rename_i x _ g
      refine idx_set ih' ?_
      intro hd
      have hv := g.2.1
      cases hk : x.kind <;> simp_all [Kind.isVerif, Kind.isDeploy]
    | choiCloses i r =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      rename_i x _ g
      refine idx_set ih' ?_
      intro hd
      have hca := g.2.1
      cases hk : x.kind <;> simp_all [Kind.isDeploy, Kind.isChoiAct]
    | closeCheck => simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs); exact ih'
    | mergeCarryingChart => simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs); exact ih'

/-- An implementation issue closes either Done by git through its own `mergeImpl` event (I1), or
    Canceled by a session on choi's recorded word through its own `cancelGated` event (P9). -/
theorem impl_closed_by (c : Config) :
    ∀ {p : Proj} {h : List Ev}, Reach c p h →
      ∀ j x, p.issues[j]? = some x → x.kind = .impl → x.isOpen = false →
        (x.closedBy = some .git ∧ x.res = some .done ∧ ∃ eff, Ev.mergeImpl j eff ∈ h) ∨
        (x.closedBy = some .session ∧ x.res = some .canceled ∧
          Ev.cancelGated j true ∈ h) := by
  intro p h hr
  induction hr with
  | init => simp [Proj.init]
  | @step p p' h e hr hs ih =>
    have ih' : ∀ j x, p.issues[j]? = some x → x.kind = .impl → x.isOpen = false →
        (x.closedBy = some .git ∧ x.res = some .done ∧
          ∃ eff, Ev.mergeImpl j eff ∈ h ++ [e]) ∨
        (x.closedBy = some .session ∧ x.res = some .canceled ∧
          Ev.cancelGated j true ∈ h ++ [e]) := by
      intro j x hx hk ho
      rcases ih j x hx hk ho with ⟨a, b, eff, hj⟩ | ⟨a, b, hj⟩
      · exact Or.inl ⟨a, b, eff, List.mem_append_left _ hj⟩
      · exact Or.inr ⟨a, b, List.mem_append_left _ hj⟩
    cases e with
    | firstIssue k t =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      intro j x hj hk ho
      cases j with
      | zero => simp at hj; subst hj; simp [Issue.new] at ho
      | succ n => simp at hj
    | createEmpty => simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs); simp
    | attachIssue k s =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      exact idx_append ih' (by simp [Issue.new])
    | mergeImpl i eff =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      exact idx_set ih' (fun _ _ => Or.inl ⟨rfl, rfl, eff, by simp⟩)
    | deployStep i eff =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      rename_i x _ g
      refine idx_set ih' ?_
      intro hk
      have hd := g.2.1
      cases hk' : x.kind <;> simp_all [Kind.isDeploy]
    | cancelGated i w =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      rename_i x _ g
      have hw : w = true := g.2.2.2
      subst hw
      exact idx_set ih' (fun _ _ => Or.inr ⟨rfl, rfl, by simp⟩)
    | closeOnEvidence i a =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      rename_i x _ g
      refine idx_set ih' ?_
      intro hk
      have hv := g.2.1
      cases hk' : x.kind <;> simp_all [Kind.isVerif]
    | choiCloses i r =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      rename_i x _ g
      refine idx_set ih' ?_
      intro hk
      have hca := g.2.1
      cases hk' : x.kind <;> simp_all [Kind.isChoiAct]
    | closeCheck => simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs); exact ih'
    | mergeCarryingChart => simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs); exact ih'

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
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      intro j x hj hv ho
      cases j with
      | zero => simp at hj; subst hj; simp [Issue.new] at ho
      | succ n => simp at hj
    | createEmpty => simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs); simp
    | attachIssue k s =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      exact idx_append ih' (by simp [Issue.new])
    | mergeImpl i eff =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      rename_i x _ g
      exact idx_set ih' (by simp [g.2.1, Kind.isVerif])
    | deployStep i eff =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      rename_i x _ g
      refine idx_set ih' ?_
      intro hv
      have hd := g.2.1
      cases hk : x.kind <;> simp_all [Kind.isVerif, Kind.isDeploy]
    | closeOnEvidence i a =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      rename_i x _ g
      have ha : a = true := g.2.2.2.1
      subst ha
      exact idx_set ih' (fun _ _ => ⟨rfl, Or.inl ⟨rfl, rfl, by simp⟩⟩)
    | cancelGated i w =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      rename_i x _ g
      have hw : w = true := g.2.2.2
      subst hw
      exact idx_set ih' (fun _ _ => ⟨rfl, Or.inr ⟨rfl, by simp⟩⟩)
    | choiCloses i r =>
      simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs)
      rename_i x _ g
      refine idx_set ih' ?_
      intro hv
      have hca := g.2.1
      cases hk : x.kind <;> simp_all [Kind.isVerif, Kind.isChoiAct]
    | closeCheck => simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs); exact ih'
    | mergeCarryingChart => simp only [next] at hs; (split at hs <;> (try split at hs) <;> cases hs); exact ih'

/-! ## 2. M2 — Issue pair status

What `blockersDone` observes, and what M2 models beside M1, are the notes under M2's table in
`transitions.md`. M1's `blockerDone` reads which issue the named blocker is; a verification
withdrawn by a refusal (P9) is M1's `cancelGated`. -/

inductive VState | blocked | unblocked | held | closed
  deriving DecidableEq, Repr

structure Pair where
  blockersDone : Bool
  v         : VState
  evidenced : Bool
  deriving DecidableEq, Repr

def Pair.init : Pair := ⟨false, .blocked, false⟩

inductive VEv
  | blockersDone                         -- I2: named blocker observed Done (I1 git or P8 session)
  | take                                 -- I3 (session)
  | release                              -- I4 (session)
  | closeOnEvidence (allCriteria : Bool) -- I5 (session)
  | parentDone                           -- N3 (git): the parent of a sub-issue verification is Done
  deriving DecidableEq, Repr

def vnext (c : Config) (s : Pair) : VEv → Option Pair
  | .blockersDone =>
      if s.blockersDone = false ∧ s.v = .blocked then
        some { s with blockersDone := true, v := .unblocked }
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
        exact ⟨fun _ => rfl, fun hcl => by simp at hcl⟩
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
  | refusal (active refusedOpen : Bool)                                -- S7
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

/-- A verification Held or Unblocked, its named blocker Done and no live session working it,
    routes to the morning brief (S3 row). -/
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
    decision issue — open, naming the step that waits on it; any other question stays a chart
    question. `stillPending` is S2's own judgment (the PR, the holding session and later decision
    comments checked), an input apart from the chart's `settled`. In M1 the filing is
    `attachIssue .decision`: `filed_decision_holds_open` proves that in the state just after the
    attach the close check fails. -/
def fileQuestion (namesChoi settled blocksNamedStep stillPending : Bool) : Item :=
  if namesChoi = true ∧ settled = false ∧ blocksNamedStep = true then
    .choiActIssue true true stillPending
  else .question namesChoi settled blocksNamedStep

/-- Once filed and still pending under S2's judgment, a blocking decision of choi's pushes (S2);
    left unfiled it is silent (`finding_blocking_chart_question_silent`). -/
theorem filed_blocking_decision_pushes :
    route (fileQuestion true false true true) = .push := by
  simp [fileQuestion, route]

/-- A filed decision S2 judges no longer pending (the PR or the holding session records the
    answer) is silent, whatever the chart still lists. -/
theorem filed_answered_decision_silent :
    route (fileQuestion true false true false) = .silent := by
  simp [fileQuestion, route]

/-- An unsettled question naming choi that blocks no named step stays a chart question and goes
    to the morning brief (S4). -/
theorem nonblocking_choi_question_to_brief (p : Bool) :
    route (fileQuestion true false false p) = .morningBrief := by
  simp [fileQuestion, route]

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
    item `fileQuestion` files for a blocking question, for either pending judgment: the filing and
    the observation of the filed issue route alike. -/
theorem filed_question_is_choi_act_item (p : Proj) (i : Nat) (pending : Bool) {x : Issue}
    (hx : p.issues[i]? = some x) (hk : x.kind = .decision) (ho : x.isOpen = true) :
    choiActItem p i true pending = fileQuestion true false true pending := by
  simp [choiActItem, fileQuestion, hx, hk, ho, Kind.isChoiAct]

/-- Filing a blocking question in M1 (`attachIssue .decision`): in the state just after the
    decision attaches, the close check cannot fire, and under S2's judgments that a step waits on
    it and that it is still pending the filed issue pushes (S2). That it pushes only under those
    judgments is `push_only_for_s2`; `open_choi_act_issue_pushes` is the push for any open act of
    choi. -/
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
    the off-session close, which S6 sends to the morning brief as a closable project. Together
    with `closable_flagged_by_s6`, under a compliant config, S6 flags exactly those projects. -/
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

/-- The issue at index `j` is gated on step `s`: `s` itself, a deploy after `s`, a verification
    blocked by `s`, or a verification blocked by a deploy after `s`. -/
def gatedOn (l : List Issue) (s j : Nat) : Bool :=
  j == s ||
    match l[j]? with
    | some y =>
      match y.kind with
      | .deploy a => a == s
      | .verif b =>
        b == s ||
          match l[b]? with
          | some d => d.kind == .deploy s
          | none => false
      | _ => false
    | none => false

/-- S7: some step is refused (`refused`: its latest go-ahead closed Canceled by choi) while an
    issue gated on it is open. A re-ask files a newer go-ahead, so the step is no longer refused. -/
def refusedOpen (p : Proj) : Bool :=
  (List.range p.issues.length).any fun s =>
    refused p.issues s &&
      (List.range p.issues.length).any fun j =>
        gatedOn p.issues s j && (p.issues[j]?.any (·.isOpen))

/-- The S7 item a project yields. -/
def refusalItem (p : Proj) : Item := .refusal (p.st == .active) (refusedOpen p)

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

/-- Some history closes a promise with no act of choi in it (P4: closing needs no act of
    choi). -/
theorem close_needs_no_choi_act :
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

/-- With the step's go-ahead filed and still open, the production merge cannot occur. -/
theorem prod_merge_blocked_by_open_go_ahead :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true, .mergeImpl 0 .prod]
      = none := by decide

/-- With no go-ahead filed for the step, the production merge cannot occur. -/
theorem prod_merge_blocked_with_no_go_ahead :
    run ruleConfig [.firstIssue .impl true, .mergeImpl 0 .prod] = none := by decide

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

/-- With the deploy step's go-ahead filed and still open, the production deploy cannot occur. -/
theorem prod_deploy_blocked_by_open_go_ahead :
    run ruleConfig (deployRun.take 5 ++ [.deployStep 1 .prod]) = none := by decide

/-- With its go-ahead closed Done, the deploy step still waits for the implementation merge;
    `deploy_after_impl_closed` states this for every deploy step. -/
theorem deploy_blocked_before_merge :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.deploy 0) true,
      .attachIssue (.goAhead 1) true, .choiCloses 2 .done, .deployStep 1 .prod] = none := by
  decide

/-- In this run a decision choi closes Canceled does not hold the project open: it closes once
    the implementation merges. (A go-ahead closed Canceled is closed too, but the step it gated
    stays open: `refused_project_cannot_close`.) -/
theorem canceled_decision_lets_project_close :
    ∃ p, Reach ruleConfig p [.firstIssue .impl true, .attachIssue .decision true,
      .choiCloses 1 .canceled, .mergeImpl 0 .none, .closeCheck] ∧ p.st = .closed :=
  exists_reach_of_run ruleConfig _ Proj.st .closed (by decide)

/-- The ladder-ordering convention (M1 rules) is not enforced by a transition: where the last
    implementation merged was the project's last open issue and the session runs P4's
    `closeCheck` in the same pass, a ladder issue attached after that merge finds the project
    closed and reopens it (P5). -/
def lateLadder : List Ev :=
  [.firstIssue .impl true, .mergeImpl 0 .none, .closeCheck, .attachIssue (.verif 0) true]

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

/-- P9 admits cancelling a deploy whose own go-ahead choi closed Canceled, on choi's word. -/
theorem refused_deploy_cancellable :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.deploy 0) true,
      .attachIssue (.goAhead 1) true, .mergeImpl 0 .none, .choiCloses 2 .canceled,
      .cancelGated 1 true] ≠ none := by decide

/-- In `refusedRun`'s state, with its gated issues open, the close check fails. -/
theorem refused_project_cannot_close :
    run ruleConfig (refusedRun ++ [.closeCheck]) = none := by decide

/-- P9: cancelling the refused implementation makes its verification cancellable; once both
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

/-- With the refused implementation cancelled, its verification still open and no re-ask, S7
    still sends the project to the morning brief. -/
theorem refused_dependent_keeps_s7 :
    ∃ p, Reach ruleConfig p (refusedRun ++ [.cancelGated 0 true]) ∧
      route (refusalItem p) = .morningBrief :=
  exists_reach_of_run ruleConfig _ (fun p => route (refusalItem p)) .morningBrief (by decide)

/-- S7 through a deploy alone (settled S7 text): choi refuses the implementation's go-ahead and
    the implementation is cancelled; the deploy after it is the only open gated issue, and S7
    still sends the project to the morning brief. -/
theorem deploy_alone_keeps_s7 :
    ∃ p, Reach ruleConfig p [.firstIssue .impl true, .attachIssue (.deploy 0) true,
      .attachIssue (.goAhead 0) true, .choiCloses 2 .canceled, .cancelGated 0 true] ∧
      route (refusalItem p) = .morningBrief ∧ p.issues.map (·.isOpen) = [false, true, false] :=
  exists_reach_of_run ruleConfig _ (fun p => (route (refusalItem p), p.issues.map (·.isOpen)))
    (.morningBrief, [false, true, false]) (by decide)
    |>.elim fun p ⟨hr, hp⟩ => ⟨p, hr, by simp_all, by simp_all⟩

/-- P9's cascade on a deploy: once the refused implementation is cancelled, the deploy after it
    can be cancelled on choi's word. -/
theorem deploy_after_cancelled_impl_cancellable :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.deploy 0) true,
      .attachIssue (.goAhead 0) true, .choiCloses 2 .canceled, .cancelGated 0 true,
      .cancelGated 1 true] ≠ none := by decide

/-- P9 on an implementation: with its go-ahead open (no refusal), it cannot be cancelled. The
    guard for every cancel is `cancel_step_guard`. -/
theorem cancel_needs_refusal :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true, .cancelGated 0 true]
      = none := by decide

/-- P9 on the refused implementation of `refusedRun`: without choi's recorded word it cannot be
    cancelled. The guard for every cancel is `cancel_step_guard`. -/
theorem cancel_needs_choi_word :
    run ruleConfig (refusedRun ++ [.cancelGated 0 false]) = none := by decide

/-- P9 reads the issue's own step: in this run a refusal of another implementation's step does
    not withdraw this one. -/
theorem unrelated_refusal_cannot_cancel :
    run ruleConfig [.firstIssue .impl true, .attachIssue .impl true,
      .attachIssue (.goAhead 0) true, .choiCloses 2 .canceled, .cancelGated 1 true] = none := by
  decide

/-- P9 on a deploy: with no refusal of its step and its implementation merged, a deploy cannot be
    cancelled, even on choi's word. -/
theorem deploy_cancel_needs_refusal :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.deploy 0) true,
      .mergeImpl 0 .none, .cancelGated 1 true] = none := by decide

/-- P9 on a verification: with its blocker open, and with its blocker merged, the verification
    cannot be cancelled, even on choi's word. -/
theorem verif_cancel_needs_canceled_blocker :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.verif 0) true,
      .cancelGated 1 true] = none ∧
    run ruleConfig [.firstIssue .impl true, .attachIssue (.verif 0) true,
      .mergeImpl 0 .none, .cancelGated 1 true] = none := by decide

/-- I2: with its blocker open, and with its blocker cancelled, a verification cannot close on
    evidence. -/
theorem verification_waits_for_done_blocker :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.verif 0) true,
      .closeOnEvidence 1 true] = none ∧
    run ruleConfig (refusedRun ++ [.cancelGated 0 true, .closeOnEvidence 1 true]) = none := by
  decide

/-- M2 under the rule (I2–I5): from `Pair.init`, the named blocker is observed Done, a session
    takes the verification, and it closes on evidence. -/
theorem verif_pair_closes_under_rule :
    VReach ruleConfig ⟨true, .closed, true⟩
      [.blockersDone, .take, .closeOnEvidence true] := by
  have h1 : VReach ruleConfig ⟨true, .unblocked, false⟩ [.blockersDone] :=
    VReach.step (h := []) VReach.init (by decide)
  have h2 : VReach ruleConfig ⟨true, .held, false⟩ [.blockersDone, .take] :=
    VReach.step (h := [.blockersDone]) h1 (by decide)
  exact VReach.step (h := [.blockersDone, .take]) h2 (by decide)

/-- I4: a released verification returns to Unblocked, so the next session can take it again. -/
theorem release_returns_to_unblocked :
    VReach ruleConfig ⟨true, .held, false⟩ [.blockersDone, .take, .release, .take] := by
  have h1 : VReach ruleConfig ⟨true, .unblocked, false⟩ [.blockersDone] :=
    VReach.step (h := []) VReach.init (by decide)
  have h2 : VReach ruleConfig ⟨true, .held, false⟩ [.blockersDone, .take] :=
    VReach.step (h := [.blockersDone]) h1 (by decide)
  have h3 : VReach ruleConfig ⟨true, .unblocked, false⟩ [.blockersDone, .take, .release] :=
    VReach.step (h := [.blockersDone, .take]) h2 (by decide)
  exact VReach.step (h := [.blockersDone, .take, .release]) h3 (by decide)

/-- In `refusedRun`, a re-ask (a new open go-ahead for the refused step) silences S7. -/
theorem reask_silences_s7 :
    ∃ p, Reach ruleConfig p (refusedRun ++ [.attachIssue (.goAhead 0) true]) ∧
      route (refusalItem p) = .silent :=
  exists_reach_of_run ruleConfig _ (fun p => route (refusalItem p)) .silent (by decide)

/-- Pins the model's current reading of an open case (transitions.md, Open). -/
theorem reask_after_partial_cancel_silences_s7 :
    (∃ p, Reach ruleConfig p
      (refusedRun ++ [.cancelGated 0 true, .attachIssue (.goAhead 0) true]) ∧
      route (refusalItem p) = .silent) ∧
    run ruleConfig
      (refusedRun ++ [.cancelGated 0 true, .attachIssue (.goAhead 0) true, .cancelGated 1 true])
      ≠ none :=
  ⟨exists_reach_of_run ruleConfig _ (fun p => route (refusalItem p)) .silent (by decide),
   by decide⟩

/-- A trace for an open case (transitions.md, Open). -/
def lateRefusalDeploy : List Ev :=
  [.firstIssue .impl true, .attachIssue (.deploy 0) true, .attachIssue (.verif 1) true,
   .attachIssue (.goAhead 1) true, .mergeImpl 0 .none, .attachIssue (.goAhead 0) true,
   .choiCloses 4 .canceled, .choiCloses 3 .done]

/-- Pins the model's current reading of an open case (transitions.md, Open). -/
theorem late_refusal_deploy_still_deploys :
    (∃ p, Reach ruleConfig p lateRefusalDeploy ∧ route (refusalItem p) = .morningBrief) ∧
    run ruleConfig (lateRefusalDeploy ++ [.cancelGated 1 true]) = none ∧
    run ruleConfig (lateRefusalDeploy ++ [.deployStep 1 .prod]) ≠ none :=
  ⟨exists_reach_of_run ruleConfig _ (fun p => route (refusalItem p)) .morningBrief (by decide),
   by decide, by decide⟩

/-- A trace for an open case (transitions.md, Open). -/
def refusedDeployBeforeMerge : List Ev :=
  [.firstIssue .impl true, .attachIssue (.deploy 0) true, .attachIssue (.verif 1) true,
   .attachIssue (.goAhead 1) true, .choiCloses 3 .canceled, .cancelGated 1 true,
   .cancelGated 2 true]

/-- Pins the model's current reading of an open case (transitions.md, Open). -/
theorem refused_deploy_leaves_impl :
    ∃ p, Reach ruleConfig p refusedDeployBeforeMerge ∧ p.st = .active ∧
      (p.issues[0]?).map (·.isOpen) = some true ∧
      next ruleConfig p (.cancelGated 0 true) = none ∧
      next ruleConfig p .closeCheck = none ∧
      route (refusalItem p) = .silent ∧ route (projectItem p) = .silent := by
  obtain ⟨p, hr, hp⟩ := exists_reach_of_run ruleConfig refusedDeployBeforeMerge
    (fun p => (p.st, (p.issues[0]?).map (·.isOpen), (next ruleConfig p (.cancelGated 0 true)).isNone,
      (next ruleConfig p .closeCheck).isNone, route (refusalItem p), route (projectItem p)))
    (.active, some true, true, true, .silent, .silent) (by decide)
  simp only [Prod.mk.injEq] at hp
  obtain ⟨hst, h0, hcg, hcc, hrf, hpj⟩ := hp
  exact ⟨p, hr, hst, h0, Option.isNone_iff_eq_none.mp hcg, Option.isNone_iff_eq_none.mp hcc,
    hrf, hpj⟩

/-- Traces for an open case (transitions.md, Open). -/
def supersededGoAhead : List Ev :=
  [.firstIssue .impl true, .attachIssue (.goAhead 0) true, .attachIssue (.goAhead 0) true,
   .choiCloses 2 .done, .mergeImpl 0 .prod]

def lateGoAhead : List Ev :=
  [.firstIssue .impl true, .mergeImpl 0 .none, .attachIssue (.goAhead 0) true]

def orphanDecision : List Ev :=
  [.firstIssue .impl true, .attachIssue .decision true, .mergeImpl 0 .none]

/-- S2 under the judgment that no step waits on an act of choi is silent, for either pending
    judgment. -/
theorem unwaited_choi_act_silent (p : Proj) (i : Nat) (b : Bool) :
    route (choiActItem p i false b) = .silent := by
  unfold choiActItem
  split <;> simp [route]

/-- Pins the model's current reading of an open case (transitions.md, Open). The orphan act at
    index 1 is an open act of choi, and with no step waiting on it S2 is silent for either pending
    judgment. -/
theorem orphan_decision_holds_project_silently :
    ∃ p, Reach ruleConfig p orphanDecision ∧ p.st = .active ∧
      (next ruleConfig p .closeCheck).isNone = true ∧
      route (projectItem p) = .silent ∧ route (refusalItem p) = .silent ∧
      ∀ b, choiActItem p 1 false b = .choiActIssue true false b ∧
        route (choiActItem p 1 false b) = .silent := by
  obtain ⟨p, hr, hp⟩ := exists_reach_of_run ruleConfig orphanDecision
    (fun p => (p.st, (next ruleConfig p .closeCheck).isNone, route (projectItem p),
      route (refusalItem p), choiActItem p 1 false true, choiActItem p 1 false false))
    (.active, true, .silent, .silent, .choiActIssue true false true,
      .choiActIssue true false false) (by decide)
  simp only [Prod.mk.injEq] at hp
  refine ⟨p, hr, hp.1, hp.2.1, hp.2.2.1, hp.2.2.2.1, fun b => ⟨?_, unwaited_choi_act_silent p 1 b⟩⟩
  cases b
  · exact hp.2.2.2.2.2
  · exact hp.2.2.2.2.1

/-- Pins the model's current reading of an open case (transitions.md, Open). The orphan go-ahead
    at index 1 is an open act of choi, and with no step waiting on it S2 is silent for either
    pending judgment. -/
theorem orphan_go_ahead_holds_project_silently :
    (∃ p, Reach ruleConfig p supersededGoAhead ∧ p.st = .active ∧
      (next ruleConfig p .closeCheck).isNone = true ∧
      route (projectItem p) = .silent ∧ route (refusalItem p) = .silent ∧
      ∀ b, choiActItem p 1 false b = .choiActIssue true false b ∧
        route (choiActItem p 1 false b) = .silent) ∧
    (∃ p, Reach ruleConfig p lateGoAhead ∧ p.st = .active ∧
      (next ruleConfig p .closeCheck).isNone = true ∧
      route (projectItem p) = .silent ∧ route (refusalItem p) = .silent ∧
      ∀ b, choiActItem p 1 false b = .choiActIssue true false b ∧
        route (choiActItem p 1 false b) = .silent) := by
  refine ⟨?_, ?_⟩
  · obtain ⟨p, hr, hp⟩ := exists_reach_of_run ruleConfig supersededGoAhead
      (fun p => (p.st, (next ruleConfig p .closeCheck).isNone, route (projectItem p),
        route (refusalItem p), choiActItem p 1 false true, choiActItem p 1 false false))
      (.active, true, .silent, .silent, .choiActIssue true false true,
        .choiActIssue true false false) (by decide)
    simp only [Prod.mk.injEq] at hp
    refine ⟨p, hr, hp.1, hp.2.1, hp.2.2.1, hp.2.2.2.1,
      fun b => ⟨?_, unwaited_choi_act_silent p 1 b⟩⟩
    cases b
    · exact hp.2.2.2.2.2
    · exact hp.2.2.2.2.1
  · obtain ⟨p, hr, hp⟩ := exists_reach_of_run ruleConfig lateGoAhead
      (fun p => (p.st, (next ruleConfig p .closeCheck).isNone, route (projectItem p),
        route (refusalItem p), choiActItem p 1 false true, choiActItem p 1 false false))
      (.active, true, .silent, .silent, .choiActIssue true false true,
        .choiActIssue true false false) (by decide)
    simp only [Prod.mk.injEq] at hp
    refine ⟨p, hr, hp.1, hp.2.1, hp.2.2.1, hp.2.2.2.1,
      fun b => ⟨?_, unwaited_choi_act_silent p 1 b⟩⟩
    cases b
    · exact hp.2.2.2.2.2
    · exact hp.2.2.2.2.1

/-- A trace for an open case (transitions.md, Open): an implementation and the deploy after it
    are both refused, a verification is blocked by the deploy, and choi re-asks for the
    implementation only. -/
def twoRefusals : List Ev :=
  [.firstIssue .impl true, .attachIssue (.deploy 0) true, .attachIssue (.verif 1) true,
   .attachIssue (.goAhead 0) true, .attachIssue (.goAhead 1) true, .choiCloses 3 .canceled,
   .choiCloses 4 .canceled, .attachIssue (.goAhead 0) true]

/-- Pins the model's current reading of an open case (transitions.md, Open): the verification is
    gated on both steps; with the deploy's refusal standing, S7 still sends the project to the
    morning brief after the re-ask for the implementation. -/
theorem two_refusals_share_verification :
    ∃ p, Reach ruleConfig p twoRefusals ∧ route (refusalItem p) = .morningBrief ∧
      gatedOn p.issues 0 2 = true ∧ gatedOn p.issues 1 2 = true :=
  exists_reach_of_run ruleConfig twoRefusals
    (fun p => (route (refusalItem p), gatedOn p.issues 0 2, gatedOn p.issues 1 2))
    (.morningBrief, true, true) (by decide)
    |>.elim fun p ⟨hr, hp⟩ => ⟨p, hr, by simp_all, by simp_all, by simp_all⟩

/-- S7 through a deploy (settled S7 text): choi refuses the implementation's go-ahead, the
    implementation and the deploy after it are cancelled, and the verification blocked by the
    deploy is the only open gated issue. -/
def verificationAlone : List Ev :=
  [.firstIssue .impl true, .attachIssue (.deploy 0) true, .attachIssue (.verif 1) true,
   .attachIssue (.goAhead 0) true, .choiCloses 3 .canceled, .cancelGated 0 true,
   .cancelGated 1 true]

/-- S7 still sends that project to the morning brief, through the verification alone. -/
theorem verification_alone_keeps_s7 :
    ∃ p, Reach ruleConfig p verificationAlone ∧ route (refusalItem p) = .morningBrief ∧
      p.issues.map (·.isOpen) = [false, false, true, false] :=
  exists_reach_of_run ruleConfig verificationAlone
    (fun p => (route (refusalItem p), p.issues.map (·.isOpen)))
    (.morningBrief, [false, false, true, false]) (by decide)
    |>.elim fun p ⟨hr, hp⟩ => ⟨p, hr, by simp_all, by simp_all⟩

/-- P9 cancels that verification once its deploy blocker is Canceled, and the project then
    closes. -/
theorem deploy_withdrawn_verification_cancels :
    ∃ p, Reach ruleConfig p (verificationAlone ++ [.cancelGated 2 true, .closeCheck]) ∧
      p.st = .closed :=
  exists_reach_of_run ruleConfig _ Proj.st .closed (by decide)

/-- Pins the model's current reading of an open case (transitions.md, Open): after the merge and
    choi's Done go-ahead for the deploy, with no live session working the deploy, S2 for the
    deploy's go-ahead (it is closed), S3 for the verification (its deploy blocker is not Done),
    S6 (an issue is open) and S7 (nothing was refused) are all silent. -/
theorem unworked_approved_deploy_silent :
    ∃ p, Reach ruleConfig p (deployRun.take 6) ∧ p.st = .active ∧
      (next ruleConfig p .closeCheck).isNone = true ∧
      (∀ n s, route (choiActItem p 3 n s) = .silent) ∧
      (∃ x, p.issues[2]? = some x ∧ x.kind.isVerif = true ∧ x.isOpen = true ∧
        ∀ v, route (.verification v (blockerDone p.issues x.kind) false) = .silent) ∧
      route (projectItem p) = .silent ∧ route (refusalItem p) = .silent := by
  obtain ⟨p, hr, hp⟩ := exists_reach_of_run ruleConfig (deployRun.take 6)
    (fun p => (p.st, (next ruleConfig p .closeCheck).isNone,
      (p.issues[3]?).map (fun x => x.isOpen && x.kind.isChoiAct),
      (p.issues[2]?).map (fun x => x.kind == .verif 1 && x.isOpen && !blockerDone p.issues x.kind),
      route (projectItem p), route (refusalItem p)))
    (.active, true, some false, some true, .silent, .silent) (by decide)
  simp only [Prod.mk.injEq] at hp
  obtain ⟨hst, hcc, hact, h2, hpj, hrf⟩ := hp
  refine ⟨p, hr, hst, hcc, ?_, ?_, hpj, hrf⟩
  · intro n s
    simp only [choiActItem]
    cases hx : p.issues[3]? with
    | none => simp [hx] at hact
    | some x =>
      rw [hx] at hact
      have h' : (x.isOpen && x.kind.isChoiAct) = false := Option.some.inj hact
      simp only [route, h']
      simp
  · cases hx : p.issues[2]? with
    | none => simp [hx] at h2
    | some x =>
      rw [hx] at h2
      have h2' := Option.some.inj h2
      simp only [Bool.and_eq_true, beq_iff_eq, Bool.not_eq_true'] at h2'
      obtain ⟨⟨hk, ho⟩, hb⟩ := h2'
      refine ⟨x, rfl, by simp [hk, Kind.isVerif], ho, fun v => ?_⟩
      rw [hb]
      cases v <;> simp [route]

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
  let h := [Ev.firstIssue .impl true, .attachIssue (.verif 0) true, .mergeImpl 0 .none]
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
    (∃ q, Reach parentWithAutoClose q [.firstIssue .impl true, .mergeImpl 0 .none] ∧
      q.st = .closed) ∧
    ∃ p, Reach parentWithAutoClose p
      [.firstIssue .impl true, .mergeImpl 0 .none, .attachIssue (.verif 0) true] ∧
      p.st = .active ∧ (∀ i eff, next parentWithAutoClose p (.mergeImpl i eff) = none) ∧
      next parentWithAutoClose p .closeCheck = none := by
  refine ⟨exists_reach_of_run parentWithAutoClose _ Proj.st .closed (by decide), ?_⟩
  obtain ⟨p, hr, hp⟩ := exists_reach_of_run parentWithAutoClose
    [.firstIssue .impl true, .mergeImpl 0 .none, .attachIssue (.verif 0) true]
    (fun p => (p.st, p.issues, (next parentWithAutoClose p .closeCheck).isNone))
    (.active, [⟨.impl, false, some .git, false, some .done⟩, Issue.new (.verif 0)], true)
    (by decide)
  simp only [Prod.mk.injEq] at hp
  obtain ⟨hst, hl, hcc⟩ := hp
  refine ⟨p, hr, hst, ?_, Option.isNone_iff_eq_none.mp hcc⟩
  intro i eff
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
    question as a decision issue (`fileQuestion`), which pushes while S2 judges it pending
    (`filed_blocking_decision_pushes`). -/
theorem finding_blocking_chart_question_silent :
    route (.question true false true) = .silent := by
  simp [route]

/-! The blocked runs below (and `prod_merge_blocked_by_open_go_ahead`,
`prod_merge_blocked_with_no_go_ahead`, `prod_deploy_blocked_by_open_go_ahead` above) are examples
of `undone_latest_go_ahead_blocks` and `no_go_ahead_needs_no_effect`: each pins one settled answer
of the go-ahead gate (P7) on a concrete history. -/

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

/-- P7: after an earlier go-ahead is approved, the later-filed go-ahead, refused, blocks the
    merge. Here the later-filed go-ahead is also the later-closed one; the run that separates
    filing order from closing order is `earlier_approval_under_open_reask_blocks` (the latest filed
    decides). -/
theorem later_filed_refusal_overrides_approval :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
      .attachIssue (.goAhead 0) true, .choiCloses 1 .done, .choiCloses 2 .canceled,
      .mergeImpl 0 .prod] = none := by decide

/-- Pins the model's current reading of an open case (transitions.md, Open): two go-aheads filed
    for one step, the earlier one approved and the newer one still open — the newer decides the step, and the
    production merge stays blocked: the approval is admitted, and the merge fails in the state it
    reaches. -/
theorem earlier_approval_under_open_reask_blocks :
    ∃ p, Reach ruleConfig p [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
        .attachIssue (.goAhead 0) true, .choiCloses 1 .done] ∧
      p.issues.map (fun y => (y.isOpen, y.res)) =
        [(true, none), (false, some .done), (true, none)] ∧
      next ruleConfig p (.mergeImpl 0 .prod) = none :=
  exists_reach_of_run ruleConfig _
    (fun p => (p.issues.map (fun y => (y.isOpen, y.res)), next ruleConfig p (.mergeImpl 0 .prod)))
    ([(true, none), (false, some .done), (true, none)], none) (by decide)
    |>.elim fun p ⟨hr, hp⟩ => ⟨p, hr, by simp_all, by simp_all⟩

/-- P7: with refusal, approval and refusal filed in that order for one step, the latest go-ahead
    (Canceled) decides it and the production merge cannot occur. -/
theorem refusal_approval_refusal_blocks :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true,
      .attachIssue (.goAhead 0) true, .attachIssue (.goAhead 0) true, .choiCloses 1 .canceled,
      .choiCloses 2 .done, .choiCloses 3 .canceled, .mergeImpl 0 .prod] = none := by decide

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
