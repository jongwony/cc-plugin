import SkillContract.ReviewLoop

/-! The guarantees the /review-loop contract makes, each stated and proved here against
    `SkillContract.ReviewLoop`, which extract.sh generates from the SKILL.md Lean block. None of them
    claims that the loop as a whole terminates. -/

namespace ReviewLoop

/-! Every judgment the block declares has an inhabited type, so none assumes what nothing
    inhabits. Each witness names no judgment's value. -/
instance instNonemptySession : Nonempty (type_of% @Session) := ⟨Unit⟩
instance instNonemptyInForce : Nonempty (type_of% @inForce) := ⟨fun _ => none⟩
instance instNonemptyWritten : Nonempty (type_of% @written) := ⟨fun _ => []⟩
instance instNonemptyTrace : Nonempty (type_of% @trace) := ⟨fun _ => []⟩
instance instNonemptyHead : Nonempty (type_of% @head) := ⟨fun _ => ""⟩
instance instNonemptyFull : Nonempty (type_of% @Full) := ⟨fun _ _ _ => False⟩
instance instNonemptyNoNew : Nonempty (type_of% @NoNew) := ⟨fun _ _ _ => False⟩
instance instNonemptyHeld : Nonempty (type_of% @Held) := ⟨fun _ _ _ => False⟩
instance instNonemptyChallenge : Nonempty (type_of% @challenge) := ⟨fun _ => false⟩
instance instNonemptyRecurrencePending : Nonempty (type_of% @RecurrencePending) := ⟨fun _ => False⟩
instance instNonemptyEditedSinceReview : Nonempty (type_of% @EditedSinceReview) := ⟨fun _ => False⟩
instance instNonemptyIntentChangedSinceReview :
    Nonempty (type_of% @IntentChangedSinceReview) := ⟨fun _ => False⟩
instance instNonemptyGoalRead : Nonempty (type_of% @GoalRead) := ⟨fun _ => False⟩
instance instNonemptyWritable : Nonempty (type_of% @Writable) := ⟨fun _ => False⟩
instance instNonemptyAllHandled : Nonempty (type_of% @AllHandled) := ⟨fun _ => False⟩
instance instNonemptyFitSupportsExit : Nonempty (type_of% @FitSupportsExit) := ⟨fun _ => False⟩
instance instNonemptyDefeated : Nonempty (type_of% @Defeated) := ⟨fun _ => False⟩
instance instNonemptyReentered : Nonempty (type_of% @Reentered) := ⟨fun _ => False⟩
instance instNonemptyBlocksMerge : Nonempty (type_of% @BlocksMerge) := ⟨fun _ => False⟩
instance instNonemptyFollowUps : Nonempty (type_of% @FollowUps) := ⟨fun _ => False⟩

/-! ── Rounds ── -/

/-- A continued A round has strictly fewer outstanding frozen repairs than the A round before it.
    The frozen set is finite, so the A rounds' progress is well-founded; nothing is claimed about
    the loop as a whole. -/
theorem A_shrinks {s : Session} {d : Sources} {r p : Round} {rest : List Round}
    (hi : inForce s = some d) (ht : trace s = r :: p :: rest) (hr : r.kind = .a)
    (hp : p.kind = .a) (hu : upcoming s = .a) : r.outstanding < p.outstanding := by
  simp [upcoming, hi, ht, prevA, hp, hr, nextKind] at hu
  split at hu
  · split at hu
    · cases hu
    · split at hu
      · cases hu
      · split at hu
        · cases hu
        · split at hu
          · assumption
          · cases hu
  · cases hu

/-- Once a round is a B round, the next round is a B round too, a repair included. -/
theorem one_way_handoff {s : Session} {r : Round} {rest : List Round} (ht : trace s = r :: rest)
    (hb : r.kind = .b) : upcoming s = .b := by
  unfold upcoming
  rw [ht]
  cases hi : inForce s with
  | none => rfl
  | some d => simp [hb, nextKind]

/-- With an invariant in dispute or a consequential risk to challenge before the first edit, the
    first round is a B round. -/
theorem direct_B_entry {s : Session} {d : Sources} (hi : inForce s = some d)
    (hl : latest s = none) (hc : challenge s = true) : upcoming s = .b := by
  have ht : trace s = [] := by simpa [latest] using hl
  simp [upcoming, hi, ht, hc, startKind]

/-- The split consult runs only in a B round: an A round schedules one source, so no two distinct
    scheduled sources can split. -/
theorem split_consult_only_in_B {s : Session} {r : Round} (h : SplitConsult s r) :
    r.kind = .b := by
  cases hp : r.kind with
  | b => rfl
  | a =>
    obtain ⟨-, x, hx, y, hy, hne, -⟩ := h
    simp only [Round.scheduled, hp, schedule] at hx hy
    split at hx <;> simp_all

/-! ── Ready and exit ── -/

private theorem ready_reviewed {s : Session} {d : Sources} (hi : inForce s = some d)
    (h : ReadyToExit s) :
    ¬ EditedSinceReview s ∧ ¬ IntentChangedSinceReview s ∧ Reviewed s d := by
  simp only [ReadyToExit, hi] at h
  exact ⟨h.2.1, h.2.2.1, h.2.2.2.2.2.2⟩

/-- With two or more sources in force, the loop is not ready to exit after an A round, so the
    clearance is `withheld`. -/
theorem no_qualifying_exit_in_A {s : Session} {d : Sources} {r : Round}
    (hi : inForce s = some d) (_hd : d.dual = true) (hl : latest s = some r)
    (ha : r.kind = .a) : ¬ ReadyToExit s ∧ exitAs s = .withheld := by
  have hnr : ¬ ReadyToExit s := by
    intro h
    have hlb := (ready_reviewed hi h).2.2.1
    simp [LatestB, hl, ha] at hlb
  have hm : ¬ Qualifies s := fun hm => hnr hm.1
  exact ⟨hnr, by simp [exitAs, hm]⟩

/-- With two or more sources in force, readiness rests on a B round that is the latest round, on
    the artifact standing now with no edit since and the direction its reviewers were given still
    the one conveyed, with a full usable return from every source in force in that same round. -/
theorem exit_requires_fresh_dual_B {s : Session} {d : Sources} (hi : inForce s = some d)
    (_hd : d.dual = true) (h : ReadyToExit s) :
    ∃ r, latest s = some r ∧ r.kind = .b ∧ r.artifact = head s ∧ ¬ EditedSinceReview s ∧
      ¬ IntentChangedSinceReview s ∧ ∀ x ∈ d.toList, x ∈ r.returned ∧ Full s r x := by
  obtain ⟨hE, hI, hR⟩ := ready_reviewed hi h
  unfold Reviewed at hR
  obtain ⟨hlb, hall⟩ := hR
  cases hl : latest s with
  | none => simp [LatestB, hl] at hlb
  | some r =>
    have hfirst := hall d.first (by simp [Sources.toList])
    simp only [FullyReviewed, AtLatest, hl, Round.full] at hfirst
    refine ⟨r, rfl, ?_, hfirst.1, hE, hI, ?_⟩
    · simpa [LatestB, hl] using hlb
    · intro x hx
      have hx' := hall x hx
      simp only [FullyReviewed, AtLatest, hl, Round.full] at hx'
      exact hx'.2

/-- The clearance is one axis: `granted` exactly where the review qualifies and nothing is owed
    after the landing, `grantedWithFollowUps` exactly where it qualifies and work is owed,
    `withheld` exactly where it does not qualify. -/
theorem clearance_by_qualifies {s : Session} :
    (exitAs s = .granted ↔ Qualifies s ∧ ¬ FollowUps s) ∧
    (exitAs s = .grantedWithFollowUps ↔ Qualifies s ∧ FollowUps s) ∧
    (exitAs s = .withheld ↔ ¬ Qualifies s) := by
  unfold exitAs
  by_cases hm : Qualifies s
  · by_cases hf : FollowUps s
    · simp [hm, hf]
    · simp [hm, hf]
  · simp [hm]

/-- An exit the merge may follow rests on readiness, on a fit pass that supports it and does not
    defeat the verdict, and on no merge-blocking decision. -/
theorem qualifying_exit_rests_on_fit {s : Session} (h : exitAs s ≠ .withheld) : Qualifies s := by
  by_cases hm : Qualifies s
  · exact hm
  · exact (h (by simp [exitAs, hm])).elim

/-- The withheld exit: where the fit pass does not support the exit, the clearance is `withheld`. -/
theorem withheld_exit {s : Session} (h : ¬ FitSupportsExit s) : exitAs s = .withheld := by
  have hm : ¬ Qualifies s := fun hm => h hm.2.1
  simp [exitAs, hm]

/-! ── Stages and moves ── -/

/-- `route` never exits: only a move does. -/
theorem route_live (s : Session) (e : Clearance) : route s ≠ .exited e := by
  unfold route
  by_cases hw : Writable s
  · simp [hw]
  · by_cases hr : ReadyToExit s
    · simp [hw, hr]
    · simp [hw, hr]

/-- Only `fit` from `ready` and `stop` reach an exit; `fit` reports `exitAs` after the pass, and
    `stop` reports `withheld` with the fit pass not supporting the exit. -/
theorem exit_moves {s t : Session} {k : Stage} {e : Clearance} (h : Move s k t (.exited e)) :
    (k = .ready ∧ ReadyToExit s ∧ e = exitAs t) ∨
    ((∀ e', k ≠ .exited e') ∧ ¬ FitSupportsExit t ∧ e = .withheld) := by
  generalize hu : Stage.exited e = u at h
  cases h with
  | reviewed _ _ _ _ => exact absurd hu.symm (route_live _ _)
  | landed _ _ _ => cases hu
  | returned _ => exact absurd hu.symm (route_live _ _)
  | answered _ _ _ => exact absurd hu.symm (route_live _ _)
  | fit hr _ _ => cases hu; exact Or.inl ⟨rfl, hr, rfl⟩
  | moved _ _ _ => cases hu
  | stop hk hf => cases hu; exact Or.inr ⟨hk, hf, rfl⟩

/-- An exit the merge may follow is reached only by `fit` from `ready`. -/
theorem qualifying_exit_only_by_fit {s t : Session} {k : Stage} {e : Clearance}
    (h : Move s k t (.exited e)) (he : e ≠ .withheld) :
    k = .ready ∧ ReadyToExit s ∧ e = exitAs t := by
  rcases exit_moves h with ⟨hk, hr, he'⟩ | ⟨-, -, hd⟩
  · exact ⟨hk, hr, he'⟩
  · exact absurd hd he

/-- The stage an exit reaches agrees with `exitAs` on the session after it. -/
theorem exited_agrees {s t : Session} {k : Stage} {e : Clearance} (h : Move s k t (.exited e)) :
    e = exitAs t := by
  rcases exit_moves h with ⟨-, -, he⟩ | ⟨-, hf, hd⟩
  · exact he
  · rw [hd, withheld_exit hf]

/-- A finite run of moves. -/
private inductive Run : Session → Stage → Session → Stage → Prop
  | refl (s : Session) (k : Stage) : Run s k s k
  | step {s t u : Session} {k l m : Stage} : Move s k t l → Run t l u m → Run s k u m

/-- No move leaves an exit. -/
theorem exited_final {s u : Session} {e : Clearance} {m : Stage} (h : Run s (.exited e) u m) :
    m = .exited e := by
  cases h with
  | refl => rfl
  | step hm _ =>
    cases hm with
    | moved hk _ _ => rcases hk with hk | hk <;> cases hk
    | stop hk _ => exact absurd rfl (hk e)

/-- A run from a head awaiting review — where `landed` and `moved` lead — reaches an exit the
    merge may follow only through a round recorded on the head then current; a head that moves
    before that round is recorded sends the unit back to review on the new head. -/
theorem landed_then_reviewed {t u : Session} {e : Clearance}
    (h : Run t .reviewing u (.exited e)) (he : e ≠ .withheld) :
    ∃ t₀ t' r, trace t' = r :: trace t₀ ∧ r.artifact = head t₀ ∧ head t' = head t₀ ∧
      Run t' (route t') u (.exited e) := by
  generalize hk : Stage.reviewing = k at h
  generalize hm' : Stage.exited e = m at h
  induction h with
  | refl => subst hk; cases hm'
  | step hm hr ih =>
    subst hk
    cases hm with
    | reviewed htr _ har hh => subst hm'; exact ⟨_, _, _, htr, har, hh, hr⟩
    | moved _ _ _ => exact ih rfl hm'
    | stop _ _ =>
      subst hm'
      have hx := exited_final hr
      cases hx
      exact absurd rfl he

/-! The per-PR state file, read as the fold of its writes. Nothing here says how the file is read
    from or written to disk. -/

/-- A chain's first link records exactly one link and no delegated answer. -/
theorem first_link_starts_chain {st : Store} {k : String} (hk : st.chains k = none) :
    (st.step (.link k)).chains k = some ⟨1, false⟩ := by
  simp [Store.step, hk, Store.set]

/-- A link on a chain that exists adds exactly one link and keeps its delegated answer. -/
theorem link_adds_one {st : Store} {k : String} {c : Chain} (hk : st.chains k = some c) :
    (st.step (.link k)).chains k = some { c with links := c.links + 1 } := by
  simp [Store.step, hk, Store.set]

/-- A second delegated answer on a chain whose delegated answer is recorded leaves the store
    unchanged: the starting session's delegated answer is taken at most once per chain. -/
theorem delegated_answer_once {st : Store} {k : String} {c : Chain}
    (hk : st.chains k = some c) (hc : c.answered = true) : st.step (.answer k) = st := by
  simp [Store.step, hk, hc]

/-- `st'` keeps everything `st` holds: each chain has no fewer links and keeps a recorded
    delegated answer. -/
private def Store.Keeps (st st' : Store) : Prop :=
  ∀ k c, st.chains k = some c → ∃ c', st'.chains k = some c' ∧
    c.links ≤ c'.links ∧ (c.answered = true → c'.answered = true)

private theorem Store.Keeps.refl (st : Store) : st.Keeps st :=
  fun _ c h => ⟨c, h, Nat.le_refl _, id⟩

private theorem Store.Keeps.trans {a b c : Store} (h₁ : a.Keeps b) (h₂ : b.Keeps c) : a.Keeps c := by
  intro k x hx
  obtain ⟨y, hy, hl, hr⟩ := h₁ k x hx
  obtain ⟨z, hz, hl', hr'⟩ := h₂ k y hy
  exact ⟨z, hz, Nat.le_trans hl hl', fun h => hr' (hr h)⟩

private theorem keeps_set {st : Store} {k : String} {c c' : Chain} (hk : st.chains k = some c)
    (hl : c.links ≤ c'.links) (hr : c.answered = true → c'.answered = true) :
    st.Keeps (st.set k c') := by
  intro k' x hx
  by_cases e : k' = k
  · subst e
    rw [hk] at hx
    cases hx
    exact ⟨c', by simp [Store.set], hl, hr⟩
  · exact ⟨x, by simp [Store.set, e, hx], Nat.le_refl _, id⟩

/-- One write keeps everything the store held. -/
theorem store_keeps_step (st : Store) (e : Event) : st.Keeps (st.step e) := by
  cases e with
  | link k =>
    simp only [Store.step]
    split
    · next c hk => exact keeps_set hk (Nat.le_succ _) id
    · next hk =>
      intro k' x hx
      by_cases e : k' = k
      · subst e; rw [hk] at hx; cases hx
      · exact ⟨x, by simp [Store.set, e, hx], Nat.le_refl _, id⟩
  | answer k =>
    simp only [Store.step]
    split
    · next c hk =>
      split
      · exact keeps_set hk (Nat.le_refl _) (fun _ => rfl)
      · exact Store.Keeps.refl _
    · exact Store.Keeps.refl _

/-- Across any sequence of writes, no chain loses a link or takes back its delegated answer. -/
theorem store_keeps_run (st : Store) (es : List Event) : st.Keeps (es.foldl Store.step st) := by
  induction es generalizing st with
  | nil => exact Store.Keeps.refl _
  | cons e es ih => exact (store_keeps_step st e).trans (ih (st.step e))

/-- What any prefix of the recorded writes holds, the whole state file keeps. -/
theorem store_keeps_prefix {s : Session} {pre es : List Event} (h : written s = pre ++ es) :
    (pre.foldl Store.step Store.empty).Keeps (store s) := by
  have hk := store_keeps_run (pre.foldl Store.step Store.empty) es
  simpa [store, h, List.foldl_append] using hk

/-! `ReadyToExit`, which licenses the fit pass, reads no judgment of that pass. The build fails if
    it comes to depend on `FitSupportsExit`, `BlocksMerge`, `FollowUps`, or on any judgment not
    listed below. -/

/--
info: 'ReviewLoop.ReadyToExit' depends on axioms: [AllHandled,
 EditedSinceReview,
 Full,
 GoalRead,
 IntentChangedSinceReview,
 RecurrencePending,
 Session,
 Writable,
 head,
 inForce,
 trace]
-/
#guard_msgs in #print axioms ReadyToExit

end ReviewLoop
