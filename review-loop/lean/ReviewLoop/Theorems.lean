import Contract.ReviewLoop

/-! The guarantees the /review-loop contract makes, each stated and proved here against
    `Contract.ReviewLoop`, which extract.sh generates from the SKILL.md Lean block. None of them
    claims that the loop as a whole terminates. -/

namespace ReviewLoop

/-! Every judgment the block declares has an inhabited type, so none assumes what nothing
    inhabits. Each witness names no judgment's value. -/
instance instNonemptySession : Nonempty (type_of% @Session) := ⟨Unit⟩
instance instNonemptyInForce : Nonempty (type_of% @inForce) := ⟨fun _ => none⟩
instance instNonemptyRefuted : Nonempty (type_of% @Refuted) := ⟨fun _ _ => False⟩
instance instNonemptyProvenance : Nonempty (type_of% @provenance) := ⟨fun _ _ => .introduced⟩
instance instNonemptySettledDisp : Nonempty (type_of% @settled) := ⟨fun _ _ => none⟩
instance instNonemptyClassOf : Nonempty (type_of% @classOf) := ⟨fun _ _ => .mechanical⟩
instance instNonemptyLicensed : Nonempty (type_of% @Licensed) := ⟨fun _ _ => False⟩
instance instNonemptyAllDispositioned : Nonempty (type_of% @AllDispositioned) := ⟨fun _ => False⟩
instance instNonemptyRecurrencePending : Nonempty (type_of% @RecurrencePending) := ⟨fun _ => False⟩
instance instNonemptyEditedSinceReview : Nonempty (type_of% @EditedSinceReview) := ⟨fun _ => False⟩
instance instNonemptyGoalRead : Nonempty (type_of% @GoalRead) := ⟨fun _ => False⟩
instance instNonemptyNoSettledRepair : Nonempty (type_of% @NoSettledRepair) := ⟨fun _ => False⟩
instance instNonemptyAllHandled : Nonempty (type_of% @AllHandled) := ⟨fun _ => False⟩
instance instNonemptyTrace : Nonempty (type_of% @trace) := ⟨fun _ => []⟩
instance instNonemptyHead : Nonempty (type_of% @head) := ⟨fun _ => ""⟩
instance instNonemptyFull : Nonempty (type_of% @Full) := ⟨fun _ _ _ => False⟩
instance instNonemptyNoNew : Nonempty (type_of% @NoNew) := ⟨fun _ _ _ => False⟩
instance instNonemptyHeld : Nonempty (type_of% @Held) := ⟨fun _ _ _ => False⟩
instance instNonemptyChallenge : Nonempty (type_of% @challenge) := ⟨fun _ => false⟩
instance instNonemptyFit : Nonempty (type_of% @fit) := ⟨fun _ => .notRun⟩
instance instNonemptyWritten : Nonempty (type_of% @written) := ⟨fun _ => []⟩
instance instNonemptyStage : Nonempty (type_of% @stage) := ⟨fun _ _ => none⟩
instance instNonemptyBlocksMerge : Nonempty (type_of% @BlocksMerge) := ⟨fun _ _ => False⟩
instance instNonemptyBeyondAsk : Nonempty (type_of% @BeyondAsk) := ⟨fun _ _ => False⟩
instance instNonemptyOnlyBeyondLeft : Nonempty (type_of% @OnlyBeyondLeft) := ⟨fun _ => False⟩
instance instNonemptyUserHeld : Nonempty (type_of% @UserHeld) := ⟨fun _ _ => False⟩
instance instNonemptyRiskOpen : Nonempty (type_of% @RiskOpen) := ⟨fun _ _ => False⟩

/-- A continued A round has strictly fewer outstanding frozen repairs than the A round before it.
    The frozen set is finite, so Phase A's progress is well-founded; nothing is claimed about the
    loop as a whole. -/
theorem A_shrinks {s : Session} {d : Sources} {r p : Round} {rest : List Round}
    (hi : inForce s = some d) (ht : trace s = r :: p :: rest) (hr : r.phase = .a)
    (hp : p.phase = .a) (hu : upcoming s = .a) : r.outstanding < p.outstanding := by
  simp [upcoming, hi, ht, prevA, hp, hr, nextPhase] at hu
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
    (hb : r.phase = .b) : upcoming s = .b := by
  unfold upcoming
  rw [ht]
  cases hi : inForce s with
  | none => rfl
  | some d => simp [hb, nextPhase]

/-- With an invariant in dispute or a consequential risk to challenge before the first edit, the
    first round is a B round. -/
theorem direct_B_entry {s : Session} {d : Sources} (hi : inForce s = some d)
    (hl : latest s = none) (hc : challenge s = true) : upcoming s = .b := by
  have ht : trace s = [] := by simpa [latest] using hl
  simp [upcoming, hi, ht, hc, startPhase]

/-- Either qualifying exit carries `Ended` and the reviews `Reviewed` reads. -/
private theorem ended_reviewed {s : Session} {d : Sources} (hi : inForce s = some d)
    (h : Converged s ∨ Settled s) : Ended s ∧ Reviewed s d := by
  rcases h with h | h
  · simp only [Converged, hi] at h
    exact ⟨h.1, h.2.2.1⟩
  · simp only [Settled, hi] at h
    exact ⟨h.1, h.2.2⟩

/-- With two or more sources in force, no qualifying exit is read from an A round. -/
theorem no_qualifying_exit_in_A {s : Session} {d : Sources} {r : Round}
    (hi : inForce s = some d) (_hd : d.dual = true) (hl : latest s = some r)
    (ha : r.phase = .a) : ¬ Converged s ∧ ¬ Settled s := by
  have hnb : ¬ LatestB s := by simp [LatestB, hl, ha]
  exact ⟨fun h => hnb (ended_reviewed hi (Or.inl h)).2.1,
    fun h => hnb (ended_reviewed hi (Or.inr h)).2.1⟩

/-- With two or more sources in force, a qualifying exit rests on a B round that is the latest
    round, on the artifact standing now with no edit since, with a full usable return from every
    source in force in that same round. -/
theorem exit_requires_fresh_dual_B {s : Session} {d : Sources} (hi : inForce s = some d)
    (_hd : d.dual = true) (h : Converged s ∨ Settled s) :
    ∃ r, latest s = some r ∧ r.phase = .b ∧ r.artifact = head s ∧ ¬ EditedSinceReview s ∧
      ∀ x ∈ d.toList, x ∈ r.returned ∧ Full s r x := by
  obtain ⟨hE, hR⟩ := ended_reviewed hi h
  unfold Ended at hE
  unfold Reviewed at hR
  obtain ⟨hlb, hall⟩ := hR
  cases hl : latest s with
  | none => simp [LatestB, hl] at hlb
  | some r =>
    have hfirst := hall d.first (by simp [Sources.toList])
    simp only [FullyReviewed, AtLatest, hl, Round.full] at hfirst
    refine ⟨r, rfl, ?_, hfirst.1, hE.2.1, ?_⟩
    · simpa [LatestB, hl] using hlb
    · intro x hx
      have hx' := hall x hx
      simp only [FullyReviewed, AtLatest, hl, Round.full] at hx'
      exact hx'.2

/-- The split consult runs only in a B round: an A round schedules one source, so no two distinct
    scheduled sources can split. -/
theorem split_consult_only_in_B {s : Session} {r : Round} (h : SplitConsult s r) :
    r.phase = .b := by
  cases hp : r.phase with
  | b => rfl
  | a =>
    obtain ⟨-, x, hx, y, hy, hne, -⟩ := h
    simp only [Round.scheduled, hp, schedule] at hx hy
    split at hx <;> simp_all

/-- The exit reads the fit pass only through `Fit.clean`: it is `converged` exactly where the pass
    ran clean and the rounds read `Converged`, and `settled` exactly where the pass ran clean and the
    rounds read `Settled` but not `Converged`. That the pass lies outside the round's findings —
    `Converged` and `Settled` read no judgment of it — is the build-time check at the end of this
    module. -/
theorem fit_outside_round_findings {s : Session} :
    (exitAs s = .converged ↔ (fit s).clean = true ∧ Converged s) ∧
    (exitAs s = .settled ↔ (fit s).clean = true ∧ ¬ Converged s ∧ Settled s) := by
  unfold exitAs
  by_cases hc : (fit s).clean = true
  · by_cases hC : Converged s
    · simp [hc, hC]
    · by_cases hS : Settled s
      · simp [hc, hC, hS]
      · simp [hc, hC, hS]
  · simp [hc]

/-- An exit decision the fit pass returned, one that blocks the merge included, leaves a `Converged`
    exit `Converged`. -/
theorem fit_decisions_keep_converged {s : Session} {b : Snapshot} {items : List FitItem}
    (hc : Converged s) (hf : fit s = .ran b b items) (hd : ∀ i ∈ items, ∃ m, i = .decision m) :
    exitAs s = .converged := by
  have hclean : (fit s).clean = true := by
    simp only [hf, Fit.clean, beq_self_eq_true, Bool.true_and, Bool.not_eq_eq_eq_not,
      Bool.not_true, List.any_eq_false]
    intro i hi
    obtain ⟨m, rfl⟩ := hd i hi
    simp [FitItem.withholds]
  exact (fit_outside_round_findings.1).2 ⟨hclean, hc⟩

/-- The fit pass never raises an exit: a qualifying exit rests on a fit pass that ran clean and on
    `Converged` or `Settled` as the rounds read it. -/
theorem qualifying_exit_rests_on_fit {s : Session} (h : exitAs s ≠ .notConverged) :
    (fit s).clean = true ∧ (Converged s ∨ Settled s) := by
  unfold exitAs at h
  by_cases hc : (fit s).clean = true
  · refine ⟨hc, ?_⟩
    simp only [hc, ite_true] at h
    by_cases hC : Converged s
    · exact Or.inl hC
    · by_cases hS : Settled s
      · exact Or.inr hS
      · simp [hC, hS] at h
  · simp [hc] at h

/-- The withheld exit: where the fit pass did not run, ran only to report at a stop, was
    interrupted before it returned, saw the snapshot change under it, showed an exit premise false,
    or discarded a result the exit rested on, the exit is `notConverged`. -/
theorem withheld_exit {s : Session}
    (h : fit s = .notRun ∨ (∃ b a items, fit s = .atStop b a items) ∨
      (∃ b a, fit s = .interrupted b a) ∨
      ∃ b a items, fit s = .ran b a items ∧
        (b ≠ a ∨ .premiseFalse ∈ items ∨ .discarded true ∈ items)) :
    exitAs s = .notConverged := by
  have hc : (fit s).clean = false := by
    rcases h with h | ⟨b, a, items, h⟩ | ⟨b, a, h⟩ | ⟨b, a, items, hf, hx⟩
    · simp [h, Fit.clean]
    · simp [h, Fit.clean]
    · simp [h, Fit.clean]
    · rw [hf]
      rcases hx with hne | hp | hw
      · simp [Fit.clean, hne]
      · have : items.any FitItem.withholds = true :=
          List.any_eq_true.mpr ⟨_, hp, rfl⟩
        simp [Fit.clean, this]
      · have : items.any FitItem.withholds = true :=
          List.any_eq_true.mpr ⟨_, hw, rfl⟩
        simp [Fit.clean, this]
  simp [exitAs, hc]

/-- A snapshot change under any pass that began — at the loop's own end, at a stop, or interrupted —
    yields an exit decision that blocks the merge. -/
theorem changed_blocks_merge {f : Fit} (h : f.changed = true) : true ∈ f.exitDecisions := by
  simp [Fit.exitDecisions, h]

/-! ── Chains, delegated answers, the user's batch, and the state file ── -/

/-- A chain's second link, a link departing from its chain's answer, and a spent chain's finding
    are decisions while no ground settles them. -/
theorem decided_stage_decides {s : Session} {f : Finding}
    (hs : stage s f = some .second ∨ stage s f = some .departs ∨ stage s f = some .spent)
    (hn : settled s f = none) : handling s f = .decide := by
  rcases hs with h | h | h <;> simp [handling, hn, h, Stage.decided]

/-- A chain's second link, a link departing from its chain's answer, or a spent chain's finding
    that an answer settled as repaired is written, where no batch rule, open risk or user-held
    value holds it. -/
theorem settled_decision_applies {s : Session} {f : Finding}
    (hd : Stage.decided (stage s f) = true) (ha : settled s f = some .applied)
    (hab : ¬ AfterBatch s f) (hbc : ¬ BatchCandidate s f) (hr : ¬ RiskOpen s f)
    (hu : ¬ UserHeld s f) : handling s f = .apply := by
  simp [handling, ha, hd, hab, hbc, hr, hu]

/-- A spent chain's finding, and a link departing from its chain's answer, take the user's own
    answer. -/
theorem spent_or_departing_takes_user {s : Session} {f : Finding}
    (h : stage s f = some .spent ∨ stage s f = some .departs) : answerer s f = .user := by
  rcases h with h | h <;> simp [answerer, h]

/-- `handling` does not give `.apply` to a finding with an open risk. -/
theorem open_risk_waits {s : Session} {f : Finding} (hr : RiskOpen s f) :
    handling s f ≠ .apply := by
  unfold handling
  split
  · simp
  · simp
  · split
    · simp
    · split
      · simp
      · split
        · simp
        · simp [hr]

/-- `handling` does not give `.apply` to a finding whose repair rests on a value only the user
    holds and no answer of theirs has settled. -/
theorem user_held_waits {s : Session} {f : Finding} (hu : UserHeld s f) :
    handling s f ≠ .apply := by
  unfold handling
  split
  · simp
  · simp
  · split
    · simp
    · split
      · simp
      · split
        · simp
        · simp [hu]

/-- Once the user's batch is recorded, `handling` does not give `.apply` to beyond-the-ask work
    that does not block the merge and that no answer settled as repaired. -/
theorem after_batch_not_written {s : Session} {f : Finding} (h : AfterBatch s f) :
    handling s f ≠ .apply := by
  unfold handling
  split
  · simp
  · simp
  · split
    · simp
    · simp

/-- While only beyond-the-ask work is left and no batch is recorded, `handling` does not give
    `.apply` to beyond-the-ask work that does not block the merge, whatever ground would settle its
    repair, and `answerer` gives the user. -/
theorem batch_candidate_waits_for_user {s : Session} {f : Finding} (hb : BeyondAsk s f)
    (hm : ¬ BlocksMerge s f) (hn : (store s).batch = false) (ho : OnlyBeyondLeft s) :
    handling s f ≠ .apply ∧ answerer s f = .user := by
  have h : BatchCandidate s f := ⟨hb, hm, hn, ho⟩
  refine ⟨?_, by simp [answerer, h]⟩
  unfold handling
  split
  · simp
  · simp
  · split
    · simp
    · split <;> simp

/-- `st'` keeps everything `st` holds: a recorded batch stays recorded, and each chain has no fewer
    links and keeps a used delegated answer. -/
def Store.Keeps (st st' : Store) : Prop :=
  (st.batch = true → st'.batch = true) ∧
  ∀ k c, st.chains k = some c → ∃ c', st'.chains k = some c' ∧
    c.links ≤ c'.links ∧ (c.answered = true → c'.answered = true)

theorem Store.Keeps.refl (st : Store) : st.Keeps st :=
  ⟨id, fun _ c h => ⟨c, h, Nat.le_refl _, id⟩⟩

theorem Store.Keeps.trans {a b c : Store} (h₁ : a.Keeps b) (h₂ : b.Keeps c) : a.Keeps c := by
  refine ⟨fun h => h₂.1 (h₁.1 h), fun k x hx => ?_⟩
  obtain ⟨y, hy, l₁, r₁⟩ := h₁.2 k x hx
  obtain ⟨z, hz, l₂, r₂⟩ := h₂.2 k y hy
  exact ⟨z, hz, Nat.le_trans l₁ l₂, fun h => r₂ (r₁ h)⟩

/-- Writing a chain no less far along than the one it replaces keeps the store. -/
private theorem keeps_set {st : Store} {k : String} {c c' : Chain} (hk : st.chains k = some c)
    (hl : c.links ≤ c'.links) (hr : c.answered = true → c'.answered = true) :
    st.Keeps (st.set k c') := by
  refine ⟨fun h => h, fun k' x hx => ?_⟩
  by_cases e : k' = k
  · subst e
    rw [hk] at hx
    cases hx
    exact ⟨c', by simp [Store.set], hl, hr⟩
  · exact ⟨x, by simp [Store.set, e, hx], Nat.le_refl _, id⟩

/-- Every write keeps what the file held. -/
theorem Store.keeps_step (st : Store) (e : Event) : st.Keeps (st.step e) := by
  cases e with
  | link k =>
    simp only [Store.step]
    split
    · next c hk => exact keeps_set hk (Nat.le_succ _) id
    · next hk =>
      refine ⟨fun h => h, fun k' x hx => ?_⟩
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
  | batch => exact ⟨fun _ => rfl, fun _ c h => ⟨c, h, Nat.le_refl _, id⟩⟩

/-- Across any sequence of writes, the recorded-batch flag stays set, and no chain loses a link or
    takes back its delegated answer. -/
theorem Store.keeps_run (st : Store) (es : List Event) : st.Keeps (es.foldl Store.step st) := by
  induction es generalizing st with
  | nil => exact Store.Keeps.refl _
  | cons e es ih => exact (Store.keeps_step st e).trans (ih (st.step e))

/-- What any prefix of the file's writes holds, the state file as a whole keeps. -/
theorem store_keeps_prefix {s : Session} {pre es : List Event} (hw : written s = pre ++ es) :
    (pre.foldl Store.step Store.empty).Keeps (store s) := by
  have h := Store.keeps_run (pre.foldl Store.step Store.empty) es
  simpa [store, hw, List.foldl_append] using h

/-- A second `Event.answer` on a chain whose delegated answer is recorded leaves the store
    unchanged. -/
theorem delegated_answer_once {st : Store} {k : String} {c : Chain}
    (hk : st.chains k = some c) (hc : c.answered = true) : st.step (.answer k) = st := by
  simp [Store.step, hk, hc]

/-! `Converged` and `Settled` read no judgment of the exit's fit pass. The build fails if either
    comes to depend on `fit`, or on any judgment not listed below. -/

/--
info: 'ReviewLoop.Converged' depends on axioms: [AllDispositioned,
 EditedSinceReview,
 Full,
 GoalRead,
 NoNew,
 NoSettledRepair,
 RecurrencePending,
 Session,
 head,
 inForce,
 trace]
-/
#guard_msgs in #print axioms Converged

/--
info: 'ReviewLoop.Settled' depends on axioms: [AllHandled,
 EditedSinceReview,
 Full,
 GoalRead,
 NoSettledRepair,
 RecurrencePending,
 Session,
 head,
 inForce,
 trace]
-/
#guard_msgs in #print axioms Settled

end ReviewLoop
