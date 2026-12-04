/-!
Promise unit v2: a model of the Linear management rule's three state machines — the promise
(one Linear project holding a list of issues), the issue pair (implementation issue + post-merge
verification sibling), and signal routing (what reaches choi). Core Lean 4 only.

What this file is. A model: every `def` below is a reading of `transitions.md` v2 (choi's
decision of 2026-12-04; rows cited as P#, I#, S#, N#), and each theorem is true of these
definitions. v1 (choi's close decision, ReadyToClose, AwaitingChoi) is kept unbuilt at
`v1/PromiseUnit_v1.lean.txt` for comparison. Linear team settings and the conventions the rule
replaces are `Config` parameters; judgments (servesPromise, blocksNextStep, prodEffect,
allCriteriaEvidenced, "no project serves the issue") are inputs carried on events, opaque to the
model. What Linear and sessions actually do is outside it.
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

/-- An issue's kind. `verif b`: a post-merge verification blocked by issue `b`. `goAhead i`:
    choi's go-ahead for implementation issue `i`. `decision`: another act of choi a step waits
    on. Acts of choi are issues (v2). -/
inductive Kind
  | impl
  | verif (blockedBy : Nat)
  | goAhead (forImpl : Nat)
  | decision
  deriving DecidableEq, Repr

def Kind.isVerif : Kind → Bool
  | .verif _ => true
  | _ => false

def Kind.isChoiAct : Kind → Bool
  | .goAhead _ | .decision => true
  | _ => false

structure Issue where
  kind      : Kind
  isOpen    : Bool
  closedBy  : Option Actor
  evidenced : Bool
  deriving DecidableEq, Repr

def Issue.new (k : Kind) : Issue := ⟨k, true, none, false⟩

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
  | mergeImpl (i : Nat) (eff : ProdEffect)           -- I1 / P3 (git)
  | closeOnEvidence (i : Nat) (allCriteria : Bool)   -- I5 / P3 (session)
  | choiCloses (i : Nat)                             -- choi closes his own act's issue
  | closeCheck                                       -- P4 (session, same pass)
  | mergeCarryingChart                               -- N1 (git)
  | lastChildMerged                                  -- N2 (git)
  | createEmpty                                      -- N4 (session)
  deriving DecidableEq, Repr

def Ev.actor : Ev → Actor
  | .firstIssue _ _ | .attachIssue _ _ | .closeOnEvidence _ _ | .closeCheck | .createEmpty => .session
  | .mergeImpl _ _ | .mergeCarryingChart | .lastChildMerged => .git
  | .choiCloses _ => .choi

/-- A closed go-ahead for implementation issue `i`, closed by choi. -/
def goAheadClosedFor (l : List Issue) (i : Nat) : Bool :=
  l.any (fun y => y.kind == .goAhead i && !y.isOpen && y.closedBy == some .choi)

/-- The blocker of a verification issue is a closed implementation issue (I2). -/
def blockerDone (l : List Issue) : Kind → Bool
  | .verif b =>
      match l[b]? with
      | some y => y.kind == .impl && !y.isOpen
      | none => false
  | _ => false

/-- One step of the table. `none`: the event cannot occur in this state. -/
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
          if p.st = .active ∧ x.kind = .impl ∧ x.isOpen = true ∧
              (eff = .none ∨ goAheadClosedFor p.issues i = true)
          then some ⟨.active, p.issues.set i { x with isOpen := false, closedBy := some .git }⟩
          else none
      | none => none
  | .closeOnEvidence i a =>
      match p.issues[i]? with
      | some x =>
          if p.st = .active ∧ x.kind.isVerif = true ∧ x.isOpen = true ∧ a = true ∧
              blockerDone p.issues x.kind = true
          then some ⟨.active, p.issues.set i
                 { x with isOpen := false, closedBy := some .session, evidenced := true }⟩
          else none
      | none => none
  | .choiCloses i =>
      match p.issues[i]? with
      | some x =>
          if p.st = .active ∧ x.kind.isChoiAct = true ∧ x.isOpen = true
          then some ⟨.active, p.issues.set i { x with isOpen := false, closedBy := some .choi }⟩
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
          p.issues.all (fun y => y.kind != .impl || !y.isOpen) = true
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

theorem forall_set {l : List Issue} {i : Nat} {x : Issue} {P : Issue → Prop}
    (hl : ∀ y ∈ l, P y) (hx : P x) : ∀ y ∈ l.set i x, P y := by
  intro y hy
  rcases List.mem_or_eq_of_mem_set hy with h | h
  · exact hl y h
  · exact h ▸ hx

theorem forall_append {l : List Issue} {x : Issue} {P : Issue → Prop}
    (hl : ∀ y ∈ l, P y) (hx : P x) : ∀ y ∈ l ++ [x], P y := by
  intro y hy
  rcases List.mem_append.mp hy with h | h
  · exact hl y h
  · simp at h; exact h ▸ hx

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

/-- The step into `closed` (from not closed) is `closeCheck`, with ≥1 issue and none open. -/
theorem closing_step (c : Config) (hc : c.compliant) (p p' : Proj) (e : Ev)
    (hs : next c p e = some p') (hcl : p'.st = .closed) (_hpre : p.st ≠ .closed) :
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

/-! ### Invariant 3 — a prod/unknown merge needs a go-ahead issue closed by choi -/

theorem choi_closed_needs_choi_event (c : Config) :
    ∀ {p : Proj} {h : List Ev}, Reach c p h →
      ∀ x ∈ p.issues, x.closedBy = some .choi →
        x.kind.isChoiAct = true ∧ ∃ j, Ev.choiCloses j ∈ h := by
  intro p h hr
  induction hr with
  | init => simp [Proj.init]
  | @step p p' h e hr hs ih =>
    have ih' : ∀ x ∈ p.issues, x.closedBy = some .choi →
        x.kind.isChoiAct = true ∧ ∃ j, Ev.choiCloses j ∈ h ++ [e] := by
      intro x hx hcb
      obtain ⟨k1, j, hj⟩ := ih x hx hcb
      exact ⟨k1, j, List.mem_append_left _ hj⟩
    cases e with
    | firstIssue k t =>
      simp only [next] at hs; step_cases; simp [Issue.new]
    | createEmpty => simp only [next] at hs; step_cases; simp
    | attachIssue k s =>
      simp only [next] at hs; step_cases
      exact forall_append ih' (by simp [Issue.new])
    | mergeImpl i eff =>
      simp only [next] at hs; step_cases
      exact forall_set ih' (by simp)
    | closeOnEvidence i a =>
      simp only [next] at hs; step_cases
      exact forall_set ih' (by simp)
    | choiCloses i =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      exact forall_set ih' (fun _ => ⟨g.2.1, i, by simp⟩)
    | closeCheck => simp only [next] at hs; step_cases; exact ih'
    | mergeCarryingChart => simp only [next] at hs; step_cases; exact ih'
    | lastChildMerged => simp only [next] at hs; step_cases; exact ih'

theorem prod_merge_needs_choi_go_ahead (c : Config) {p p' : Proj} {h : List Ev} {i : Nat}
    {eff : ProdEffect} (hr : Reach c p h) (hs : next c p (.mergeImpl i eff) = some p')
    (he : eff ≠ .none) :
    (∃ x ∈ p.issues, x.kind = .goAhead i ∧ x.isOpen = false ∧ x.closedBy = some .choi) ∧
      ∃ j, Ev.choiCloses j ∈ h := by
  simp only [next] at hs
  split at hs
  · split at hs
    · rename_i x _ g
      have hg : goAheadClosedFor p.issues i = true := by
        rcases g.2.2.2 with h0 | h0
        · exact absurd h0 he
        · exact h0
      simp only [goAheadClosedFor, List.any_eq_true] at hg
      obtain ⟨y, hy, hy'⟩ := hg
      simp only [Bool.and_eq_true, beq_iff_eq, Bool.not_eq_true'] at hy'
      obtain ⟨⟨hk, ho⟩, hcb⟩ := hy'
      exact ⟨⟨y, hy, hk, ho, hcb⟩, (choi_closed_needs_choi_event c hr y hy hcb).2⟩
    · cases hs
  · cases hs

/-! ### Invariant 4 — a verification issue closes only on evidence -/

theorem verif_closed_evidenced (c : Config) :
    ∀ {p : Proj} {h : List Ev}, Reach c p h →
      ∀ x ∈ p.issues, x.kind.isVerif = true → x.isOpen = false → x.evidenced = true := by
  intro p h hr
  induction hr with
  | init => simp [Proj.init]
  | @step p p' h e hr hs ih =>
    cases e with
    | firstIssue k t => simp only [next] at hs; step_cases; simp [Issue.new]
    | createEmpty => simp only [next] at hs; step_cases; simp
    | attachIssue k s =>
      simp only [next] at hs; step_cases
      exact forall_append ih (by simp [Issue.new])
    | mergeImpl i eff =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      exact forall_set ih (by simp [g.2.1, Kind.isVerif])
    | closeOnEvidence i a =>
      simp only [next] at hs; step_cases
      exact forall_set ih (by simp)
    | choiCloses i =>
      simp only [next] at hs; step_cases
      rename_i x _ g
      refine forall_set ih ?_
      intro hv
      have hca := g.2.1
      cases hk : x.kind <;> simp_all [Kind.isVerif, Kind.isChoiAct]
    | closeCheck => simp only [next] at hs; step_cases; exact ih
    | mergeCarryingChart => simp only [next] at hs; step_cases; exact ih
    | lastChildMerged => simp only [next] at hs; step_cases; exact ih

/-! ## 2. M2 — Issue pair status (unchanged from v1) -/

inductive VState | blocked | unblocked | held | closed
  deriving DecidableEq, Repr

structure Pair where
  implDone  : Bool
  v         : VState
  evidenced : Bool
  deriving DecidableEq, Repr

def Pair.init : Pair := ⟨false, .blocked, false⟩

inductive VEv
  | implMerge                            -- I1, I2 (git)
  | take                                 -- I3 (session)
  | release                              -- I4 (session)
  | closeOnEvidence (allCriteria : Bool) -- I5 (session)
  | parentDone                           -- N3 (git): the parent of a sub-issue verification is Done
  deriving DecidableEq, Repr

def vnext (c : Config) (s : Pair) : VEv → Option Pair
  | .implMerge =>
      if s.implDone = false then
        some { s with implDone := true, v := if s.v = .blocked then .unblocked else s.v }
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
      (s.v ≠ .blocked → s.implDone = true) ∧
      (s.v = .closed → s.evidenced = true ∧ VEv.closeOnEvidence true ∈ h) := by
  intro s h hr
  induction hr with
  | init => simp [Pair.init]
  | @step s s' h e hr hs ih =>
    obtain ⟨ih1, ih2⟩ := ih
    cases e with
    | implMerge =>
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
  deriving DecidableEq, Repr

def route : Item → Route
  | .choiActIssue o n s => if o = true ∧ n = true ∧ s = true then .push else .silent
  | .verification v b l => if v ≠ .closed ∧ b = true ∧ l = false then .morningBrief else .silent
  | .question c s b => if c = true ∧ s = false ∧ b = false then .morningBrief else .silent
  | .project a h o => if a = true ∧ h = true ∧ o = false then .morningBrief else .silent

theorem route_total_exclusive (i : Item) : ∃ r, route i = r ∧ ∀ r', route i = r' → r' = r :=
  ⟨route i, rfl, fun _ h => h.symm⟩

theorem verification_never_pushes (v : VState) (b l : Bool) :
    route (.verification v b l) ≠ .push := by
  cases v <;> cases b <;> cases l <;> simp [route]

/-- Closes v1's finding 2: status `Held` or `Unblocked`, blockers done, no live session working
    it → morning brief. -/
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

/-- The S6 item a project yields. -/
def projectItem (p : Proj) : Item :=
  .project (p.st == .active) (!p.issues.isEmpty) (p.issues.any (·.isOpen))

/-- Linking M3 to M1: S6 flags exactly a project on which the session's `closeCheck` would fire
    (the off-session close the table leaves open). -/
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

/-! ## 4. Runs, the intended change from v1, non-vacuity -/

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

/-- The intended change from v1: under the rule, a promise closes with no act of choi in its
    history (v1's `closed_has_close_decision` no longer holds). -/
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
   .choiCloses 2, .mergeImpl 0 .prod, .closeOnEvidence 1 true, .closeCheck,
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
    it closes without evidence, before the implementation merged. -/
theorem n3_subissue_verif_closes_without_evidence :
    ∃ s h, VReach verifSubIssueAutoClose s h ∧ s.v = .closed ∧ s.evidenced = false ∧
      s.implDone = false := by
  refine ⟨⟨false, .closed, false⟩, [.parentDone], ?_, rfl, rfl, rfl⟩
  exact VReach.step (h := []) VReach.init (by decide)

/-- N4: a project allowed to exist with no issue closes vacuously. -/
theorem n4_empty_project_closes_vacuously :
    ∃ p h, Reach emptyProjects p h ∧ p.st = .closed ∧ p.issues = [] := by
  let h := [Ev.createEmpty, .closeCheck]
  obtain ⟨p, hr, hp⟩ :=
    exists_reach_of_run emptyProjects h (fun p => (p.st, p.issues)) (.closed, []) (by decide)
  exact ⟨p, h, hr, by simp_all, by simp_all⟩

/-! ## 6. Findings the formalization exposes -/

/-- FINDING (S2/S4 gap): a chart question naming choi that *blocks* a named step but was not
    filed as an issue is routed nowhere: S2 covers only open issues of choi's act, S4 only
    non-blocking questions. v2 says such acts become issues; nothing routes one that was not. -/
theorem finding_blocking_chart_question_silent :
    route (.question true false true) = .silent := by
  simp [route]

/-- FINDING (go-ahead semantics): the guard reads any closed go-ahead closed by choi as
    approval. A go-ahead choi closes as declined (e.g. Canceled) satisfies it the same way;
    the table does not tell approval from refusal. -/
theorem finding_closed_go_ahead_reads_as_approval :
    run ruleConfig [.firstIssue .impl true, .attachIssue (.goAhead 0) true, .choiCloses 1,
      .mergeImpl 0 .prod] ≠ none := by decide

end PromiseUnit
